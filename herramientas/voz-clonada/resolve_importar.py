"""
Voz clonada - importar narracion (script para DaVinci Resolve).

Se instala con:  python herramientas/voz-clonada/narrar.py --instalar-resolve
y se corre dentro de Resolve: Workspace > Scripts > Voz clonada - importar narracion.
Funciona en Resolve gratis y Studio (los scripts internos no piden Studio).

Que hace con la ultima narracion generada (voz.py narrar, o narrar.py):
  1. Importa cada voz (tu original, normal, amable...) al Media Pool, en
     "Voz clonada/<trabajo> - <voz>" (una frase por archivo, el WAV completo y el SRT).
  2. Agrega una pista de audio por voz ("Voz - Original", "Voz - Normal (IA)",
     "Voz - Amable (IA)") a la linea de tiempo actual y pone cada frase en su tiempo, contando
     desde el cabezal (playhead): la frase N cae en el mismo sitio en todas las pistas. Si no
     hay linea de tiempo, crea una. Silencia las pistas que no quieras oir.
Cada frase queda como clip suelto: se puede cortar, mover o ajustar al video.
Mensajes en Workspace > Console.
"""
import json
import os
import re

PUNTERO = r""  # lo rellena narrar.py --instalar-resolve


def avisar(msg):
    print(f"[Voz clonada] {msg}")


def obtener_resolve():
    r = globals().get("resolve")
    if r:
        return r
    import DaVinciResolveScript as dvr  # fuera de Resolve (solo Studio con scripting externo)

    return dvr.scriptapp("Resolve")


def tc_a_frames(tc, fps, drop):
    """Timecode HH:MM:SS:FF (o con ; si es drop frame) -> numero de frame absoluto."""
    h, m, s, f = [int(x) for x in re.split(r"[:;.]", tc.strip())]
    nominal = int(round(fps))
    frames = (h * 3600 + m * 60 + s) * nominal + f
    if drop or ";" in tc:
        saltados = 2 if nominal == 30 else 4 if nominal == 60 else 0
        minutos = h * 60 + m
        frames -= saltados * (minutos - minutos // 10)
    return frames


def nombre_de_pista(nar):
    """«Voz - Original» (tu grabacion), «Voz - Normal (IA)»...; narraciones viejas sin el dato `ia`: como antes."""
    voz = nar.get("voz") or nar["nombre"]
    if "ia" not in nar:
        return f"Voz clonada - {voz}"
    return f"Voz - {voz} (IA)" if nar["ia"] else f"Voz - {voz}"


def carpeta(media_pool, padre, nombre):
    for sub in padre.GetSubFolderList() or []:
        if sub.GetName() == nombre:
            return sub
    return media_pool.AddSubFolder(padre, nombre)


def carpeta_nueva(media_pool, padre, nombre):
    existentes = {sub.GetName() for sub in padre.GetSubFolderList() or []}
    final, n = nombre, 2
    while final in existentes:
        final, n = f"{nombre} ({n})", n + 1
    return media_pool.AddSubFolder(padre, final)


def importar_voz(resolve, proyecto, mp, tl, nar, cero, fps):
    """Una narracion (una voz): Media Pool + una pista de audio con sus frases en su tiempo."""
    raiz = mp.GetRootFolder()
    destino = carpeta_nueva(mp, carpeta(mp, raiz, "Voz clonada"), nar["nombre"])
    mp.SetCurrentFolder(destino)
    rutas = [b["archivo"] for b in nar["bloques"]]
    items = mp.ImportMedia(rutas) or []
    por_nombre = {it.GetName(): it for it in items}
    extras = [p for p in (nar.get("wav"), nar.get("srt")) if p and os.path.exists(p)]
    if extras:
        mp.ImportMedia(extras)
    if len(por_nombre) < len(rutas):
        avisar(f"{nar['nombre']}: solo se importaron {len(por_nombre)} de {len(rutas)} frases.")

    tl.AddTrack("audio", "mono")
    pista = tl.GetTrackCount("audio")
    tl.SetTrackName("audio", pista, nombre_de_pista(nar))

    clips = []
    for b in nar["bloques"]:
        it = por_nombre.get(os.path.basename(b["archivo"]))
        if not it:
            continue
        largo = max(1, int(b["duracion"] * fps))
        clips.append(
            {
                "mediaPoolItem": it,
                "startFrame": 0,
                "endFrame": largo - 1,
                "mediaType": 2,
                "trackIndex": pista,
                "recordFrame": cero + int(round(b["inicio"] * fps)),
            }
        )
    puestos = mp.AppendToTimeline(clips) or []
    avisar(f"{nar['nombre']}: {len(puestos)} de {len(nar['bloques'])} frases en la pista de audio {pista}.")


def principal():
    if not PUNTERO or not os.path.exists(PUNTERO):
        avisar(f"No encuentro {PUNTERO or 'el puntero'}: genera primero una narracion.")
        return
    with open(PUNTERO, encoding="utf-8") as fh:
        puntero = json.load(fh)
    rutas = puntero.get("narraciones") or [puntero["narracion"]]
    narraciones = []
    for ruta in rutas:
        with open(ruta, encoding="utf-8") as fh:
            narraciones.append(json.load(fh))

    resolve = obtener_resolve()
    proyecto = resolve.GetProjectManager().GetCurrentProject()
    if not proyecto:
        avisar("Abre un proyecto antes de correr el script.")
        return
    mp = proyecto.GetMediaPool()

    tl = proyecto.GetCurrentTimeline()
    if not tl:
        tl = mp.CreateEmptyTimeline(f"Voz clonada - {narraciones[0]['nombre']}")
        if not tl:
            avisar("No pude crear una linea de tiempo.")
            return
        proyecto.SetCurrentTimeline(tl)
    fps = float(tl.GetSetting("timelineFrameRate") or proyecto.GetSetting("timelineFrameRate"))
    drop = str(tl.GetSetting("timelineDropFrameTimecode")) in ("1", "True", "true")
    try:
        cero = tc_a_frames(tl.GetCurrentTimecode(), fps, drop)
    except Exception:
        cero = tl.GetStartFrame()
    inicio = tl.GetCurrentTimecode()

    for nar in narraciones:
        importar_voz(resolve, proyecto, mp, tl, nar, cero, fps)
    avisar(f"Listo desde {inicio}. {len(narraciones)} voz/voces; silencia las pistas que no quieras oir.")


principal()
