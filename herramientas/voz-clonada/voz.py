#!/usr/bin/env python
"""
voz.py - Flujo de narracion por tomas con tu voz clonada (Qwen3-TTS, local).

Este es EL camino para generar audio con la voz del dueno del canal (ver LEEME.md):

  1. Grabas tu voz de corrido (si te equivocas, repites la frase y sigues).
       python voz.py transcribir "RUTA/Reglas.m4a"
     Deja la transcripcion literal en trabajos/<nombre>/transcripcion.txt.

  2. Devuelves el texto limpio, con cada frase numerada ("1. ", "2. ", ...):
       1. Bienvenidos a un nuevo video.
       2. Hoy enfrentamos a dos bots.
     Cada numero es un clip aparte en DaVinci Resolve, con una pausa corta entre clips.

  3. Se narra en TODAS las voces (normal y amable) y cada frase se ajusta a la duracion
     que tuvo esa frase en tu grabacion (la ultima toma, la buena):
       python voz.py narrar reglas --texto texto.txt

     Con grabacion, `narrar` entrega ademas TU VOZ ORIGINAL limpia y cortada en las mismas
     frases, sin repeticiones (original.py); las tres voces salen a -16 LUFS (acabado.py) y deja
     informe.txt. El script de Resolve se instala o actualiza solo.

  4. Escuchas las tres versiones, eliges, y en Resolve:
       Workspace > Scripts > Voz clonada - importar narracion

Si en vez de audio pasas solo texto (sin grabacion), `narrar` lo hace igual, con la
duracion natural de la voz. Tambien: `voces`, `preparar-voz`, `instalar-resolve`.
"""
import argparse
import difflib
import json
import os
import re
import shutil
import subprocess
import sys
import time
import unicodedata
from pathlib import Path

import numpy as np
import soundfile as sf

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
import acabado  # noqa: E402  (limpieza y volumen final de las voces)
import narrar as N  # noqa: E402  (reutiliza division de texto, pronunciaciones, SRT, instalador de Resolve)
import original as orig  # noqa: E402  (corta tu grabacion en las frases, sin repeticiones)

REFS = N.BASE / "referencia"
TRABAJOS = N.BASE / "trabajos"
VOCES_JSON = REFS / "voces.json"
VOCES_BASE = {
    "normal": {"etiqueta": "Normal", "wav": "mi_voz.wav", "txt": "mi_voz.txt"},
    "amable": {"etiqueta": "Amable", "wav": "amable.wav", "txt": "amable.txt"},
}
MODELO_ASR = "openai/whisper-large-v3-turbo"
# Pista para que Whisper conserve muletillas y repeticiones en vez de "limpiarlas".
PROMPT_ASR = "Eh, emmm, bueno... este, un un nuevo, o sea, bienvenidos, bienvenidos a un... eh, nuevo video."
SR_ASR = 16000
SR_VOZ = 24000
UMBRAL_COINCIDENCIA = 0.6  # por debajo, la frase no se encontro en la grabacion: duracion estimada
TOLERANCIA_TOMA = 0.04  # una toma a menos de 4 % de la duracion buscada ya se acepta
RITMO_MIN, RITMO_MAX = 0.85, 1.2  # cuanto se puede acelerar/frenar una toma sin que suene raro
CORTA_S = 3.0  # las frases de menos de 3 s se desvian mas de tu voz: se prueban mas tomas
PARECIDO_OK = 0.975  # una toma que se parece tanto a tu voz, y no esta cortada, ya no necesita competir
VERSION_TOMAS = 4  # sube cuando cambia como se generan o recortan las tomas: las guardadas se rehacen


# ---------------------------------------------------------------- texto


_U = "cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis diecisiete dieciocho diecinueve veinte veintiuno veintidos veintitres veinticuatro veinticinco veintiseis veintisiete veintiocho veintinueve".split()
_D = {3: "treinta", 4: "cuarenta", 5: "cincuenta", 6: "sesenta", 7: "setenta", 8: "ochenta", 9: "noventa"}
_C = {1: "ciento", 2: "doscientos", 3: "trescientos", 4: "cuatrocientos", 5: "quinientos", 6: "seiscientos", 7: "setecientos", 8: "ochocientos", 9: "novecientos"}


def en_letras(n):
    """Entero -> palabras sin acentos ('mil ochocientos treinta y siete'). Hasta 999 999."""
    if n < 30:
        return _U[n]
    if n < 100:
        return _D[n // 10] + ("" if n % 10 == 0 else " y " + _U[n % 10])
    if n == 100:
        return "cien"
    if n < 1000:
        return _C[n // 100] + ("" if n % 100 == 0 else " " + en_letras(n % 100))
    if n < 1_000_000:
        miles = "mil" if n // 1000 == 1 else en_letras(n // 1000).replace("veintiuno", "veintiun") + " mil"
        return miles + ("" if n % 1000 == 0 else " " + en_letras(n % 1000))
    return str(n)


def tokens(texto):
    """Palabras comparables: minusculas, sin acentos ni signos, numeros escritos con letras."""
    t = re.sub(r"\d{1,3}(?:[.,]\d{3})+|\d+", lambda m: " " + en_letras(int(re.sub(r"\D", "", m.group()))) + " ", texto)
    t = unicodedata.normalize("NFD", t.lower())
    t = "".join(c for c in t if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9ñ ]+", " ", t).split()


def cifras_a_letras(texto):
    """'192 casillas' -> 'ciento noventa y dos casillas' (los TTS leen mal las cifras). Solo para lo que se dice; el texto escrito queda igual."""
    return re.sub(r"\d{1,3}(?:[.,]\d{3})+|\d+", lambda m: en_letras(int(re.sub(r"\D", "", m.group()))), texto)


def texto_hablado(texto, pron):
    return cifras_a_letras(N.texto_para_voz(texto, pron))


_NUM = re.compile(r"^\s*(\d{1,3})[.)](?:\s+(.*))?$")


def parsear_frases(texto):
    """'1. Hola.\\n2. Adios.' -> [(1, 'Hola.'), (2, 'Adios.')]. Una frase puede ocupar varias lineas."""
    frases, huerfano = [], False
    for linea in texto.splitlines():
        s = linea.strip()
        if not s:
            continue
        m = _NUM.match(s)
        if m:
            frases.append([int(m.group(1)), (m.group(2) or "").strip()])
        elif frases:
            frases[-1][1] = (frases[-1][1] + " " + s).strip()
        else:
            huerfano = True
    if huerfano or not frases:
        if frases:
            raise ValueError("Hay texto antes de «1. »: cada frase debe empezar con su numero («1. », «2. »...).")
        # Sin numeros: un parrafo = una frase (se avisa desde quien llama)
        partes = [p.strip() for p in re.split(r"\n\s*\n", texto) if p.strip()]
        if not partes:
            raise ValueError("El texto esta vacio.")
        return [(i, re.sub(r"\s+", " ", p)) for i, p in enumerate(partes, start=1)], False
    numeros = [n for n, _ in frases]
    if len(set(numeros)) != len(numeros) or numeros != sorted(numeros):
        raise ValueError(f"Los numeros de frase deben ir en orden y sin repetirse: {numeros}")
    vacias = [n for n, t in frases if not t]
    if vacias:
        raise ValueError(f"Frases sin texto: {vacias}")
    return [(n, re.sub(r"\s+", " ", t)) for n, t in frases], True


# ---------------------------------------------------------------- alineacion con la grabacion


def alinear(frases, palabras):
    """
    Busca, para cada frase, donde la dijiste en la grabacion. Si repetiste la frase tras un
    tropiezo gana la ULTIMA toma (la buena). Devuelve por frase: objetivo (s), ini/fin en la
    grabacion, coincidencia (0-1) y si la duracion es estimada.
    """
    toks = []
    for k, p in enumerate(palabras):
        for t in tokens(p["w"]):
            toks.append((t, k))
    nt = [t for t, _ in toks]
    cursor, res = 0, []
    for n, texto in frases:
        P = tokens(texto)
        m = len(P)
        mejor = (0.0, None)
        if m and nt:
            limite = min(len(nt), cursor + 3 * m + 30)
            for i in range(cursor, limite):
                for largo in range(max(1, m - 3), m + 4):
                    j = i + largo
                    if j > len(nt):
                        break
                    r = difflib.SequenceMatcher(None, P, nt[i:j], autojunk=False).ratio()
                    if r >= mejor[0] - 1e-9:  # empate: gana la toma mas tardia
                        mejor = (r, (i, j))
        r, ventana = mejor
        item = {"n": n, "texto": texto, "palabras": m, "coincidencia": round(r, 3), "objetivo": None, "ini": None, "fin": None, "estimado": False,
                "k_ini": None, "k_fin": None, "sobrantes": []}
        if ventana and r >= UMBRAL_COINCIDENCIA:
            i, j = ventana
            bloques = [b for b in difflib.SequenceMatcher(None, P, nt[i:j], autojunk=False).get_matching_blocks() if b.size]
            i0, j0 = i + bloques[0].b, i + bloques[-1].b + bloques[-1].size  # recorta tropiezos de los bordes
            k_ini, k_fin = toks[i0][1], toks[j0 - 1][1]
            ini, fin = palabras[k_ini]["ini"], palabras[k_fin]["fin"]
            item.update(ini=round(ini, 2), fin=round(fin, 2), objetivo=round(fin - ini, 2), k_ini=k_ini, k_fin=k_fin,
                        sobrantes=_sobrantes(bloques, i, toks))
            cursor = j0
        res.append(item)
    ritmos = [x["palabras"] / x["objetivo"] for x in res if x["objetivo"]]
    if ritmos:
        ritmo = float(np.median(ritmos))
        for x in res:
            if x["objetivo"] is None and x["palabras"]:
                x["objetivo"], x["estimado"] = round(x["palabras"] / ritmo, 2), True
    return res


def _sobrantes(bloques, i, toks):
    """
    Palabras de la grabacion que sobran DENTRO de la frase (lo dicho de mas: «a dos» en «a dos a
    tres bots»): [[k_a, k_b]] indices inclusivos en `palabras`. Solo inserciones: entre dos bloques
    coincidentes donde al texto no le falta nada. Si al texto tambien le falta algo ahi es una
    sustitucion («dos» por «tres») y no se marca: cortarla dejaria la frase sin esa palabra.
    """
    out = []
    for b1, b2 in zip(bloques, bloques[1:]):
        r0, r1 = i + b1.b + b1.size, i + b2.b  # tokens de la grabacion entre los dos bloques
        if r1 > r0 and b2.a == b1.a + b1.size:
            k_a, k_b = toks[r0][1], toks[r1 - 1][1]
            # una palabra partida en varios tokens (cifras) que tambien coincide no se marca
            if k_a != toks[r0 - 1][1] and k_b != toks[r1][1]:
                out.append([k_a, k_b])
    return out


# ---------------------------------------------------------------- audio


def ffmpeg_exe():
    exe = shutil.which("ffmpeg")
    if not exe:
        sys.exit("No encuentro ffmpeg en el PATH (winget install Gyan.FFmpeg).")
    return exe


def leer_audio(ruta, sr, filtro=None):
    """Cualquier audio/video -> mono float32 a `sr` Hz (con un filtro de ffmpeg opcional)."""
    cmd = [ffmpeg_exe(), "-v", "error", "-i", str(ruta)]
    if filtro:
        cmd += ["-af", filtro]
    cmd += ["-ac", "1", "-ar", str(sr), "-f", "f32le", "-"]
    r = subprocess.run(cmd, capture_output=True)
    if r.returncode != 0:
        sys.exit(f"ffmpeg no pudo leer {ruta}:\n{r.stderr.decode(errors='replace')}")
    return np.frombuffer(r.stdout, dtype=np.float32).copy()


def rms_db(x, n):
    marcos = x[: len(x) // n * n].reshape(-1, n)
    return 20 * np.log10(np.sqrt((marcos**2).mean(axis=1)) + 1e-9)


def limites_de_voz(x, sr, margen_ini, margen_fin, rel_db=28, ruido=True):
    """
    (inicio, fin) en muestras de la parte con voz, con margen a cada lado.
    `rel_db`: cuanto por debajo del nivel de la voz se sigue contando como voz.
    `ruido=True` (grabaciones): el umbral nunca baja del ruido de fondo, estimado como el 10 % mas
    bajo. `ruido=False` (audio generado, sin ruido): solo cuenta el nivel relativo; el percentil 10
    de una toma sin silencio cae sobre sus pausas o su cola suave y se comeria la ultima silaba.
    """
    n = int(sr * 0.02)
    if len(x) < 2 * n:
        return 0, len(x)
    db = rms_db(x, n)
    umbral = np.percentile(db, 90) - rel_db
    umbral = max(umbral, np.percentile(db, 10) + 8) if ruido else max(umbral, -70.0)
    voz = np.where(db > umbral)[0]
    if len(voz) == 0:
        return 0, len(x)
    return max(0, voz[0] * n - int(margen_ini * sr)), min(len(x), (voz[-1] + 1) * n + int(margen_fin * sr))


def recortar_silencios(x, sr, margen_ini=0.04, margen_fin=0.08):
    """Quita el silencio de los bordes de una toma generada, sin comerse la sílaba final (que es suave)."""
    a, b = limites_de_voz(x, sr, margen_ini, margen_fin, rel_db=40, ruido=False)
    return x[a:b]


def final_cortado(x, sr, ms=30, rel_db=-30):
    """True si la toma termina con la voz todavia sonando (la palabra final quedo cortada)."""
    if len(x) < int(0.3 * sr):
        return False
    nivel = lambda v: 20 * np.log10(np.sqrt(np.mean(v**2)) + 1e-9)
    return bool(nivel(x[-int(ms / 1000 * sr) :]) - nivel(x) > rel_db)


def con_fundidos(x, sr, entrada=0.005, salida=0.02):
    """Fundidos cortos en los bordes para que un clip cortado en Resolve no suene a clic."""
    x = x.copy()
    a, b = int(entrada * sr), int(salida * sr)
    if len(x) > a + b:
        x[:a] *= np.linspace(0, 1, a, dtype=np.float32)
        x[-b:] *= np.linspace(1, 0, b, dtype=np.float32)
    return x


def ajustar_duracion(x, sr, objetivo):
    """
    Acelera o frena (sin cambiar el tono) para acercarse a `objetivo` s. -> (audio, ritmo aplicado).
    El filtro rubberband de ffmpeg se come el final del audio (la ultima silaba): por eso se le
    da silencio de relleno y se recorta despues, y la cola de la frase llega entera.
    """
    ritmo = min(max((len(x) / sr) / objetivo, RITMO_MIN), RITMO_MAX)
    if abs(ritmo - 1) < 0.02:
        return x, 1.0
    entrada = np.concatenate([x, np.zeros(int(0.4 * sr), dtype=np.float32)])
    cmd = [ffmpeg_exe(), "-v", "error", "-f", "f32le", "-ar", str(sr), "-ac", "1", "-i", "-", "-af", f"rubberband=tempo={ritmo:.4f}", "-f", "f32le", "-"]
    r = subprocess.run(cmd, input=entrada.astype(np.float32).tobytes(), capture_output=True)
    if r.returncode != 0:
        sys.exit(f"ffmpeg (rubberband) fallo:\n{r.stderr.decode(errors='replace')}")
    return recortar_silencios(np.frombuffer(r.stdout, dtype=np.float32).copy(), sr), ritmo


def nivelar(audios):
    """Mismo volumen (RMS) en todas las frases, sin pasar de 0.95 de pico."""
    niveles = [20 * np.log10(np.sqrt(np.mean(a**2)) + 1e-9) for a in audios]
    meta = float(np.median(niveles))
    out = [a * float(np.clip(10 ** ((meta - n) / 20), 0.5, 2.0)) for a, n in zip(audios, niveles)]
    pico = max(float(np.max(np.abs(a))) for a in out)
    if pico > 0.95:
        out = [a * (0.95 / pico) for a in out]
    return out


# ---------------------------------------------------------------- transcripcion (Whisper)


def cargar_asr(modelo):
    os.environ.setdefault("TRANSFORMERS_VERBOSITY", "error")
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
    import warnings

    warnings.filterwarnings("ignore")
    import torch
    from transformers import pipeline

    if not torch.cuda.is_available():
        sys.exit("PyTorch no ve tu GPU: reinstala torch con CUDA (LEEME.md, paso 1).")
    return pipeline("automatic-speech-recognition", model=modelo, device="cuda:0", dtype=torch.float16, chunk_length_s=30, stride_length_s=5)


def segmentar(x, sr, pausa_min=0.35, minimo=0.6, maximo=25.0):
    """
    Parte la grabacion en tramos de voz separados por pausas: [(ini_s, fin_s)].
    Asi una frase repetida tras un tropiezo queda en su propio tramo y Whisper no puede
    fusionarla con la anterior (lo hace si ve el audio de corrido).
    """
    n = int(sr * 0.02)
    db = rms_db(x, n)
    umbral = max(np.percentile(db, 10) + 8, np.percentile(db, 90) - 28)
    voz = db > umbral
    tramos, ini, silencio = [], None, 0
    for i, v in enumerate(voz):
        if v:
            if ini is None:
                ini = i
            silencio = 0
        elif ini is not None:
            silencio += 1
            if silencio * 0.02 >= pausa_min:
                tramos.append([ini, i - silencio + 1])
                ini, silencio = None, 0
    if ini is not None:
        tramos.append([ini, len(voz) - silencio])
    # Los tramos muy cortos (un "eh", una respiracion, un clic) se pegan al vecino mas cercano
    fusion = [list(t) for t in tramos]
    while len(fusion) > 1:
        cortos = [i for i, t in enumerate(fusion) if (t[1] - t[0]) * 0.02 < minimo]
        if not cortos:
            break
        i = cortos[0]
        izq = fusion[i][0] - fusion[i - 1][1] if i > 0 else float("inf")
        der = fusion[i + 1][0] - fusion[i][1] if i + 1 < len(fusion) else float("inf")
        j = i - 1 if izq <= der else i + 1
        a, b = sorted((i, j))
        fusion[a] = [fusion[a][0], fusion[b][1]]
        del fusion[b]
    # Los tramos larguisimos se parten por su pausa mas cercana al centro
    final = []
    for a, b in fusion:
        while (b - a) * 0.02 > maximo:
            huecos = [(i, i + 1) for i in range(a + 25, b - 25) if not voz[i]]
            if not huecos:
                break
            medio = (a + b) // 2
            corte = min((h[0] for h in huecos), key=lambda i: abs(i - medio))
            final.append([a, corte])
            a = corte + 1
        final.append([a, b])
    return [(max(0.0, a * 0.02 - 0.15), min(len(x) / sr, b * 0.02 + 0.25)) for a, b in final]


def _palabras_de(asr, x16, prompt, desplazamiento=0.0, tramo=0):
    import torch

    gk = {"language": "spanish", "task": "transcribe"}
    if prompt:
        gk["prompt_ids"] = torch.tensor(asr.tokenizer.get_prompt_ids(prompt)).to("cuda:0")
    out = asr({"raw": x16, "sampling_rate": SR_ASR}, generate_kwargs=gk, return_timestamps="word")
    palabras = []
    for c in out["chunks"]:
        w = c["text"].strip()
        if not w:
            continue
        ini, fin = c["timestamp"]
        ini = 0.0 if ini is None else float(ini)
        fin = ini + 0.3 if fin is None else float(fin)
        palabras.append({"w": w, "ini": round(ini + desplazamiento, 2), "fin": round(fin + desplazamiento, 2), "tramo": tramo})
    return palabras


def transcribir_audio(asr, x16, prompt=PROMPT_ASR, por_tramos=True):
    """float32 a 16 kHz -> [{w, ini, fin, tramo}] (una entrada por palabra, tal como se dijo)."""
    if not por_tramos:
        return _palabras_de(asr, x16, prompt)
    palabras = []
    for k, (a, b) in enumerate(segmentar(x16, SR_ASR)):
        palabras += _palabras_de(asr, x16[int(a * SR_ASR) : int(b * SR_ASR)], prompt, a, k)
    return palabras


def lineas_de_transcripcion(palabras, pausa_larga=1.0):
    """Una linea por oracion (o tras una pausa larga): [(inicio_s, texto)]."""
    lineas, cur = [], []
    for k, p in enumerate(palabras):
        cur.append(p)
        ultima = k + 1 == len(palabras)
        if ultima or re.search(r"[.?!…]$", p["w"]) or palabras[k + 1]["ini"] - p["fin"] >= pausa_larga or palabras[k + 1].get("tramo") != p.get("tramo"):
            lineas.append((cur[0]["ini"], " ".join(w["w"] for w in cur)))
            cur = []
    return lineas


def voz_sin_transcribir(x16, palabras):
    """Tramos con voz que Whisper no escribio (tropiezos, muletillas): [(ini, fin)] en segundos."""
    n = SR_ASR // 2
    if len(x16) < 2 * n:
        return []
    db = rms_db(x16, n)
    umbral = np.percentile(db, 90) - 18
    cubierta = lambda t: any(p["ini"] - 0.2 <= t <= min(p["fin"], p["ini"] + 0.9) + 0.2 for p in palabras)
    sueltas = [i * 0.5 for i, d in enumerate(db) if d > umbral and not cubierta(i * 0.5 + 0.25)]
    tramos = []
    for t in sueltas:
        if tramos and t - tramos[-1][1] < 0.01:
            tramos[-1][1] = t + 0.5
        else:
            tramos.append([t, t + 0.5])
    return [(a, b) for a, b in tramos]


def mmss(s):
    return f"{int(s // 60)}:{int(s % 60):02d}"


# ---------------------------------------------------------------- voces


def voces_disponibles():
    cfg = dict(VOCES_BASE)
    if VOCES_JSON.exists():
        cfg.update(json.loads(VOCES_JSON.read_text(encoding="utf-8")))
    return {k: v for k, v in cfg.items() if (REFS / v["wav"]).exists() and (REFS / v["txt"]).exists()}


def registrar_voz(vid, etiqueta, wav, txt):
    cfg = json.loads(VOCES_JSON.read_text(encoding="utf-8")) if VOCES_JSON.exists() else {}
    cfg[vid] = {"etiqueta": etiqueta, "wav": wav, "txt": txt}
    REFS.mkdir(parents=True, exist_ok=True)
    VOCES_JSON.write_text(json.dumps(cfg, ensure_ascii=False, indent=1), encoding="utf-8")


def cmd_voces(_a):
    todas = dict(VOCES_BASE)
    if VOCES_JSON.exists():
        todas.update(json.loads(VOCES_JSON.read_text(encoding="utf-8")))
    ok = voces_disponibles()
    for vid, v in todas.items():
        estado = "lista" if vid in ok else "FALTA " + " y ".join(f for f in (v["wav"], v["txt"]) if not (REFS / f).exists())
        dur = f"{sf.info(REFS / v['wav']).duration:.1f} s" if vid in ok else ""
        print(f"{vid:<8} {v['etiqueta']:<8} {estado:<12} {dur}")


def cmd_preparar_voz(a):
    """Audio de tu voz -> referencia/<nombre>.wav (limpio, recortado, nivelado) + .txt con su transcripcion."""
    vid = N.nombre_limpio(a.nombre)
    x = leer_audio(a.audio, SR_VOZ, "highpass=f=70,afftdn=nr=8:nf=-44")
    ini, fin = limites_de_voz(x, SR_VOZ, 0.2, 0.35)
    x = x[ini:fin].copy()
    f_in, f_out = int(0.03 * SR_VOZ), int(0.06 * SR_VOZ)
    x[:f_in] *= np.linspace(0, 1, f_in, dtype=np.float32)
    x[-f_out:] *= np.linspace(1, 0, f_out, dtype=np.float32)
    x *= 10 ** (-2 / 20) / float(np.max(np.abs(x)))
    REFS.mkdir(parents=True, exist_ok=True)
    wav = REFS / f"{vid}.wav"
    sf.write(wav, x, SR_VOZ, subtype="PCM_16")
    print(f"Referencia: {wav}  ({len(x) / SR_VOZ:.1f} s; recortada de {ini / SR_VOZ:.2f} s a {fin / SR_VOZ:.2f} s del original)")
    if not 10 <= len(x) / SR_VOZ <= 40:
        print("Aviso: lo ideal son 10-30 s de voz limpia.")

    txt = REFS / f"{vid}.txt"
    if a.texto_file:
        texto = Path(a.texto_file).read_text(encoding="utf-8").strip()
    else:
        asr = cargar_asr(a.modelo_asr)
        texto = " ".join(p["w"] for p in transcribir_audio(asr, leer_audio(wav, SR_ASR), prompt=None, por_tramos=False))
    txt.write_text(texto + "\n", encoding="utf-8")
    registrar_voz(vid, a.etiqueta or vid.capitalize(), wav.name, txt.name)
    print(f"Transcripcion ({txt}):\n  {texto}")
    print("REVISALA: debe decir EXACTAMENTE lo que dijiste en el audio recortado; si no, la clonacion empeora.")


# ---------------------------------------------------------------- transcribir


def nombre_de_trabajo(ruta):
    return N.nombre_limpio(Path(ruta).stem)


def cmd_transcribir(a):
    nombre = N.nombre_limpio(a.nombre) if a.nombre else nombre_de_trabajo(a.audio)
    trabajo = TRABAJOS / nombre
    trabajo.mkdir(parents=True, exist_ok=True)
    x16 = leer_audio(a.audio, SR_ASR)
    sf.write(trabajo / "original.wav", leer_audio(a.audio, SR_VOZ), SR_VOZ, subtype="PCM_16")
    asr = cargar_asr(a.modelo_asr)
    palabras = transcribir_audio(asr, x16, prompt=None if a.sin_prompt else PROMPT_ASR)
    (trabajo / "palabras.json").write_text(json.dumps(palabras, ensure_ascii=False, indent=1), encoding="utf-8")
    lineas = lineas_de_transcripcion(palabras)
    (trabajo / "transcripcion.txt").write_text("\n".join(t for _, t in lineas) + "\n", encoding="utf-8")
    (trabajo / "transcripcion-tiempos.txt").write_text("\n".join(f"[{mmss(i)}] {t}" for i, t in lineas) + "\n", encoding="utf-8")

    print(f"Audio de {len(x16) / SR_ASR:.1f} s, {len(palabras)} palabras. Trabajo: {trabajo}\n")
    print("Transcripcion literal (una linea por oracion):")
    for ini, t in lineas:
        print(f"  [{mmss(ini)}] {t}")
    sueltos = voz_sin_transcribir(x16, palabras)
    if sueltos:
        print("\nAviso: hay voz que no aparece en la transcripcion (¿tropiezo, muletilla, respiracion?) en:")
        print("  " + ", ".join(f"{a_:.1f}-{b_:.1f} s" for a_, b_ in sueltos))
    print(f"\nAhora devuelveme el texto limpio con cada frase numerada («1. », «2. »...) y lo narro con:")
    print(f"  python voz.py narrar {nombre} --texto texto.txt")


# ---------------------------------------------------------------- narrar


class Motor:
    """Carga Qwen3-TTS una sola vez y solo si hace falta."""

    def __init__(self, args):
        self.args, self.model, self.prompts = args, None, {}

    def _modelo(self):
        if self.model is None:
            import torch
            from qwen_tts import Qwen3TTSModel

            if not torch.cuda.is_available():
                sys.exit("PyTorch no ve tu GPU (version solo-CPU). Reinstala torch con CUDA (LEEME.md, paso 1).")
            print(f"Cargando modelo {self.args.model} ...", flush=True)
            kwargs = dict(device_map="cuda:0", dtype=torch.bfloat16)
            if self.args.flash:
                kwargs["attn_implementation"] = "flash_attention_2"
            self.model = Qwen3TTSModel.from_pretrained(self.args.model, **kwargs)
        return self.model

    def prompt(self, vid, wav, ref_text):
        if vid not in self.prompts:
            self.prompts[vid] = self._modelo().create_voice_clone_prompt(ref_audio=str(wav), ref_text=ref_text, x_vector_only_mode=False)
        return self.prompts[vid]

    def embedding(self, x):
        """Vector de voz (normalizado) de un audio a 24 kHz: sirve para medir cuanto se parece a tu voz."""
        import torch

        e = self._modelo().model.extract_speaker_embedding(audio=np.asarray(x, dtype=np.float32), sr=SR_VOZ)
        return torch.nn.functional.normalize(e.float().flatten(), dim=0)

    def parecido(self, a, b):
        import torch

        return float(torch.dot(a, b))

    def sintetizar(self, vid, wav, ref_text, texto):
        """Una frase -> audio (float32, SR_VOZ). Las frases largas se parten en bloques y se unen."""
        prompt = self.prompt(vid, wav, ref_text)
        partes = []
        for b in N.bloques_de_parrafo(texto, self.args.max_chars):
            # Tope de tokens (12 por segundo de audio): evita que una toma que "no encuentra el final" genere minutos
            tope = int(12.5 * (max(1.5, len(b.split()) / 2.0) * 2.5 + 2))
            extra = {} if self.args.temperatura is None else dict(temperature=self.args.temperatura, subtalker_temperature=self.args.temperatura)
            wavs, sr = self._modelo().generate_voice_clone(text=b, language=self.args.language, voice_clone_prompt=prompt, max_new_tokens=tope, **extra)
            assert sr == SR_VOZ, f"El modelo devolvio {sr} Hz, se esperaban {SR_VOZ}"
            partes.append(recortar_silencios(np.asarray(wavs[0], dtype=np.float32).reshape(-1), sr))
        hueco = np.zeros(int(0.2 * SR_VOZ), dtype=np.float32)
        out = partes[0]
        for p in partes[1:]:
            out = np.concatenate([out, hueco, p])
        return out

    def liberar(self):
        if self.model is not None:
            import torch

            self.model, self.prompts = None, {}
            torch.cuda.empty_cache()


def narrar_voz(motor, vid, cfg, frases, trabajo, pron, args, redo):
    """Genera (o reutiliza) cada frase en una voz. -> lista de dicts con audio y estadisticas."""
    wav, ref_text = REFS / cfg["wav"], (REFS / cfg["txt"]).read_text(encoding="utf-8").strip()
    huella = N.huella_de_voz(args.model, wav, ref_text)
    carpeta = trabajo / vid
    cache = carpeta / "tomas"
    cache.mkdir(parents=True, exist_ok=True)
    man_path = carpeta / "manifest.json"
    man = json.loads(man_path.read_text(encoding="utf-8")) if man_path.exists() else {}
    if man.get("huella") != huella:
        man = {"huella": huella, "frases": {}}
    t0, hechas, eref = time.time(), 0, None
    pendientes = sum(1 for f in frases if not _vigente(man, f, cache, pron, redo))
    resultado = []
    for f in frases:
        n, archivo = f["n"], cache / f"{f['n']:02d}.wav"
        voz_txt = texto_hablado(f["texto"], pron)
        firma = _firma(f, pron)
        if _vigente(man, f, cache, pron, redo):
            info = man["frases"][str(n)]
            audio = leer_audio(archivo, SR_VOZ)
        else:
            objetivo = f["objetivo"]
            if eref is None:
                eref = motor.embedding(leer_audio(wav, SR_VOZ))
            esperada = objetivo or max(1.5, len(voz_txt.split()) / 2.2)
            maximo = args.tomas_cortas if esperada < CORTA_S else args.tomas
            mejor = None
            for toma in range(1, maximo + 1):
                a = motor.sintetizar(vid, wav, ref_text, voz_txt)
                err = abs(len(a) / SR_VOZ / objetivo - 1) if objetivo else 0.0
                cortada = final_cortado(a, SR_VOZ)
                parecido = motor.parecido(motor.embedding(a), eref)
                pt = puntaje(parecido, err, cortada)
                if mejor is None or pt > mejor["pt"]:
                    mejor = {"pt": pt, "audio": a, "toma": toma, "parecido": parecido, "cortada": cortada}
                if not cortada and err <= TOLERANCIA_TOMA and parecido >= PARECIDO_OK:
                    break
            audio, toma = mejor["audio"], mejor["toma"]
            natural = len(audio) / SR_VOZ
            ritmo = 1.0
            if objetivo:
                audio, ritmo = ajustar_duracion(audio, SR_VOZ, objetivo)
            sf.write(archivo, audio, SR_VOZ, subtype="FLOAT")
            info = {"firma": firma, "natural": round(natural, 2), "ritmo": round(ritmo, 3), "tomas": toma, "parecido": round(mejor["parecido"], 3), "cortada": mejor["cortada"]}
            man["frases"][str(n)] = info
            man_path.write_text(json.dumps(man, ensure_ascii=False, indent=1), encoding="utf-8")
            hechas += 1
            faltan = (time.time() - t0) / hechas * (pendientes - hechas) / 60
            aviso = "  <- FINAL CORTADO en todas las tomas" if mejor["cortada"] else ""
            print(f"  [{vid}] frase {n}: {len(audio) / SR_VOZ:.1f} s (objetivo {objetivo if objetivo else '-'} s), toma {toma} de {maximo}, parecido {mejor['parecido']:.3f}{aviso} - faltan ~{faltan:.1f} min", flush=True)
        resultado.append({**f, "audio": audio, "info": info})
    return resultado


def _firma(f, pron):
    return {"v": VERSION_TOMAS, "texto": texto_hablado(f["texto"], pron), "objetivo": f["objetivo"]}


def _vigente(man, f, cache, pron, redo):
    ya = man.get("frases", {}).get(str(f["n"]))
    return bool(ya) and ya["firma"] == _firma(f, pron) and (cache / f"{f['n']:02d}.wav").exists() and f["n"] not in redo


def puntaje(parecido, err, cortada):
    """Mejor toma = la que mas se parece a tu voz; la duracion se arregla despues, y una toma cortada casi nunca gana."""
    return parecido - 0.1 * min(err, 0.5) - (0.5 if cortada else 0.0)


def acabar(audios, filtro=None):
    """Acabado de una voz entera: mismo volumen por frase, «s» suaves (filtro), -16 LUFS con limitador
    y fundidos cortos (para que al cortar en Resolve no haya clics)."""
    audios = nivelar(audios)
    if filtro:
        audios = [acabado.filtrar(a, SR_VOZ, filtro) for a in audios]
    return [con_fundidos(a, SR_VOZ) for a in acabado.a_lufs(audios, SR_VOZ)]


def disposicion(duraciones, orden, pausa):
    """
    Donde empieza cada frase, comun a todas las voces: {n: inicio_s}. Cada frase empieza donde
    termina la mas larga de la anterior, mas la pausa; asi la frase 3 cae en el mismo sitio en las
    tres pistas de Resolve. `duraciones`: {voz: {n: segundos}} (una voz puede no tener alguna frase).
    """
    inicios, t = {}, 0.0
    for n in orden:
        inicios[n] = round(t, 3)
        t += max((d[n] for d in duraciones.values() if n in d), default=0.0) + pausa
    return inicios


def escribir(trabajo, nombre, vid, etiqueta, frases, audios, inicios, ia):
    """Un WAV por frase, el WAV completo con cada frase en su inicio, .srt y .json para Resolve."""
    carpeta = trabajo / vid
    carpeta.mkdir(parents=True, exist_ok=True)
    bloques = []
    for f, a in zip(frases, audios):
        archivo = carpeta / f"{vid}-frase-{f['n']:02d}.wav"
        sf.write(archivo, a, SR_VOZ, subtype="PCM_16")
        bloques.append({"n": f["n"], "archivo": str(archivo.resolve()), "inicio": inicios[f["n"]], "duracion": round(len(a) / SR_VOZ, 3), "texto": f["texto"]})
    largo = max((int(round(b["inicio"] * SR_VOZ)) + len(a) for b, a in zip(bloques, audios)), default=0)
    completo = np.zeros(largo, dtype=np.float32)
    for b, a in zip(bloques, audios):
        i = int(round(b["inicio"] * SR_VOZ))
        completo[i : i + len(a)] += a
    ruta_wav = trabajo / f"{nombre}-{vid}.wav"
    sf.write(ruta_wav, completo, SR_VOZ, subtype="PCM_16")
    srt = ruta_wav.with_suffix(".srt")
    with open(srt, "w", encoding="utf-8") as fh:
        for b in bloques:
            fh.write(f"{b['n']}\n{N.tiempo_srt(b['inicio'])} --> {N.tiempo_srt(b['inicio'] + b['duracion'])}\n{b['texto']}\n\n")
    js = ruta_wav.with_suffix(".json")
    js.write_text(
        json.dumps({"nombre": f"{nombre} - {etiqueta}", "voz": etiqueta, "ia": ia, "sr": SR_VOZ, "wav": str(ruta_wav.resolve()), "srt": str(srt.resolve()), "modo": "tomas", "bloques": bloques},
                   ensure_ascii=False, indent=1),
        encoding="utf-8",
    )
    return ruta_wav, js


def cortar_original(trabajo, frases):
    """Tu grabacion (trabajos/<nombre>/original.wav), limpia y partida en las frases.
    -> (frases con audio e info, numeros de frase que no se encontraron, lo no usado [[ini, fin, texto]])."""
    x = leer_audio(trabajo / "original.wav", SR_VOZ, acabado.FILTRO_ORIGINAL)
    palabras = json.loads((trabajo / "palabras.json").read_text(encoding="utf-8"))
    marcos = orig.marcos_de_voz(x, SR_VOZ)
    hechas, faltan = [], []
    for f in frases:
        if f.get("k_ini") is None:
            faltan.append(f["n"])
            continue
        audio, info = orig.cortar_frase(x, SR_VOZ, palabras, f, marcos)
        hechas.append({**f, "audio": audio, "info": info})
    return hechas, faltan, orig.no_usado(palabras, frases)


def verificar(asr, vid, frases, trabajo, pron, umbral=0.85):
    """Whisper escucha cada frase generada y la compara con su texto. -> numeros de frase a revisar."""
    dudosas = []
    for f in frases:
        x16 = leer_audio(trabajo / vid / f"{vid}-frase-{f['n']:02d}.wav", SR_ASR)
        oido = " ".join(p["w"] for p in transcribir_audio(asr, x16, prompt=None, por_tramos=False))
        esperado = tokens(f["texto"])
        r = difflib.SequenceMatcher(None, esperado, tokens(oido), autojunk=False).ratio()
        f.setdefault("verif", {})[vid] = round(r, 2)
        # La ultima palabra se mira aparte: una sola palabra cortada apenas baja el parecido global
        oidas = tokens(oido)
        validas = {esperado[-1], (tokens(texto_hablado(f["texto"], pron)) or [""])[-1]} if esperado else set()
        final_mal = bool(oidas) and bool(validas) and oidas[-1] not in validas
        if r < umbral or final_mal:
            dudosas.append((f["n"], r, oido + ("   <- la ultima palabra no coincide: ¿final cortado?" if final_mal else "")))
    return dudosas


def cmd_narrar(a):
    nombre = N.nombre_limpio(a.nombre)
    trabajo = TRABAJOS / nombre
    trabajo.mkdir(parents=True, exist_ok=True)
    origen = Path(a.texto) if a.texto else trabajo / "texto.txt"
    if not origen.exists():
        sys.exit(f"No encuentro el texto: {origen}\nEscribelo con cada frase numerada («1. », «2. »...) y pasalo con --texto.")
    texto = origen.read_text(encoding="utf-8")
    try:
        pares, numerado = parsear_frases(texto)
    except ValueError as e:
        sys.exit(f"Texto no valido: {e}")
    if not numerado:
        print("Aviso: el texto no trae numeros; cada parrafo se toma como una frase (1, 2, ...).")
    if a.texto and origen.resolve() != (trabajo / "texto.txt").resolve():
        (trabajo / "texto.txt").write_text(texto, encoding="utf-8")

    palabras_json = trabajo / "palabras.json"
    if palabras_json.exists() and not a.sin_audio:
        palabras = json.loads(palabras_json.read_text(encoding="utf-8"))
        frases = alinear(pares, palabras)
        modo = "con la duracion de tu grabacion"
    else:
        frases = [{"n": n, "texto": t, "palabras": len(tokens(t)), "coincidencia": None, "objetivo": None, "ini": None, "fin": None, "estimado": False} for n, t in pares]
        modo = "con la duracion natural de la voz (sin grabacion de referencia)"
    (trabajo / "alineacion.json").write_text(json.dumps(frases, ensure_ascii=False, indent=1), encoding="utf-8")

    print(f"{len(frases)} frases, {modo}.")
    for f in frases:
        obj = "-" if f["objetivo"] is None else f"{f['objetivo']:5.1f} s" + ("*" if f["estimado"] else " ")
        orig = "" if f["ini"] is None else f"[{mmss(f['ini'])}-{mmss(f['fin'])}] "
        co = "" if f["coincidencia"] is None else f"{f['coincidencia']:.2f}"
        print(f"  {f['n']:>3}  objetivo {obj:<9} coincide {co:<5} {orig}{f['texto'][:70]}")
    flojas = [f["n"] for f in frases if f["coincidencia"] is not None and f["coincidencia"] < UMBRAL_COINCIDENCIA]
    if flojas:
        print(f"Aviso: no encontre en la grabacion las frases {flojas}; su duracion (*) es estimada por tu ritmo. Revisa que el texto sea el que dijiste.")
    if a.plan:
        return

    voces = voces_disponibles()
    elegidas = [v.strip() for v in a.voces.split(",")] if a.voces else list(voces)
    faltan = [v for v in elegidas if v not in voces]
    if faltan:
        sys.exit(f"Voz no disponible: {faltan}. Disponibles: {list(voces)} (ver `voz.py voces`).")
    pron = [] if a.sin_pronunciaciones else N.cargar_pronunciaciones(a.pronunciaciones)
    redo = N.parse_redo(a.redo)

    motor = Motor(a)
    voces_hechas = []  # (vid, etiqueta, frases con audio, es_ia)
    for vid in elegidas:
        print(f"\nVoz {voces[vid]['etiqueta']}:", flush=True)
        voces_hechas.append((vid, voces[vid]["etiqueta"], narrar_voz(motor, vid, voces[vid], frases, trabajo, pron, a, redo), True))
    motor.liberar()

    # Tu voz real: con grabacion, va SIEMPRE como pista «Original» (limpia, sin repeticiones)
    con_original = palabras_json.exists() and not a.sin_audio and (trabajo / "original.wav").exists()
    faltan_original, no_usado = [], []
    if con_original:
        print("\nVoz Original (tu grabacion): limpiando y cortando en las frases ...", flush=True)
        hechas_o, faltan_original, no_usado = cortar_original(trabajo, frases)
        voces_hechas.insert(0, ("original", "Original", hechas_o, False))

    print("Acabado: «s» suaves, -16 LUFS y limitador en todas las voces ...", flush=True)
    finales = {vid: acabar([f["audio"] for f in hechas], None if not ia else acabado.FILTRO_IA) for vid, _, hechas, ia in voces_hechas}
    duraciones = {vid: {f["n"]: len(au) / SR_VOZ for f, au in zip(hechas, finales[vid])} for vid, _, hechas, _ in voces_hechas}
    inicios = disposicion(duraciones, [f["n"] for f in frases], a.pausa)
    salidas = []
    for vid, etiqueta, hechas, ia in voces_hechas:
        for f, au in zip(hechas, finales[vid]):
            f["audio"] = au
        wav, js = escribir(trabajo, nombre, vid, etiqueta, hechas, finales[vid], inicios, ia)
        salidas.append((vid, etiqueta, wav, js, hechas, ia))

    dudosas = {}
    if not a.sin_verificar:
        print("\nRevisando con Whisper que cada frase diga lo que debe ...", flush=True)
        asr = cargar_asr(a.modelo_asr)
        for vid, _, _, _, hechas, _ in salidas:
            dudosas[vid] = verificar(asr, vid, hechas, trabajo, pron)

    inf = informe(nombre, salidas, dudosas, faltan_original, no_usado)
    print("\n" + "\n".join(inf))
    (trabajo / "informe.txt").write_text("\n".join(inf) + "\n", encoding="utf-8")
    N.PUNTERO.parent.mkdir(parents=True, exist_ok=True)
    rutas = [str(js.resolve()) for _, _, _, js, _, _ in salidas]
    N.PUNTERO.write_text(json.dumps({"narracion": rutas[0], "narraciones": rutas}, ensure_ascii=False), encoding="utf-8")
    print(f"\nCarpeta: {trabajo}  (informe: informe.txt)")
    print(N.resolve_al_dia())
    print("Elige la voz que suene mejor. Para otra toma de una frase de IA: --redo N. En Resolve: Workspace > Scripts > Voz clonada - importar narracion")


def informe(nombre, salidas, dudosas, faltan_original, no_usado):
    """Lineas del informe final: volumen y pico por voz, y lo que hay que revisar al escuchar."""
    L = [f"Informe de «{nombre}»"]
    for vid, etiqueta, wav, _, hechas, ia in salidas:
        lufs, pico = acabado.medir(np.concatenate([f["audio"] for f in hechas]) if hechas else np.zeros(0, np.float32), SR_VOZ)
        total = sum(len(f["audio"]) for f in hechas) / SR_VOZ
        L += ["", f"Voz {etiqueta}{' (IA)' if ia else ''}: {len(hechas)} frases, {total:.1f} s de voz, {lufs:.1f} LUFS, pico {pico:.1f} dB  ->  {wav}"]
        if not ia:
            if no_usado:
                L.append("  Quitado de tu grabacion (tomas repetidas y tropiezos):")
                L += [f"    [{mmss(a_)} {a_:.1f}-{b_:.1f} s] {t}" for a_, b_, t in no_usado]
            for f in hechas:
                for a_, b_, t in f["info"]["cortes"]:
                    L.append(f"  Frase {f['n']}: quitado dentro de la frase [{a_:.1f}-{b_:.1f} s] «{t}»")
                for a_, b_, t in f["info"]["avisos"]:
                    L.append(f"  Frase {f['n']}: sobra «{t}» [{a_:.1f}-{b_:.1f} s] pero no hay pausa para cortarlo limpio: revisalo en Resolve")
            if faltan_original:
                L.append(f"  Frases que no encontre en tu grabacion (su lugar queda en silencio en esta pista): {faltan_original}")
        else:
            for f in hechas:
                dur, obj = len(f["audio"]) / SR_VOZ, f["objetivo"]
                if obj and abs(dur / obj - 1) > 0.08:
                    L.append(f"  Frase {f['n']}: dura {dur:.1f} s y en tu grabacion {obj:.1f} s (no llega al objetivo)")
                if f["info"].get("cortada"):
                    L.append(f"  Frase {f['n']}: FINAL CORTADO en todas las tomas (--redo {f['n']})")
        for n, r, oido in dudosas.get(vid, []):
            L.append(f"  Frase {n}: Whisper entendio distinto ({r:.2f}): {oido}")
    return L


# ---------------------------------------------------------------- principal


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description="Flujo de narracion por tomas con voz clonada (Qwen3-TTS)")
    sub = ap.add_subparsers(dest="cmd", required=True)

    sub.add_parser("voces", help="Lista las voces (normal, amable...) y si estan listas")

    p = sub.add_parser("preparar-voz", help="Prepara una voz de referencia desde un audio tuyo")
    p.add_argument("nombre", help="normal, amable u otro nombre")
    p.add_argument("audio")
    p.add_argument("--etiqueta")
    p.add_argument("--texto-file", help="Transcripcion exacta ya revisada (si no, la hace Whisper)")
    p.add_argument("--modelo-asr", default=MODELO_ASR)

    p = sub.add_parser("transcribir", help="Audio tuyo -> transcripcion literal con tiempos")
    p.add_argument("audio")
    p.add_argument("--nombre", help="Nombre del trabajo (por defecto, el del archivo)")
    p.add_argument("--sin-prompt", action="store_true", help="No pedir a Whisper que conserve muletillas")
    p.add_argument("--modelo-asr", default=MODELO_ASR)

    p = sub.add_parser("narrar", help="Texto numerado -> narracion en todas las voces")
    p.add_argument("nombre", help="Nombre del trabajo (el de `transcribir`, o uno nuevo si solo hay texto)")
    p.add_argument("--texto", help="Texto con frases numeradas (por defecto trabajos/<nombre>/texto.txt)")
    p.add_argument("--voces", help="Solo estas voces, ej. normal o normal,amable (por defecto, todas)")
    p.add_argument("--tomas", type=int, default=3, help="Tomas por frase (se queda con la que mas se parece a tu voz)")
    p.add_argument("--tomas-cortas", type=int, default=6, help="Tomas para las frases de menos de 3 s, que se desvian mas")
    p.add_argument("--temperatura", type=float, default=0.6, help="Aleatoriedad del modelo (defecto del modelo: 0.9). 0.6 es mas estable; por debajo de 0.5 se atasca")
    p.add_argument("--pausa", type=float, default=0.6, help="Silencio entre frases (s)")
    p.add_argument("--redo", default="", help="Frases a regenerar, ej. 3,7")
    p.add_argument("--sin-audio", action="store_true", help="Ignorar la grabacion: duracion natural de la voz")
    p.add_argument("--plan", action="store_true", help="Solo mostrar la alineacion; no genera audio")
    p.add_argument("--sin-verificar", action="store_true", help="No revisar el resultado con Whisper")
    p.add_argument("--language", default="Spanish")
    p.add_argument("--model", default="Qwen/Qwen3-TTS-12Hz-1.7B-Base")
    p.add_argument("--modelo-asr", default=MODELO_ASR)
    p.add_argument("--max-chars", type=int, default=280)
    p.add_argument("--pronunciaciones", default=str(N.PRONUNCIACIONES))
    p.add_argument("--sin-pronunciaciones", action="store_true")
    p.add_argument("--flash", action="store_true")

    sub.add_parser("instalar-resolve", help="Copia el script de importacion a DaVinci Resolve")

    a = ap.parse_args()
    {"voces": cmd_voces, "preparar-voz": cmd_preparar_voz, "transcribir": cmd_transcribir, "narrar": cmd_narrar, "instalar-resolve": lambda _a: N.instalar_resolve()}[a.cmd](a)


if __name__ == "__main__":
    main()
