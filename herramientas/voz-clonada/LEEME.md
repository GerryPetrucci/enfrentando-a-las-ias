# Narración con tu voz clonada (Qwen3-TTS, local)

Narra con la voz del dueño del canal, en esta computadora y sin suscripciones, y deja los
audios listos para cortarlos en DaVinci Resolve. Complementa a `herramientas/narrar.mjs`
(Piper, la voz automática de las escenas): esto es para la narración humana de los videos.

> **Regla del proyecto: todo audio con la voz clonada se genera por este flujo**
> (`voz.py`, abajo), siempre en las dos voces para que el dueño elija. Se decidió el 22-11-2026.
> Desde el 23-11-2026, si hay grabación, `narrar` entrega **tres pistas**: tu voz original (limpia
> y sin repeticiones), la IA normal y la IA amable, todas con el mismo acabado. Sin opciones nuevas.

- Motor: Qwen3-TTS `Qwen/Qwen3-TTS-12Hz-1.7B-Base` (Apache-2.0, uso comercial permitido).
  Plan B si falta memoria: `--model Qwen/Qwen3-TTS-12Hz-0.6B-Base`.
- **Nada de voz se versiona** (el repo es público): referencias, entorno, trabajos y salidas
  viven en `grabaciones/voz-clonada/`, que git ignora. Aquí solo hay código.
- Algunas plataformas (YouTube, TikTok) piden marcar la voz como sintética o alterada:
  revisar sus reglas vigentes antes de subir.

## El flujo

```text
1. Grabas tu voz de corrido      Si te equivocas, haces una pausa y repites la frase completa.
2. Transcribir                   Claude te devuelve lo que dijiste, literal (con los tropiezos).
3. Tú devuelves el texto limpio  Cada frase numerada: «1. », «2. », ... (un número = un clip).
4. Narrar                        Tres voces: tu original (limpia, sin repeticiones ni errores),
                                 IA normal e IA amable, cada frase con la duración que tuvo en tu
                                 grabación; acabado a -16 LUFS e informe.txt. Todo automático.
5. Eliges la voz que suene mejor, e importas a Resolve: una pista por voz, un clip por frase,
   la frase N en el mismo sitio en las tres pistas.
```

También se puede partir solo de **texto** (sin grabación): se salta el paso 1 y 2, y cada frase
dura lo que dura la voz al hablar natural. El paso 3 (frases numeradas) sigue igual.

## Resumen rápido

```powershell
$py = "grabaciones\voz-clonada\.venv\Scripts\python.exe"
& $py herramientas\voz-clonada\voz.py transcribir "RUTA\Reglas.m4a"
& $py herramientas\voz-clonada\voz.py narrar reglas --texto texto.txt
& $py herramientas\voz-clonada\voz.py narrar reglas --redo 3,7
& $py herramientas\voz-clonada\voz.py narrar reglas --plan
& $py herramientas\voz-clonada\voz.py voces
& $py herramientas\voz-clonada\voz.py instalar-resolve
```

## Las voces

Cada voz es un audio de referencia tuyo (10–30 s, con su transcripción exacta). El clon copia
el tono y el estilo, no solo el timbre: por eso hay una voz por cada tono que quieras usar.

| Voz | Grabación original | Referencia |
|---|---|---|
| `normal` | `Piloto.m4a` | `referencia/mi_voz.wav` + `mi_voz.txt` |
| `amable` | `Piloto-Amable.m4a` | `referencia/amable.wav` + `amable.txt` |

`narrar` usa **todas** las voces listas, salvo que pidas `--voces normal`. Ver cuáles hay:
`voz.py voces`. Para agregar otro tono (o rehacer uno):

```powershell
& $py herramientas\voz-clonada\voz.py preparar-voz serio "RUTA\Piloto-Serio.m4a" --etiqueta Serio
```

Recorta el silencio, limpia el ruido, nivela y transcribe con Whisper. **Revisa el `.txt`
que deja**: debe decir exactamente lo que dijiste, o la clonación empeora. Tono recomendado:
leer `texto-para-grabar.txt` (unos 25 s) en cuarto sin eco, micrófono a un palmo, sin música.

## 1. Grabar

Un solo archivo de corrido (Grabadora de Windows, OBS, el celular). Si te equivocas:
**pausa de medio segundo y repite la frase completa**; no hace falta parar la grabación. La
transcripción parte la grabación en las pausas, así que la repetición queda separada de lo que
salió mal y se usa la última toma.

## 2. Transcribir

```powershell
& $py herramientas\voz-clonada\voz.py transcribir "RUTA\Reglas.m4a"
```

Crea `trabajos/reglas/` con `transcripcion.txt` (una línea por oración o tramo), la misma con
tiempos (`transcripcion-tiempos.txt`) y `palabras.json` (cada palabra con su segundo; lo usa el
paso 4). La repetición de un tropiezo sale como otra línea.

Whisper (`large-v3-turbo`) tiende a limpiar muletillas ("eh", "emmm"). El comando avisa si
hay voz que no aparece en el texto, para que no se pase por alto.

## 3. El texto, con frases numeradas

```text
1. Bienvenidos a un nuevo video.
2. Hoy enfrentamos a dos bots en un mapa dividido por un muro.
3. ¿Quién ganará?
```

- Cada número es **un clip aparte** en Resolve, con una pausa corta antes del siguiente
  (`--pausa`, 0.6 s por defecto), para que cada frase se corte y se ajuste a su parte del video.
- Una frase puede ocupar varias líneas y tener varias oraciones. Orden creciente, sin repetir.
- Las cifras se pasan a letras solas al hablar («192» → «ciento noventa y dos»; el subtítulo conserva
  «192»), pero siglas y símbolos conviene escribirlos **como se dicen**: los TTS los leen
  mal. El diccionario `herramientas/pronunciaciones.json` (lo comparte Piper) corrige nombres
  de modelos (Claude → «Clod», Gemini → «Yémini»).
- Sin números, cada párrafo se toma como una frase y avisa.

## 4. Narrar

```powershell
& $py herramientas\voz-clonada\voz.py narrar reglas --texto texto.txt
```

Para cada voz y cada frase:

1. Busca en `palabras.json` dónde dijiste esa frase (si la repetiste, la **última** toma) y mide
   cuánto duró: ese es el **objetivo**.
2. La genera varias veces (`--tomas`, 3; `--tomas-cortas`, 6 si dura menos de 3 s, porque ahí el
   clon se desvía más) y se queda con **la toma que más se parece a tu voz** (se mide con el
   codificador de voz del propio modelo; sale como `parecido` en el resumen). Descarta las tomas
   que terminan cortadas: el modelo a veces acaba la frase con la última palabra a medias,
   sobre todo en frases cortas de la voz amable.
3. Acelera o frena esa toma, sin cambiar el tono, para clavar el objetivo. El ajuste está limitado
   a ×0.85–×1.2 para que no suene raro; si una frase se pasa del límite lo dice
   («no llega al objetivo») para que cambies el texto. Una frase corta que la voz dice más rápido
   que tú (p. ej. «Gana quien sobrevive» en la amable) puede quedar más corta: se agrupa con la
   frase vecina o se acepta la diferencia.
4. **Acabado** (`acabado.py`, en las tres voces): iguala el volumen de las frases, suaviza las «s»
   que silban, deja la voz entera a **−16 LUFS** (volumen para redes, la misma ganancia en todas
   sus frases) con un limitador que no deja pasar de −1,5 dB, y pone fundidos de 5/20 ms (para
   que al cortar en Resolve no haya clics).
5. Coloca las frases **igual en las tres pistas**: cada una empieza donde acaba la más larga de la
   anterior, más la pausa.
6. Whisper escucha cada frase (también las de tu original) y avisa cuáles entendió distinto, y si
   **la última palabra** no coincide (señal de final cortado).
7. Deja `informe.txt` en el trabajo (y lo muestra): LUFS, pico y duración de cada voz, lo que se
   quitó de tu grabación y lo que hay que revisar al escuchar.

### Tu voz original (`original.py`)

Con grabación, `narrar` corta también tu voz real en las mismas frases, sin pedirlo:

- Primero la limpia entera: quita graves que retumban, ruido de fondo suave y «s» que silban.
- De cada frase usa la **última toma**: las repeticiones y tropiezos anteriores quedan fuera solos
  (el informe los lista con su segundo: «Quitado de tu grabación»).
- Si **dentro** de una frase dijiste algo que no está en el texto («... dos bots, perdón, en un
  mapa»), se quita solo si hay una **pausa clara antes y después** (se corta a mitad de cada
  pausa). Sin pausa no se corta, porque saldría brusco: el informe lo avisa con su segundo para
  que lo revises en Resolve. Una repetición a media frase («en un... en un mapa») casi nunca tiene
  pausa a los dos lados: mejor **repetir la frase completa**, como siempre.
- Los bordes se buscan con el audio, no solo con las marcas de Whisper: incluyen el arranque y la
  cola suave de la última sílaba, sin entrar en la palabra vecina.
- No se cambia el tono ni la velocidad de tu voz. Una frase que no se encontró en la grabación
  deja su lugar en silencio en la pista original (y se avisa).

La temperatura del modelo es 0.6 (`--temperatura`; el defecto del modelo, 0.9, es más
irregular). No bajar de 0.5: el modelo deja de encontrar el final de la frase y se atasca. Además,
cada frase lleva un tope de tokens para que una toma atascada no genere minutos de audio.

`--plan` muestra solo la alineación (qué segundos de tu grabación es cada frase, objetivo y
coincidencia) sin generar audio. Una frase con `*` no se encontró en la grabación (el texto es
distinto de lo que dijiste) y su duración es estimada con tu ritmo.

Sin grabación (solo texto): `narrar NOMBRE --texto texto.txt` con un nombre nuevo.
`--sin-audio` ignora la grabación aunque exista.

Opciones: `--voces normal` · `--tomas 3` · `--pausa 0.6` · `--redo 3,7` · `--max-chars 280`
(bajarlo si hay desvíos) · `--sin-verificar` · `--sin-pronunciaciones`.

## 5. Elegir y llevar a Resolve

Se escucha cada versión completa:

```text
grabaciones/voz-clonada/trabajos/reglas/reglas-original.wav
grabaciones/voz-clonada/trabajos/reglas/reglas-normal.wav
grabaciones/voz-clonada/trabajos/reglas/reglas-amable.wav
```

El script de Resolve (sirve en Resolve gratis y Studio) lo instala o actualiza `narrar` solo al
terminar; `voz.py instalar-resolve` sigue existiendo por si hace falta a mano.

En Resolve, con el proyecto abierto: cabezal donde empieza la narración (en un paquete, el
**inicio del contenido** de la pieza sobre el video `sinvoz`) y
`Workspace > Scripts > Voz clonada - importar narracion`. Importa las tres voces: una pista de
audio por voz («Voz - Original», «Voz - Normal (IA)», «Voz - Amable (IA)») con un clip por frase,
nombrados `original-frase-01.wav`, `normal-frase-01.wav`, `amable-frase-01.wav`... La frase N cae
en el mismo sitio en las tres. Silencia las pistas que no quieras oír, o bórralas.
Mensajes en `Workspace > Console`. Cada clip se corta, mueve y ajusta con su parte del video.

Las voces ya salen a −16 LUFS integrados (volumen para redes): al mezclar no hace falta subirlas.

## Regenerar lo que suene mal

`--redo 3,7` hace otra toma de esas frases (en las voces de IA; tu original se vuelve a cortar
sola en cada `narrar`, es rápido); si editas el texto de una
frase, solo se regenera esa. Cambiar la referencia de una voz rehace toda esa voz. Después
vuelve a correr el script de Resolve (importa una carpeta nueva, no pisa la anterior).

## Dónde queda todo

```text
grabaciones/voz-clonada/
  .venv/                       Python 3.12 + PyTorch CUDA + qwen-tts
  referencia/                  voces.json, mi_voz.*, amable.* (referencias)
  trabajos/<nombre>/
    original.wav               tu grabación, a 24 kHz
    palabras.json              palabras con tiempos          transcripcion.txt / -tiempos.txt
    texto.txt                  el texto numerado             alineacion.json
    <nombre>-original.wav      tu voz limpia, frases en su sitio (+ .srt y .json)
    <nombre>-normal.wav        la narración completa, con pausas (+ .srt y .json)
    <nombre>-amable.wav
    original/                  tu voz, una frase por archivo
    normal/ y amable/          una frase por archivo y tomas/ (caché para --redo)
    informe.txt                volumen, picos, lo quitado y lo que hay que revisar
  ultima-narracion.json        lo que importa Resolve
```

## Entorno (una sola vez)

```powershell
py -3.12 -m venv grabaciones\voz-clonada\.venv
$py = "grabaciones\voz-clonada\.venv\Scripts\python.exe"
& $py -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu130
& $py -m pip install -U qwen-tts soundfile
& $py -c "import torch; print(torch.cuda.is_available(), torch.cuda.get_device_name(0))"
```

PyTorch con CUDA va **antes** que `qwen-tts` (el `pip install` normal trae la versión solo-CPU en
Windows). No instalar FlashAttention 2. Los modelos (Qwen3-TTS ~4 GB y Whisper ~1.6 GB) se
descargan solos a la caché de Hugging Face la primera vez. Hace falta `ffmpeg` en el PATH
(`winget install Gyan.FFmpeg`, con `rubberband`, que trae la versión *full*).

Pruebas de la lógica (sin GPU): `& $py herramientas\voz-clonada\pruebas.py`.

## Modo básico anterior: `narrar.py`

`narrar.py` narra un `.txt` de corrido (`--text-file`) o una pieza de un `guion.md` de paquete
con sus marcas de tiempo (`--guion ... --pieza parte-1`), con una sola voz. Es el motor de
bloques en el que se apoya `voz.py`; para generar audio del canal se usa `voz.py`. Para un
`guion.md` o una hoja de narración, el texto se escribe primero con frases numeradas y se
narra en modo «solo texto».

## Problemas comunes

| Síntoma | Qué hacer |
|---|---|
| `PyTorch no ve tu GPU` | Reinstala torch con el comando del paso «Entorno» (índice `cu130`). |
| `CUDA out of memory` | Cierra juegos/OBS, usa `0.6B-Base` o baja `--max-chars`. |
| Una frase «no llega al objetivo» | El texto es mucho más largo o corto que lo que dijiste: ajusta las palabras. |
| La voz se desvía o inventa en una frase | `--redo N`; si se repite, baja `--max-chars` a 200. |
| El texto no coincide con la grabación (`*`) | Revisa que el texto numerado diga lo que dijiste, aunque limpio. |
| No aparece en el menú de Scripts | Reinicia Resolve; revisa `%APPDATA%\Blackmagic Design\DaVinci Resolve\Support\Fusion\Scripts\Utility\Voz clonada - importar narracion.py`. |
