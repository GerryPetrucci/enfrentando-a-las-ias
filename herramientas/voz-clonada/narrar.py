#!/usr/bin/env python
"""
narrar.py - Narra un texto con la voz clonada del dueno del canal (Qwen3-TTS, local).

OJO: este es el motor basico (una sola voz, sin ajustar duraciones). El camino normal para
generar audio del canal es voz.py (dos voces, frases numeradas, duracion de tu grabacion):
ver LEEME.md. voz.py reutiliza las funciones de este archivo.

Dos modos:

  Guion libre (videos largos): divide el texto en bloques cortos y los narra de corrido,
  con pausas entre bloques y entre parrafos.
      python narrar.py --text-file guion.txt

  Guion de un paquete (paquete-jN/guion.md): cada momento empieza en su marca de tiempo
  (0:13, 0:21...). Si la voz tarda mas que el hueco, el siguiente se recorre y se avisa.
      python narrar.py --guion RUTA/paquete-j1/guion.md --pieza parte-1

Por defecto la referencia de voz es grabaciones/voz-clonada/referencia/mi_voz.wav (+ mi_voz.txt
con su transcripcion exacta) y la salida va a grabaciones/voz-clonada/salidas/<nombre>/.
Nada de eso se versiona: el repo es publico.

Cada bloque queda como NNNN.wav en <salida>_bloques/. Si se interrumpe, al volver a
ejecutarlo retoma donde se quedo. Regenerar bloques sueltos (otra toma): --redo 5,12.

Salidas para DaVinci Resolve:
  <nombre>.wav   narracion completa, ya con silencios y marcas
  <nombre>.srt   subtitulos con los mismos tiempos
  <nombre>.json  bloques con inicio y duracion; lo lee resolve_importar.py
Instalar el script de Resolve (una vez):  python narrar.py --instalar-resolve

--plan muestra los bloques sin cargar el modelo (sirve sin GPU).
"""
import argparse
import hashlib
import json
import os
import re
import sys
import time
from pathlib import Path

AQUI = Path(__file__).resolve().parent
RAIZ = AQUI.parents[1]
BASE = RAIZ / "grabaciones" / "voz-clonada"
REF_WAV = BASE / "referencia" / "mi_voz.wav"
REF_TXT = BASE / "referencia" / "mi_voz.txt"
SALIDAS = BASE / "salidas"
PUNTERO = BASE / "ultima-narracion.json"
PRONUNCIACIONES = RAIZ / "herramientas" / "pronunciaciones.json"

SENT_END = re.compile(r"(?<=[.!?…])\s+")
SOFT_BREAK = re.compile(r"(?<=[,;:])\s+")
MARCA = re.compile(
    r"^\*\*\s*(\d+(?::\d{1,2}){1,2})\s*[—–-]\s*(\d+(?::\d{1,2}){1,2})\s*·\s*(.*?)\s*\*\*\s*$"
)


# ---------------------------------------------------------------- texto


def pack(pieces, max_chars):
    """Une piezas consecutivas en bloques de hasta max_chars caracteres."""
    out, cur = [], ""
    for p in pieces:
        if not cur:
            cur = p
        elif len(cur) + 1 + len(p) <= max_chars:
            cur = f"{cur} {p}"
        else:
            out.append(cur)
            cur = p
    if cur:
        out.append(cur)
    return out


def split_long(sentence, max_chars):
    """Parte una oracion demasiado larga por comas/punto y coma y, si hace falta, por palabras."""
    if len(sentence) <= max_chars:
        return [sentence]
    parts = []
    for piece in SOFT_BREAK.split(sentence):
        if len(piece) <= max_chars:
            parts.append(piece)
        else:
            parts.extend(pack(piece.split(), max_chars))
    return pack(parts, max_chars)


def bloques_de_parrafo(para, max_chars):
    para = re.sub(r"\s+", " ", para).strip()
    sentences = []
    for s in SENT_END.split(para):
        s = s.strip()
        if s:
            sentences.extend(split_long(s, max_chars))
    return pack(sentences, max_chars)


def make_chunks(text, max_chars, pause, para_pause):
    """Guion libre -> [{texto, pausa, marca}] (marca None: va justo despues del anterior)."""
    chunks = []
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    for para in paragraphs:
        blocks = bloques_de_parrafo(para, max_chars)
        for i, b in enumerate(blocks):
            last = i == len(blocks) - 1
            chunks.append({"texto": b, "pausa": para_pause if last else pause, "marca": None})
    return chunks


def a_segundos(marca):
    s = 0
    for parte in marca.split(":"):
        s = s * 60 + int(parte)
    return float(s)


def piezas_de_guion(md):
    """guion.md de un paquete -> {id_pieza: {"titulo", "momentos": [(inicio, fin, tipo, texto)]}}."""
    piezas, actual, momento = {}, None, None
    for linea in md.splitlines():
        s = linea.strip()
        if s.startswith("## "):
            titulo = s[3:].strip()
            actual = {"titulo": titulo, "momentos": []}
            piezas[titulo.split("·")[0].strip()] = actual
            momento = None
            continue
        if actual is None:
            continue
        m = MARCA.match(s)
        if m:
            momento = [a_segundos(m.group(1)), a_segundos(m.group(2)), m.group(3), []]
            actual["momentos"].append(momento)
            continue
        if momento is not None and s and not (s.startswith("[") and s.endswith("]")):
            momento[3].append(s)
    for p in piezas.values():
        p["momentos"] = [(a, b, t, " ".join(txt)) for a, b, t, txt in p["momentos"] if txt]
    return piezas


def chunks_de_momentos(momentos, max_chars, pause):
    """Cada momento empieza en su marca; si es largo se parte en varios bloques seguidos."""
    chunks = []
    for inicio, _fin, _tipo, texto in momentos:
        for i, b in enumerate(bloques_de_parrafo(texto, max_chars)):
            chunks.append({"texto": b, "pausa": pause, "marca": inicio if i == 0 else None})
    return chunks


def cargar_pronunciaciones(ruta):
    if not ruta:
        return []
    return [tuple(par) for par in json.loads(Path(ruta).read_text(encoding="utf-8"))]


def texto_para_voz(texto, pronunciaciones):
    """Aplica el diccionario a palabras completas (GPT cambia, GPTX no), igual que narrar.mjs."""
    t = texto
    for palabra, lectura in pronunciaciones:
        t = re.sub(rf"(?<![\w]){re.escape(palabra)}(?![\w])", lectura, t)
    return t


# ---------------------------------------------------------------- tiempos


def colocar(chunks, duraciones):
    """Inicio de cada bloque en segundos y cuanto se retraso respecto a su marca."""
    t, salida = 0.0, []
    for c, dur in zip(chunks, duraciones):
        inicio = t if c["marca"] is None else max(t, c["marca"])
        retraso = 0.0 if c["marca"] is None else inicio - c["marca"]
        salida.append({"inicio": inicio, "duracion": dur, "retraso": retraso})
        t = inicio + dur + c["pausa"]
    return salida


def tiempo_srt(s):
    ms = int(round(s * 1000))
    h, ms = divmod(ms, 3600000)
    m, ms = divmod(ms, 60000)
    seg, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{seg:02d},{ms:03d}"


def escribir_srt(ruta, chunks, colocados):
    with open(ruta, "w", encoding="utf-8") as fh:
        for n, (c, p) in enumerate(zip(chunks, colocados), start=1):
            fh.write(f"{n}\n{tiempo_srt(p['inicio'])} --> {tiempo_srt(p['inicio'] + p['duracion'])}\n{c['texto']}\n\n")


def parse_redo(value):
    if not value:
        return set()
    return {int(x) for x in value.split(",") if x.strip()}


def nombre_limpio(t):
    return re.sub(r"[^A-Za-z0-9]+", "-", t).strip("-").lower() or "narracion"


# ---------------------------------------------------------------- resolve


def carpeta_scripts_resolve():
    appdata = os.environ.get("APPDATA")
    if not appdata:
        sys.exit("No encuentro %APPDATA%: este instalador es para Windows.")
    return Path(appdata) / "Blackmagic Design" / "DaVinci Resolve" / "Support" / "Fusion" / "Scripts" / "Utility"


SCRIPT_RESOLVE = "Voz clonada - importar narracion.py"


def fuente_resolve():
    """El script de Resolve tal como debe quedar instalado (con la ruta del puntero ya puesta)."""
    fuente = (AQUI / "resolve_importar.py").read_text(encoding="utf-8")
    return fuente.replace('PUNTERO = r""', f'PUNTERO = r"{PUNTERO}"', 1)


def instalar_resolve():
    destino = carpeta_scripts_resolve() / SCRIPT_RESOLVE
    destino.parent.mkdir(parents=True, exist_ok=True)
    destino.write_text(fuente_resolve(), encoding="utf-8")
    print(f"Instalado: {destino}")
    print("En Resolve: Workspace > Scripts > Voz clonada - importar narracion (reinicia Resolve si no aparece).")


def resolve_al_dia():
    """Instala o actualiza el script de Resolve si hace falta (lo llama `voz.py narrar` siempre). -> mensaje."""
    if not os.environ.get("APPDATA"):
        return "Script de Resolve: no es Windows, no se instala."
    destino = carpeta_scripts_resolve() / SCRIPT_RESOLVE
    fuente = fuente_resolve()
    try:
        if destino.exists() and destino.read_text(encoding="utf-8") == fuente:
            return "Script de Resolve: al dia."
        nuevo = not destino.exists()
        destino.parent.mkdir(parents=True, exist_ok=True)
        destino.write_text(fuente, encoding="utf-8")
    except OSError as e:
        return f"Script de Resolve: no pude instalarlo ({e}). Prueba `voz.py instalar-resolve`."
    return f"Script de Resolve: {'instalado' if nuevo else 'actualizado'} ({destino}). Si Resolve estaba abierto y no aparece, reinicialo."


# ---------------------------------------------------------------- principal


def huella_de_voz(model, ref, ref_text):
    p = Path(ref)
    datos = f"{model}|{p.resolve()}|{p.stat().st_size}|{p.stat().st_mtime_ns}|{ref_text}"
    return hashlib.sha1(datos.encode("utf-8")).hexdigest()[:16]


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description="Narracion con voz clonada (Qwen3-TTS)")
    ap.add_argument("--ref", default=str(REF_WAV), help="Audio de referencia de tu voz (WAV)")
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--ref-text", help="Transcripcion exacta del audio de referencia")
    g.add_argument("--ref-text-file", default=str(REF_TXT), help="Archivo .txt con la transcripcion exacta")
    fuente = ap.add_mutually_exclusive_group()
    fuente.add_argument("--text-file", help="Guion libre (.txt) a narrar de corrido")
    fuente.add_argument("--guion", help="guion.md de un paquete (paquete-jN/guion.md)")
    ap.add_argument("--pieza", help="Con --guion: pieza a narrar (parte-1, clip-2...). Sin ella, lista las piezas")
    ap.add_argument("--out", help="WAV de salida (por defecto grabaciones/voz-clonada/salidas/<nombre>/<nombre>.wav)")
    ap.add_argument("--language", default="Spanish")
    ap.add_argument("--model", default="Qwen/Qwen3-TTS-12Hz-1.7B-Base")
    ap.add_argument("--max-chars", type=int, default=280, help="Tamano maximo de cada bloque")
    ap.add_argument("--pause", type=float, default=0.25, help="Silencio minimo entre bloques (s)")
    ap.add_argument("--para-pause", type=float, default=0.8, help="Silencio entre parrafos en guion libre (s)")
    ap.add_argument("--pronunciaciones", default=str(PRONUNCIACIONES), help="Diccionario [[palabra, lectura], ...]")
    ap.add_argument("--sin-pronunciaciones", action="store_true", help="Leer el texto tal cual")
    ap.add_argument("--redo", default="", help="Bloques a regenerar, ej. 5,12")
    ap.add_argument("--force", action="store_true", help="Regenerar todo desde cero")
    ap.add_argument("--flash", action="store_true", help="Usar FlashAttention 2 (si la instalaste)")
    ap.add_argument("--plan", action="store_true", help="Solo mostrar los bloques; no carga el modelo")
    ap.add_argument("--instalar-resolve", action="store_true", help="Copiar el script de importacion a DaVinci Resolve")
    args = ap.parse_args()

    if args.instalar_resolve:
        instalar_resolve()
        return

    # 1) Que se va a decir
    if args.guion:
        piezas = piezas_de_guion(Path(args.guion).read_text(encoding="utf-8"))
        if not args.pieza or args.pieza not in piezas:
            if args.pieza:
                print(f"No hay pieza «{args.pieza}» en {args.guion}.")
            print("Piezas con texto para narrar:")
            for pid, p in piezas.items():
                if p["momentos"]:
                    print(f"  {pid:<12} {len(p['momentos'])} momentos  ·  {p['titulo']}")
            sys.exit(0 if not args.pieza else 1)
        chunks = chunks_de_momentos(piezas[args.pieza]["momentos"], args.max_chars, args.pause)
        paquete = Path(args.guion).resolve().parent
        nombre = nombre_limpio(f"{paquete.parent.name}-{paquete.name}-{args.pieza}")
    elif args.text_file:
        chunks = make_chunks(Path(args.text_file).read_text(encoding="utf-8"), args.max_chars, args.pause, args.para_pause)
        nombre = nombre_limpio(Path(args.text_file).stem)
    else:
        ap.error("falta --text-file o --guion")
    if not chunks:
        sys.exit("El guion esta vacio.")

    pron = [] if args.sin_pronunciaciones else cargar_pronunciaciones(args.pronunciaciones)
    for c in chunks:
        c["voz"] = texto_para_voz(c["texto"], pron)

    out_path = Path(args.out) if args.out else SALIDAS / nombre / f"{nombre}.wav"
    work = out_path.parent / (out_path.stem + "_bloques")
    total_chars = sum(len(c["voz"]) for c in chunks)
    print(f"{len(chunks)} bloques, {total_chars} caracteres. Salida: {out_path}")

    if args.plan:
        for i, c in enumerate(chunks, start=1):
            marca = "" if c["marca"] is None else f"[{int(c['marca'] // 60)}:{int(c['marca'] % 60):02d}] "
            extra = f"   (voz: {c['voz']})" if c["voz"] != c["texto"] else ""
            print(f"{i:04d}: {marca}{c['texto']}{extra}")
        return

    # 2) Generar lo que falte (imports pesados solo aqui)
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
    import numpy as np
    import soundfile as sf
    import torch

    if not torch.cuda.is_available():
        sys.exit(
            "PyTorch no ve tu GPU (probablemente esta instalada la version solo-CPU).\n"
            "Reinstala PyTorch con CUDA desde https://pytorch.org/get-started/locally/"
        )
    if not Path(args.ref).exists():
        sys.exit(f"No encuentro el audio de referencia: {args.ref}\nVer herramientas/voz-clonada/LEEME.md, paso 2.")
    if args.ref_text:
        ref_text = args.ref_text.strip()
    elif Path(args.ref_text_file).exists():
        ref_text = Path(args.ref_text_file).read_text(encoding="utf-8").strip()
    else:
        sys.exit(f"No encuentro la transcripcion de la referencia: {args.ref_text_file}")

    work.mkdir(parents=True, exist_ok=True)
    manifest_path = work / "manifest.json"
    old = {}
    if manifest_path.exists() and not args.force:
        old = json.loads(manifest_path.read_text(encoding="utf-8"))
    voz = huella_de_voz(args.model, args.ref, ref_text)
    if old and old.get("voz") != voz:
        print("La referencia o el modelo cambiaron desde la ultima vez: se regeneran todos los bloques.")
        old = {}
    old_texts = old.get("texts", {})
    redo = parse_redo(args.redo)

    todo = []
    for i, c in enumerate(chunks, start=1):
        f = work / f"{i:04d}.wav"
        if args.force or i in redo or old_texts.get(str(i)) != c["voz"] or not f.exists():
            todo.append(i)

    sr = old.get("sr")
    if todo:
        from qwen_tts import Qwen3TTSModel

        print(f"Cargando modelo {args.model} ...")
        kwargs = dict(device_map="cuda:0", dtype=torch.bfloat16)
        if args.flash:
            kwargs["attn_implementation"] = "flash_attention_2"
        model = Qwen3TTSModel.from_pretrained(args.model, **kwargs)
        prompt = model.create_voice_clone_prompt(ref_audio=args.ref, ref_text=ref_text, x_vector_only_mode=False)

        t0 = time.time()
        for n, i in enumerate(todo, start=1):
            wavs, sr = model.generate_voice_clone(
                text=chunks[i - 1]["voz"], language=args.language, voice_clone_prompt=prompt
            )
            audio = np.asarray(wavs[0], dtype=np.float32).reshape(-1)
            sf.write(work / f"{i:04d}.wav", audio, sr)
            old_texts[str(i)] = chunks[i - 1]["voz"]
            # Guardar progreso en cada bloque para poder reanudar
            manifest_path.write_text(
                json.dumps({"sr": sr, "voz": voz, "texts": old_texts}, ensure_ascii=False, indent=1),
                encoding="utf-8",
            )
            elapsed = time.time() - t0
            eta = elapsed / n * (len(todo) - n)
            print(f"[{n}/{len(todo)}] bloque {i} listo ({len(audio)/sr:.1f}s de audio) - faltan ~{eta/60:.1f} min")
        del model
        torch.cuda.empty_cache()

    # 3) Colocar en el tiempo y unir
    datos = []
    for i in range(1, len(chunks) + 1):
        d, file_sr = sf.read(work / f"{i:04d}.wav", dtype="float32")
        sr = sr or file_sr
        datos.append(d if d.ndim == 1 else d.mean(axis=1))
    colocados = colocar(chunks, [len(d) / sr for d in datos])
    largo = max(int(round((p["inicio"] + p["duracion"]) * sr)) for p in colocados)
    full = np.zeros(largo + int(0.5 * sr), dtype=np.float32)
    for d, p in zip(datos, colocados):
        a = int(round(p["inicio"] * sr))
        full[a : a + len(d)] += d[: len(full) - a]
    peak = float(np.max(np.abs(full)))
    if peak > 0:
        full *= 0.95 / peak  # evita saturacion
    sf.write(out_path, full, sr)

    srt = out_path.with_suffix(".srt")
    escribir_srt(srt, chunks, colocados)
    resumen = out_path.with_suffix(".json")
    resumen.write_text(
        json.dumps(
            {
                "nombre": nombre if not args.out else out_path.stem,
                "sr": sr,
                "wav": str(out_path.resolve()),
                "srt": str(srt.resolve()),
                "modo": "guion" if args.guion else "libre",
                "bloques": [
                    {
                        "n": i,
                        "archivo": str((work / f"{i:04d}.wav").resolve()),
                        "inicio": round(p["inicio"], 3),
                        "duracion": round(p["duracion"], 3),
                        "texto": c["texto"],
                    }
                    for i, (c, p) in enumerate(zip(chunks, colocados), start=1)
                ],
            },
            ensure_ascii=False,
            indent=1,
        ),
        encoding="utf-8",
    )
    PUNTERO.parent.mkdir(parents=True, exist_ok=True)
    PUNTERO.write_text(json.dumps({"narracion": str(resumen.resolve())}, ensure_ascii=False), encoding="utf-8")

    with (work / "bloques.txt").open("w", encoding="utf-8") as fh:
        for i, (c, p) in enumerate(zip(chunks, colocados), start=1):
            fh.write(f"{i:04d} [{tiempo_srt(p['inicio'])[:-4]}]: {c['texto']}\n")

    print(f"\nListo: {out_path}  ({len(full)/sr/60:.1f} minutos)")
    print(f"Subtitulos: {srt}")
    print(f"Bloques sueltos y su texto: {work}  (bloques.txt)")
    tarde = [(i, p["retraso"]) for i, p in enumerate(colocados, start=1) if p["retraso"] > 0.05]
    if tarde:
        print("\nAviso: la voz no cupo en su hueco y estos bloques empiezan despues de su marca:")
        for i, r in tarde:
            print(f"  bloque {i}: +{r:.1f} s")
        print("Ajusta el montaje en Resolve, recorta el texto o baja --pause.")
    print("\nEn Resolve: Workspace > Scripts > Voz clonada - importar narracion")


if __name__ == "__main__":
    main()
