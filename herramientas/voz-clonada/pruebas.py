r"""Pruebas de la logica de voz.py (sin GPU ni modelos). Ejecutar con el Python del entorno:
    grabaciones\voz-clonada\.venv\Scripts\python.exe herramientas\voz-clonada\pruebas.py
"""
import numpy as np

import acabado
import original
import voz


def prueba_numeros():
    casos = {1: "uno", 21: "veintiuno", 83: "ochenta y tres", 100: "cien", 108: "ciento ocho", 192: "ciento noventa y dos",
             1000: "mil", 1837: "mil ochocientos treinta y siete", 4104: "cuatro mil ciento cuatro", 21000: "veintiun mil"}
    for n, esperado in casos.items():
        assert voz.en_letras(n) == esperado, (n, voz.en_letras(n))
    assert voz.tokens("¿Qué hay en 1.837 casillas?") == "que hay en mil ochocientos treinta y siete casillas".split()
    assert voz.tokens("quinientos") == voz.tokens("500")


def prueba_parseo():
    pares, numerado = voz.parsear_frases("1. Hola a todos.\n2. Hoy vamos\na jugar.\n\n3) Adios.")
    assert numerado and pares == [(1, "Hola a todos."), (2, "Hoy vamos a jugar."), (3, "Adios.")], pares
    pares, numerado = voz.parsear_frases("Primer parrafo.\n\nSegundo parrafo.")
    assert not numerado and [n for n, _ in pares] == [1, 2]
    assert voz.parsear_frases("1. Cuesta 3.5 millones.")[0] == [(1, "Cuesta 3.5 millones.")]
    for malo in ("Intro suelta\n1. Hola", "1. Hola\n1. Otra", "2. Hola\n1. Otra", "1. Hola\n2."):
        try:
            voz.parsear_frases(malo)
        except ValueError:
            continue
        raise AssertionError(f"debio fallar: {malo!r}")


def _palabras(texto, paso=0.5, inicio=0.0):
    return [{"w": w, "ini": inicio + i * paso, "fin": inicio + i * paso + paso - 0.05} for i, w in enumerate(texto.split())]


def prueba_alineacion_con_tropiezo():
    # "Bienvenidos a un un emmm nuevo / Bienvenidos a un nuevo video": la buena es la ultima toma.
    palabras = _palabras("Bienvenidos a un un emmm nuevo Bienvenidos a un nuevo video. Hoy vamos a jugar con dos bots.")
    r = voz.alinear([(1, "Bienvenidos a un nuevo video."), (2, "Hoy vamos a jugar con dos bots.")], palabras)
    assert r[0]["ini"] == 3.0 and r[0]["objetivo"] == 2.45, r[0]  # palabras 6..10
    assert r[1]["ini"] == 5.5 and r[1]["objetivo"] == 3.45, r[1]
    assert not r[0]["estimado"] and r[0]["coincidencia"] == 1.0


def prueba_alineacion_numeros_y_frase_perdida():
    palabras = _palabras("el mapa mide 192 casillas y tiene 2 regiones iguales")
    r = voz.alinear([(1, "El mapa mide ciento noventa y dos casillas."), (2, "Algo que nunca dije en el audio ni de lejos"), (3, "Y tiene dos regiones iguales.")], palabras)
    assert r[0]["objetivo"] and not r[0]["estimado"], r[0]
    assert r[1]["estimado"] and r[1]["objetivo"], r[1]  # duracion estimada con tu ritmo
    assert r[2]["objetivo"] and not r[2]["estimado"], r[2]


def prueba_alinear_sobrantes():
    # Error interno: «a dos» sobra (insercion) y se marca para quitar
    r = voz.alinear([(1, "Hoy enfrentamos a tres bots en un mapa")], _palabras("hoy enfrentamos a dos a tres bots en un mapa"))[0]
    assert r["k_ini"] == 0 and r["k_fin"] == 9 and r["sobrantes"] == [[2, 3]], r
    # Sustitucion («dos» dicho, «tres» escrito): no se corta, porque quitaria una palabra sin reemplazo
    r = voz.alinear([(1, "Hoy tenemos tres bots")], _palabras("hoy tenemos dos bots"))[0]
    assert r["sobrantes"] == [], r
    # Toma repetida: la ventana es la ultima toma y no hay sobrantes dentro
    r = voz.alinear([(1, "Bienvenidos a un nuevo video.")], _palabras("Bienvenidos a un un emmm nuevo Bienvenidos a un nuevo video."))[0]
    assert r["k_ini"] == 6 and r["k_fin"] == 10 and r["sobrantes"] == [], r
    # Frase no encontrada
    r = voz.alinear([(1, "Algo totalmente distinto que nunca se dijo aqui")], _palabras("hola que tal"))[0]
    assert r["k_ini"] is None and r["k_fin"] is None and r["sobrantes"] == [], r


def prueba_ajuste_de_duracion():
    sr = voz.SR_VOZ
    x = (0.3 * np.sin(2 * np.pi * 220 * np.arange(int(2.0 * sr)) / sr)).astype(np.float32)
    y, ritmo = voz.ajustar_duracion(x, sr, 1.8)  # hay que acelerar un 11 %
    assert abs(len(y) / sr - 1.8) < 0.15 and abs(ritmo - 2.0 / 1.8) < 0.01, (len(y) / sr, ritmo)
    y, ritmo = voz.ajustar_duracion(x, sr, 0.5)  # pide x4: se limita a x1.2
    assert ritmo == voz.RITMO_MAX and abs(len(y) / sr - 2.0 / 1.2) < 0.15
    y, ritmo = voz.ajustar_duracion(x, sr, 2.02)  # diferencia minima: no toca el audio
    assert ritmo == 1.0 and len(y) == len(x)


def prueba_nivelado():
    a = np.full(1000, 0.05, dtype=np.float32)
    b = np.full(1000, 0.2, dtype=np.float32)
    c = np.full(1000, 0.1, dtype=np.float32)
    out = voz.nivelar([a, b, c])
    niveles = [float(np.sqrt(np.mean(x**2))) for x in out]
    assert max(niveles) / min(niveles) < 1.3 and max(float(np.max(np.abs(x))) for x in out) <= 0.95 + 1e-6, niveles


def prueba_recorte_de_voz():
    sr = voz.SR_VOZ
    ruido = (np.random.default_rng(1).normal(0, 0.002, 3 * sr)).astype(np.float32)
    ruido[sr : 2 * sr] += (0.3 * np.sin(2 * np.pi * 200 * np.arange(sr) / sr)).astype(np.float32)
    a, b = voz.limites_de_voz(ruido, sr, 0.2, 0.35)
    assert abs(a / sr - 0.8) < 0.03 and abs(b / sr - 2.35) < 0.03, (a / sr, b / sr)


def prueba_segmentar():
    sr = voz.SR_ASR
    t = np.arange(sr) / sr
    tono = lambda seg: (0.3 * np.sin(2 * np.pi * 200 * np.arange(int(seg * sr)) / sr)).astype(np.float32)
    sil = lambda seg: np.zeros(int(seg * sr), dtype=np.float32)
    # clic de 0.3 s, pausa, frase de 2 s, pausa de 0.6 s, repeticion de 3 s
    x = np.concatenate([sil(0.3), tono(0.3), sil(0.5), tono(2.0), sil(0.6), tono(3.0), sil(0.4)])
    r = voz.segmentar(x, sr)
    assert len(r) == 2, r  # el clic se pego a la primera frase; la repeticion queda aparte
    assert r[0][0] < 0.4 and abs(r[1][0] - 3.45) < 0.25 and abs(r[1][1] - 6.6) < 0.4, r


def _habla(seg, amp=0.3, sr=voz.SR_VOZ, hz=200):
    return (amp * np.sin(2 * np.pi * hz * np.arange(int(seg * sr)) / sr)).astype(np.float32)


def prueba_recorte_conserva_cola_suave():
    sr = voz.SR_VOZ
    # 1 s de voz, 0.1 s de cola suave (35 dB mas baja: la ultima silaba), y silencio
    x = np.concatenate([np.zeros(sr // 2, np.float32), _habla(1.0), _habla(0.1, amp=0.3 * 10 ** (-35 / 20)), np.zeros(sr, np.float32)])
    fin_cola = (0.5 + 1.1) * sr
    recortado = voz.recortar_silencios(x, sr)
    assert len(recortado) / sr > 1.1 + 0.08, len(recortado) / sr  # conserva la cola y un margen
    assert len(recortado) / sr < 1.1 + 0.08 + 0.1 + 0.05 + 0.1, len(recortado) / sr  # y no deja el silencio largo
    a, b = voz.limites_de_voz(x, sr, 0.0, 0.0, rel_db=28)
    assert b < fin_cola - 0.05 * sr  # con el umbral viejo (28 dB) la cola se perdia


def prueba_final_cortado():
    sr = voz.SR_VOZ
    natural = np.concatenate([_habla(1.0), _habla(0.15, amp=0.01), np.zeros(int(0.05 * sr), np.float32)])
    cortado = _habla(1.2)  # termina con la voz a todo volumen
    assert not voz.final_cortado(natural, sr)
    assert voz.final_cortado(cortado, sr)
    assert not voz.final_cortado(_habla(0.1), sr)  # demasiado corto para opinar


def prueba_puntaje():
    assert voz.puntaje(0.98, 0.0, False) > voz.puntaje(0.96, 0.0, False)  # gana el que mas se parece
    assert voz.puntaje(0.96, 0.0, False) > voz.puntaje(0.98, 0.0, True)  # una toma cortada casi nunca gana
    assert voz.puntaje(0.97, 0.02, False) > voz.puntaje(0.97, 0.30, False)  # a igual parecido, la de duracion mas cercana


def prueba_fundidos():
    x = np.ones(voz.SR_VOZ, dtype=np.float32)
    y = voz.con_fundidos(x, voz.SR_VOZ)
    assert y[0] == 0 and y[-1] < 0.01 and y[len(y) // 2] == 1.0 and len(y) == len(x)
    assert x[0] == 1.0  # no toca el original


def prueba_ajuste_conserva_el_final():
    sr = voz.SR_VOZ
    cuerpo = _habla(1.0)
    cola = _habla(0.2, amp=0.3) * np.linspace(1, 0, int(0.2 * sr), dtype=np.float32)  # la ultima silaba se apaga sola
    x = np.concatenate([cuerpo, cola, np.zeros(int(0.08 * sr), np.float32)])
    assert not voz.final_cortado(x, sr)
    voz_original = 1.2  # cuerpo + cola
    for objetivo in (1.0, 1.5):  # acelerar y frenar
        y, ritmo = voz.ajustar_duracion(x, sr, objetivo)
        assert not voz.final_cortado(y, sr), objetivo
        # la cola sigue ahi: la parte con voz dura lo que toca por el ritmo aplicado (no pierde la ultima silaba)
        a, b = voz.limites_de_voz(y, sr, 0.0, 0.0, rel_db=40, ruido=False)
        assert abs((b - a) / sr - voz_original / ritmo) < 0.08, ((b - a) / sr, voz_original / ritmo)


def prueba_recorte_con_poco_silencio():
    # Una toma sin apenas silencio y con la ultima silaba apagandose: el percentil 10 cae sobre la cola.
    sr = voz.SR_VOZ
    t = lambda s: np.arange(int(s * sr)) / sr
    cuerpo = (0.3 * np.sin(2 * np.pi * 200 * t(1.0))).astype(np.float32)
    cola = ((0.3 * np.sin(2 * np.pi * 200 * t(0.2))) * np.linspace(1, 0, int(0.2 * sr))).astype(np.float32)
    x = np.concatenate([cuerpo, cola, np.zeros(int(0.08 * sr), np.float32)])
    _, b_viejo = voz.limites_de_voz(x, sr, 0.0, 0.0, rel_db=40, ruido=True)
    _, b = voz.limites_de_voz(x, sr, 0.0, 0.0, rel_db=40, ruido=False)
    assert b_viejo / sr < 1.1  # el umbral con ruido de fondo se comia 0.14 s de la cola
    assert b / sr > 1.17, b / sr  # sin ese suelo conserva la ultima silaba entera
    assert len(voz.recortar_silencios(x, sr)) / sr > 1.2


def _grabacion(segs, sr=voz.SR_VOZ):
    """[("palabra", seg) | (None, seg_silencio)] -> (audio con ruido de fondo -60 dB, palabras con marcas exactas)."""
    partes, palabras, t = [], [], 0.0
    for w, seg in segs:
        partes.append(_habla(seg) if w else np.zeros(int(seg * sr), np.float32))
        if w:
            palabras.append({"w": w, "ini": round(t, 3), "fin": round(t + seg, 3)})
        t += seg
    x = np.concatenate(partes)
    return x + np.random.default_rng(7).normal(0, 0.001, len(x)).astype(np.float32), palabras


def _frase(segs, texto):
    x, palabras = _grabacion(segs)
    item = voz.alinear([(1, texto)], palabras)[0]
    marcos = original.marcos_de_voz(x, voz.SR_VOZ)
    audio, info = original.cortar_frase(x, voz.SR_VOZ, palabras, item, marcos)
    return x, palabras, item, audio, info


def prueba_original_ultima_toma():
    # «Bienvenidos a un» (tropiezo), pausa, y la frase completa: solo entra la ultima toma
    segs = [("bienvenidos", 0.5), (None, 0.1), ("a", 0.2), (None, 0.1), ("un", 0.3), (None, 0.6),
            ("bienvenidos", 0.5), (None, 0.1), ("a", 0.2), (None, 0.1), ("un", 0.3), (None, 0.1), ("nuevo", 0.4), (None, 0.1), ("video", 0.5), (None, 0.5)]
    _, _, _, audio, info = _frase(segs, "Bienvenidos a un nuevo video.")
    assert abs(info["ini"] - (1.8 - 0.04)) < 0.03, info  # la segunda toma empieza en 1.8 s
    assert abs(info["fin"] - (4.1 + 0.08)) < 0.03, info  # y termina en 4.1 s
    assert abs(len(audio) / voz.SR_VOZ - (info["fin"] - info["ini"])) < 0.01 and not info["cortes"] and not info["avisos"]


def prueba_original_quita_error_con_pausa():
    # «... dos bots (pausa) perdon (pausa) en un mapa»: «perdon» sobra y tiene pausa a cada lado
    segs = [("hoy", 0.3), (None, 0.1), ("enfrentamos", 0.6), (None, 0.1), ("a", 0.2), (None, 0.1), ("dos", 0.3), (None, 0.1), ("bots", 0.4),
            (None, 0.4), ("perdon", 0.4), (None, 0.4), ("en", 0.2), (None, 0.1), ("un", 0.2), (None, 0.1), ("mapa", 0.4), (None, 0.5)]
    _, _, item, audio, info = _frase(segs, "Hoy enfrentamos a dos bots en un mapa.")
    assert item["sobrantes"] == [[5, 5]], item
    assert len(info["cortes"]) == 1 and info["cortes"][0][2] == "perdon" and not info["avisos"], info
    a, b = info["cortes"][0][:2]
    assert 2.4 <= a <= 2.6 and 3.2 <= b <= 3.4, info  # se corta a mitad de cada pausa (2.2-2.6 y 3.0-3.4)
    esperado = (info["fin"] - info["ini"]) - (b - a)
    assert abs(len(audio) / voz.SR_VOZ - esperado) < 0.02, (len(audio) / voz.SR_VOZ, esperado)


def prueba_original_avisa_error_sin_pausa():
    segs = [("hoy", 0.3), (None, 0.05), ("enfrentamos", 0.6), (None, 0.05), ("a", 0.2), (None, 0.05), ("dos", 0.3), (None, 0.05), ("bots", 0.4),
            (None, 0.05), ("perdon", 0.4), (None, 0.05), ("en", 0.2), (None, 0.05), ("un", 0.2), (None, 0.05), ("mapa", 0.4), (None, 0.5)]
    _, _, _, audio, info = _frase(segs, "Hoy enfrentamos a dos bots en un mapa.")
    assert not info["cortes"] and len(info["avisos"]) == 1 and info["avisos"][0][2] == "perdon", info
    assert abs(len(audio) / voz.SR_VOZ - (info["fin"] - info["ini"])) < 0.01


def prueba_original_bordes():
    # «la» es de otra frase; «casa» tiene una cola suave (-35 dB) y Whisper marca tarde el inicio y pronto el final
    sr = voz.SR_VOZ
    x, palabras = _grabacion([(None, 0.2), ("la", 0.3), (None, 0.15), ("casa", 0.5), (None, 0.6)])
    cola = _habla(0.1, amp=0.3 * 10 ** (-35 / 20))
    x[int(1.15 * sr) : int(1.15 * sr) + len(cola)] += cola
    palabras[1] = {"w": "casa", "ini": 0.75, "fin": 1.05}
    item = voz.alinear([(1, "Casa.")], palabras)[0]
    _, info = original.cortar_frase(x, sr, palabras, item, original.marcos_de_voz(x, sr))
    assert 0.5 <= info["ini"] <= 0.65, info  # incluye el arranque real (0.65) sin entrar en «la» (termina en 0.5)
    assert info["fin"] >= 1.25, info  # incluye la cola suave entera


def prueba_original_no_usado():
    _, palabras = _grabacion([("bienvenidos", 0.5), (None, 0.6), ("bienvenidos", 0.5), (None, 0.1), ("amigos", 0.5)])
    items = voz.alinear([(1, "Bienvenidos amigos.")], palabras)
    assert original.no_usado(palabras, items) == [[0.0, 0.5, "bienvenidos"]], original.no_usado(palabras, items)


def prueba_acabado_lufs():
    sr = voz.SR_VOZ
    rng = np.random.default_rng(3)
    # dos «frases» de habla sintetica (tono con pulsos) a niveles distintos y un pico suelto que obliga al limitador
    pulso = lambda seg, amp: (amp * np.sin(2 * np.pi * 300 * np.arange(int(seg * sr)) / sr) * (0.6 + 0.4 * np.sin(2 * np.pi * 3 * np.arange(int(seg * sr)) / sr))).astype(np.float32)
    a, b = pulso(2.0, 0.03), pulso(1.5, 0.015)
    chasquido = (0.15 * np.sin(2 * np.pi * 3000 * np.arange(120) / sr) * np.hanning(120)).astype(np.float32)
    a[sr // 2 : sr // 2 + 120] += chasquido  # una «p» fuerte: tras subir el volumen pasa del techo
    lufs0, _ = acabado.medir(np.concatenate([a, b]), sr)
    assert lufs0 < -25, lufs0
    out = acabado.a_lufs([a, b], sr)
    assert [len(o) for o in out] == [len(a), len(b)]
    lufs, pico = acabado.medir(np.concatenate(out), sr)
    assert abs(lufs + 16) < 1.0 and pico <= -1.5, (lufs, pico)
    rms = lambda v: float(np.sqrt(np.mean(v[sr:] ** 2)))
    assert abs(rms(out[0]) / rms(out[1]) - rms(a) / rms(b)) < 0.15, "la misma ganancia para todas las frases"
    f = acabado.filtrar(a, sr, acabado.FILTRO_ORIGINAL)
    assert len(f) == len(a) and np.isfinite(f).all()
    # el limitador no desplaza el audio: el pulso sigue en su sitio
    assert abs(int(np.argmax(np.abs(out[0][: sr]))) - sr // 2) < 300


def prueba_disposicion():
    # cada frase empieza donde termina la mas larga de la anterior + la pausa: las tres pistas quedan alineadas
    r = voz.disposicion({"original": {1: 2.0, 2: 3.0}, "normal": {1: 2.2, 2: 2.5}}, [1, 2], 0.6)
    assert r == {1: 0.0, 2: 2.8}, r
    # una frase que falta en la original (no se encontro en la grabacion) no rompe la colocacion
    r = voz.disposicion({"original": {2: 3.0}, "normal": {1: 2.2, 2: 2.5}, "amable": {1: 1.9, 2: 2.6}}, [1, 2], 0.6)
    assert r == {1: 0.0, 2: 2.8}, r


def prueba_cifras_a_letras():
    assert voz.cifras_a_letras("un cuadrado de 192 casillas") == "un cuadrado de ciento noventa y dos casillas"
    assert voz.cifras_a_letras("en 1.837 casos y 21 biomas") == "en mil ochocientos treinta y siete casos y veintiuno biomas"
    assert voz.cifras_a_letras("sin cifras, solo letras") == "sin cifras, solo letras"
    assert voz.texto_hablado("GPT tiene 4 puntos", [("GPT", "ge pe té")]) == "ge pe té tiene cuatro puntos"


if __name__ == "__main__":
    for nombre, fn in sorted(globals().items()):
        if nombre.startswith("prueba_"):
            fn()
            print("OK ", nombre)
