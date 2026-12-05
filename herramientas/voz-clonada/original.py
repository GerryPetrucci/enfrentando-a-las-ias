"""
original.py - Corta tu grabacion original (tu voz real) en las frases numeradas, sin repeticiones
ni errores. Lo usa `voz.py narrar` para la pista «Voz - Original». Solo numpy: se prueba sin GPU.

Como decide (ver LEEME.md):
  - Cada frase es la ULTIMA toma que `alinear()` encontro: las repeticiones quedan fuera solas.
  - Lo dicho de mas DENTRO de la frase (`sobrantes` de `alinear`) se quita solo si tiene una pausa
    clara a cada lado; se corta a mitad de cada pausa. Sin pausa no se corta (saldria brusco) y
    se avisa con su segundo.
  - Los bordes se buscan por energia cerca de las marcas de Whisper (que caen a veces tarde o
    pronto): incluyen el arranque y la cola suave de la voz, sin entrar en la palabra vecina.
"""
import numpy as np

PASO = 0.01  # marcos de 10 ms
PAUSA_MIN = 0.15  # silencio minimo a cada lado de un error interno para poder quitarlo
MARGEN_INI, MARGEN_FIN = 0.04, 0.08
EXTENSION_MAX = 0.25  # cuanto pueden moverse los bordes respecto a las marcas de Whisper
FUNDIDO_UNION = 0.01


def marcos_de_voz(x, sr):
    """
    Energia en marcos de 10 ms y dos umbrales (dB):
      pausa: por debajo hay silencio o respiracion (sirve para encontrar pausas).
      borde: por debajo ya no queda voz (mas bajo: conserva «s» suaves y colas de la ultima silaba).
    """
    n = max(1, int(sr * PASO))
    marcos = x[: len(x) // n * n].reshape(-1, n)
    db = 20 * np.log10(np.sqrt((marcos**2).mean(axis=1)) + 1e-9)
    if len(db) == 0:
        return {"db": db, "paso": PASO, "pausa": 0.0, "borde": 0.0}
    p10, p90 = np.percentile(db, 10), np.percentile(db, 90)
    return {"db": db, "paso": PASO, "pausa": max(p10 + 8, p90 - 28), "borde": max(p10 + 6, p90 - 40)}


def _marco(t, marcos):
    return int(np.clip(round(t / marcos["paso"]), 0, max(0, len(marcos["db"]) - 1)))


def _inicio_real(t, limite, hasta, marcos):
    """Arranque de la voz cerca de la marca `t`: retrocede mientras haya voz (no antes de `limite`)
    o, si en `t` todavia no hay voz, avanza hasta encontrarla (no despues de `hasta`)."""
    db, u, paso = marcos["db"], marcos["borde"], marcos["paso"]
    i = _marco(t, marcos)
    if db[i] > u:
        while i > 0 and (i - 1) * paso >= limite and db[i - 1] > u:
            i -= 1
    else:
        while i + 1 < len(db) and (i + 1) * paso <= hasta and db[i] <= u:
            i += 1
    return i * paso


def _fin_real(t, limite, desde, marcos):
    """Final de la voz cerca de la marca `t`: avanza mientras haya voz (no despues de `limite`)
    o, si en `t` ya no hay voz, retrocede hasta la ultima con voz (no antes de `desde`)."""
    db, u, paso = marcos["db"], marcos["borde"], marcos["paso"]
    i = _marco(t, marcos)
    if db[min(i, len(db) - 1)] > u:
        while i + 1 < len(db) and (i + 2) * paso <= limite and db[i + 1] > u:
            i += 1
    else:
        while i > 0 and i * paso >= desde and db[i] <= u:
            i -= 1
    return (i + 1) * paso


def _pausas(marcos, a, b):
    """Silencios de al menos PAUSA_MIN que tocan el intervalo [a, b]: [(ini, fin)] en segundos."""
    db, u, paso = marcos["db"], marcos["pausa"], marcos["paso"]
    i0, i1 = max(0, int((a - 1.0) / paso)), min(len(db), int((b + 1.0) / paso) + 1)
    out, ini = [], None
    for i in range(i0, i1 + 1):
        silencio = i < i1 and db[i] <= u
        if silencio and ini is None:
            ini = i
        elif not silencio and ini is not None:
            s, e = ini * paso, i * paso
            if e - s >= PAUSA_MIN - 1e-9 and e > a and s < b:
                out.append((s, e))
            ini = None
    return out


def _texto(palabras, k_a, k_b):
    return " ".join(p["w"] for p in palabras[k_a : k_b + 1])


def cortar_frase(x, sr, palabras, item, marcos):
    """
    Audio de una frase de tu grabacion -> (audio, info). info, en segundos de la grabacion:
      ini, fin: donde empieza y termina el clip
      cortes:   [[a, b, texto]] lo quitado dentro de la frase (con pausa a cada lado)
      avisos:   [[a, b, texto]] lo que sobra pero no se corto (sin pausa)
    """
    k_ini, k_fin = item["k_ini"], item["k_fin"]
    dur = len(x) / sr
    p0, p1 = palabras[k_ini], palabras[k_fin]
    lim_izq = max(palabras[k_ini - 1]["fin"] if k_ini > 0 else 0.0, p0["ini"] - EXTENSION_MAX, 0.0)
    lim_der = min(palabras[k_fin + 1]["ini"] if k_fin + 1 < len(palabras) else dur, p1["fin"] + EXTENSION_MAX, dur)
    ini = max(lim_izq, _inicio_real(p0["ini"], lim_izq, p0["fin"], marcos) - MARGEN_INI)
    fin = min(lim_der, _fin_real(p1["fin"], lim_der, p1["ini"], marcos) + MARGEN_FIN)

    cortes, avisos = [], []
    for k_a, k_b in item.get("sobrantes") or []:
        antes, despues = palabras[k_a - 1], palabras[k_b + 1]
        izq = _pausas(marcos, antes["fin"] - PAUSA_MIN, palabras[k_a]["ini"] + PAUSA_MIN)
        der = _pausas(marcos, palabras[k_b]["fin"] - PAUSA_MIN, despues["ini"] + PAUSA_MIN)
        texto = _texto(palabras, k_a, k_b)
        if izq and der and izq[-1][1] <= der[0][0]:
            a = (izq[-1][0] + izq[-1][1]) / 2
            b = (der[0][0] + der[0][1]) / 2
            cortes.append([round(a, 3), round(b, 3), texto])
        else:
            avisos.append([palabras[k_a]["ini"], palabras[k_b]["fin"], texto])

    tramos, t = [], ini
    for a, b, _ in cortes:
        tramos.append((t, a))
        t = b
    tramos.append((t, fin))
    piezas = [x[int(round(a * sr)) : int(round(b * sr))].astype(np.float32).copy() for a, b in tramos if b > a]
    if len(piezas) > 1:
        f = int(FUNDIDO_UNION * sr)
        for k, p in enumerate(piezas):
            if len(p) > 2 * f:
                if k > 0:
                    p[:f] *= np.linspace(0, 1, f, dtype=np.float32)
                if k + 1 < len(piezas):
                    p[-f:] *= np.linspace(1, 0, f, dtype=np.float32)
    audio = np.concatenate(piezas) if piezas else np.zeros(0, np.float32)
    return audio, {"ini": round(ini, 3), "fin": round(fin, 3), "cortes": cortes, "avisos": avisos}


def no_usado(palabras, items):
    """Palabras de la grabacion que no entran en ninguna frase (tomas repetidas, tropiezos):
    [[ini, fin, texto]] agrupadas cuando van seguidas. Para el informe."""
    usadas = set()
    for it in items:
        if it.get("k_ini") is not None:
            usadas.update(range(it["k_ini"], it["k_fin"] + 1))
    out, grupo = [], []
    for k in range(len(palabras) + 1):
        if k < len(palabras) and k not in usadas:
            grupo.append(k)
        elif grupo:
            out.append([palabras[grupo[0]]["ini"], palabras[grupo[-1]]["fin"], _texto(palabras, grupo[0], grupo[-1])])
            grupo = []
    return out
