"""
acabado.py - Limpieza y volumen final de las voces (tu original y las de IA), con ffmpeg.
Lo usa `voz.py narrar` siempre; no hay que pedirlo.

  FILTRO_ORIGINAL  tu grabacion: quita graves que retumban, ruido de fondo suave y «s» que silban
  FILTRO_IA        voces generadas: solo suaviza las «s» (no tienen ruido)
  a_lufs           deja una voz entera a -16 LUFS (volumen para redes), con la MISMA ganancia en
                   todas sus frases (no rompe el nivelado) y un limitador para que no sature
"""
import re
import shutil
import subprocess
import sys

import numpy as np

FILTRO_ORIGINAL = "highpass=f=80,afftdn=nr=10:nf=-45,deesser=i=0.4"
FILTRO_IA = "deesser=i=0.3"
META_LUFS = -16.0
TECHO_DB = -2.0  # limitador de muestra a -2 dB: deja el pico verdadero por debajo de -1,5 dB


def _ffmpeg():
    exe = shutil.which("ffmpeg")
    if not exe:
        sys.exit("No encuentro ffmpeg en el PATH (winget install Gyan.FFmpeg).")
    return exe


def _correr(x, sr, filtro, salida=True):
    cmd = [_ffmpeg(), "-hide_banner", "-nostats", "-f", "f32le", "-ar", str(sr), "-ac", "1", "-i", "-", "-af", filtro]
    cmd += ["-f", "f32le", "-"] if salida else ["-f", "null", "-"]
    r = subprocess.run(cmd, input=np.asarray(x, dtype=np.float32).tobytes(), capture_output=True)
    if r.returncode != 0:
        sys.exit(f"ffmpeg ({filtro}) fallo:\n{r.stderr.decode(errors='replace')[-800:]}")
    return r


def _mismo_largo(y, n):
    return y[:n].copy() if len(y) >= n else np.concatenate([y, np.zeros(n - len(y), np.float32)])


def filtrar(x, sr, filtro):
    """Aplica un filtro de ffmpeg y devuelve el audio con la misma longitud."""
    if len(x) == 0:
        return np.asarray(x, dtype=np.float32)
    y = np.frombuffer(_correr(x, sr, filtro).stdout, dtype=np.float32)
    return _mismo_largo(y, len(x))


def medir(x, sr):
    """(LUFS integrados, pico verdadero en dB). Un audio mudo o muy corto da (-70, -inf)."""
    if len(x) < int(0.4 * sr) or not np.any(x):
        return -70.0, float("-inf")
    err = _correr(x, sr, "ebur128=peak=true", salida=False).stderr.decode(errors="replace")
    resumen = err[err.rfind("Summary:") :]
    i = re.search(r"I:\s*(-?[\d.]+|-inf)\s*LUFS", resumen)
    p = re.search(r"Peak:\s*(-?[\d.]+|-inf)\s*dBFS", resumen)
    lufs = float(i.group(1)) if i and i.group(1) != "-inf" else -70.0
    pico = float(p.group(1)) if p and p.group(1) != "-inf" else float("-inf")
    return lufs, pico


def a_lufs(audios, sr, meta=META_LUFS, techo_db=TECHO_DB):
    """Todas las frases de una voz -> mismas frases a `meta` LUFS (medido sobre la voz entera) y
    sin pasar de `techo_db`. Misma ganancia para todas; el limitador solo actua donde hay picos."""
    if not audios:
        return []
    audios = [np.asarray(a, dtype=np.float32) for a in audios]
    lufs, _ = medir(np.concatenate(audios), sr)
    if lufs <= -69:
        return [a.copy() for a in audios]
    ganancia = 10 ** ((meta - lufs) / 20)
    out = audios
    # El limitador baja un poco el volumen alrededor de los picos: una segunda vuelta lo compensa
    for _ in range(2):
        out = [_limitar(a * np.float32(ganancia), sr, techo_db) for a in audios]
        lufs, _ = medir(np.concatenate(out), sr)
        if lufs <= -69 or abs(lufs - meta) < 0.5:
            break
        ganancia *= 10 ** ((meta - lufs) / 20)
    # Red de seguridad: si aun queda un pico verdadero por encima de techo+0,5 dB, se baja todo lo justo
    _, pico = medir(np.concatenate(out), sr)
    if pico > techo_db + 0.5:
        out = [a * np.float32(10 ** ((techo_db + 0.5 - pico) / 20)) for a in out]
    return out


def _limitar(y, sr, techo_db):
    """Limitador con sobremuestreo x4 (ve los picos entre muestras) solo si la frase pasa del techo."""
    techo = 10 ** (techo_db / 20)
    if not len(y) or float(np.max(np.abs(y))) <= techo:
        return y.astype(np.float32)
    filtro = f"aresample={4 * sr},alimiter=limit={techo:.4f}:attack=5:release=50:level=0:latency=1,aresample={sr}"
    return np.clip(filtrar(y, sr, filtro), -techo, techo).astype(np.float32)
