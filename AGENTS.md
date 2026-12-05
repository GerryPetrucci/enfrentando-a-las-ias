# Enfrentando a las IAs

Alcance: Lobo en la Aldea (unico juego) y el proyecto en construccion de abajo.
Partidas reproducibles entre modelos, videos y sitio de resultados. Node 20+, ES
modules, cero dependencias, sin build. Espanol; textos publicos con acentos. Los
demas juegos se eliminaron el 7-11-2026 y siguen en el historial de git.

WorldBox (arena de IAs, MVP operativo desde el 7-11-2026): `docs/worldbox.md`, reglas versionadas en
`docs/worldbox-reglas.md`, puente en `worldbox-puente/`. Reglas propias: nada del API del juego se usa sin
verificarlo en el binario (`herramientas/worldbox-ensamblado.mjs`) o en vivo; una acción solo se anuncia con
`verificada:true` tras probarla dos veces; el puente escucha solo en `127.0.0.1` con token (nunca en logs ni en el
repo); modelos reales solo con `--modo=pago` explícito y tope de gasto, jamás sin orden; cambiar reglas o prompt
sube `rules_version`/`prompt_version`; el juego apaga el modo experimental tras cada actualización.

Formato «llanura» (etapa 1, 2 regiones): reglamento `llanura-1.0` (entrada propia `node src/worldbox/llanura/correr-llanura.js`; guía en `docs/worldbox-llanura.md`); mapa llano de un solo tipo por región, solo raza/mineral/bioma + intervenciones; no cambia `era-1.4`.

Formato «era» (E4): segundo reglamento `era-1.0` (`--formato=era`, `docs/worldbox-era.md`); no cambia `auge-real-1.1.0`. Práctica manual con respuestas de chats guardadas y guía de parámetros: `docs/worldbox-era-practica.md` (evidencia en `data/era/`, ignorada por git: no se publica sin orden).

## Condiciones legales por juego (revisadas 4-12-2026; detalle en `privado/planes/legal-worldbox-stellaris-2026-12-04.md`)

- WorldBox: videos monetizables solo con programas de la plataforma y **con enlace https://www.superworldbox.com/ en cada descripción**. El mod, su código
  público y el control por IA no están autorizados por escrito (duda abierta).
- Stellaris: videos gratuitos, **siempre con voz o comentario propio**, monetizables solo con programas de la plataforma (sin patrocinios), sin sugerir
  relación con Paradox; mod gratis, no comercial y sin contenido del juego. El control por teclado y la lectura de registros no están regulados (duda abierta).

## Contrato

- Respetar la instruccion actual del usuario y los cambios ajenos (`git status`).
- **Antes de empezar un juego nuevo: viabilidad legal verificada.** Antes de cualquier diseño, spike, instalación, código o gasto, comprobar en las
  páginas OFICIALES del titular (condiciones de uso, guía de videos, licencias) que el uso previsto está permitido: publicar video y monetizarlo,
  mostrar sus imágenes, nombres y audio, automatizarlo o usar simuladores, mods o herramientas de terceros, y publicar el código en un repo público.
  Anotar en `privado/planes/` las páginas leídas, la fecha, la cita y las condiciones. Una leyenda de atribución no es permiso; que otros lo hagan
  o que el titular lo tolere, tampoco. Sin permiso claro no se empieza; las dudas se presentan al usuario y él decide. Regla decidida 4-12-2026.
- No leer `.env` ni llaves. Sin API pagada, commit, push, PR o fusion sin orden.
  Al avisar una subida, aplicar `docs/politica-publicacion.md` (solo entonces).
- No publicar `privado/`, datos completos, voz ni grabaciones. Los planes y
  resultados ineditos van en privado. No invocar otros asistentes sin autorizacion.
- Motor valida acciones; la IA no modifica estado. Azar solo mediante RNG con seed.
  Reglas/prompts se versionan: revisar spec antes de tocarlos. No retocar partidas.
- La web no importa src/herramientas. Paleta en `web/paleta.js`, fuentes locales,
  zonas seguras; verificar capturas antes de afirmar una mejora grafica.
- Paginas de revision/prueba generadas (REVISAR.html, `ver-piloto.mjs` y similares,
  cualquier juego) usan los tokens de marca del sitio publico (tipografia y paleta
  de `web/sitio.css`: Barlow Condensed en titulos, Inter en texto, `--oro/--noche/
  --panel/--hueso/--borde`), no un estilo generico aparte. Si muestran una
  grabacion/reproduccion, incluyen velocidad ajustable y una barra de avance con
  retroceso/adelanto, no solo Reproducir/Reiniciar. Regla decidida 24-10-2026.
- **Ya no hay gancho «Próximamente» aparte, en ningún juego (decidido 18-11-2026).** Sustituye a la regla del 25-10-2026: el gancho va dentro del mismo video, en sus primeros ~10 s (la voz plantea la pregunta mientras pasan pedazos de la partida **sin
  revelar el resultado**) y después viene la explicación de reglas. WorldBox: `privado/planes/worldbox-video-por-tramos-plan-2026-11-18.md`. El código que generaba el gancho aparte (`web/casino/gancho.js`, `herramientas/gancho-imagen.mjs`, `web/gancho-imagen.html`,
  `ARTE_GANCHO` y el paso del paquete que lo arma) sigue en el repo hasta que el usuario ordene quitarlo; no se generan ganchos nuevos ni se agrega arte de gancho a juegos nuevos. Lo que más abajo dice de «gancho» (cierre, `jN`, título y hashtags) aplica solo si alguna pieza vieja lo sigue usando.
- Narración (voz y subtítulos): nunca se lee el número de jugador/asiento. Se dice el nombre del modelo («Grok»); si un modelo ocupa varios asientos lleva letra por
  orden de asiento («Grok A», «Grok B», «Grok C»). El número solo se escribe en pantalla, desde 1 y sin cero a la izquierda. Lo que un modelo cita de otro en su mensaje («asiento 5»,
  «al 0», «Lobo 4», «entre 3,6,7») se traduce al nombre en voz, subtítulos y tarjeta. Un mensaje de varias tarjetas (1/4, 2/4...) dice «X dice» solo en la primera. Regla decidida
  25-10-2026 (Lobo: `web/casino/lobo-nombres.js`; el motor y el prompt siguen contando asientos desde 0: es solo presentación).
- Cierre de cada video (`web/casino/cierre.js`): la frase depende de la pieza. `final` (la parte que llega al último turno: seguir para ver más juegos), `parte` (deja el juego a medias:
  «no te pierdas la siguiente parte»), `clip` (ver la partida completa) y `gancho` (estar al pendiente). No todas piden «síguenos». La dirección de grabación lo lleva en `cierre=parte|final|clip|gancho`.
- **Todo gancho, clip y parte se identifica en pantalla con su `jN`** («Juego N · Parte M de K»; nunca «Partida N»): el gancho en sus tarjetas, y la parte y el clip con una tarjeta inicial de 2.5 s (`conIdentificador`). El `jN`
  viaja en la dirección de la escena (`numero=N&parte=M&de=K`, y `clip=K`); si una dirección vieja no lo trae, al grabar la página lo recupera de `data/paquetes.json` (lo mantiene `paquete.mjs`; `--indexar` lo rehace), y un paquete anterior se
  regenera con `--forzar` antes de grabar. Regla decidida 28-10-2026 (`docs/produccion-videos.md`).
- **Sonidos: grabaciones reales con licencia CC0 (28-10-2026).** Los efectos de la escena son grabaciones reales (lo sintetizado de `sonido.js` es solo respaldo) y todos CC0, porque el repo es público: la licencia se verifica en la página de
  cada sonido y se anota en `web/audio/LICENCIAS.txt` (autor, página, licencia); `herramientas/preparar-sonidos.mjs` se niega a bajar/usar lo que no diga CC0. Cómo cambiar una muestra y qué archivo es cada efecto: `web/audio/LEEME.md`
  (`web/sonidos.html` para escucharlas).
- Título y descripción de cada pieza, en todas las redes, empiezan igual: `Juego JN - Parte 1/2 - Seed S` (clip: `Clip 2 (Parte 1/2)`; gancho: `Próximamente Parte 2/2`). Regla decidida 25-10-2026 (`web/casino/editorial-paquete.js`).
- **Hashtags en todo texto para subir:** toda descripción que se genere para publicar (parte, clip, gancho, de cualquier juego) termina con hashtags en su última línea: `#IAvsIA`
  primero, los del juego (`textos-juego.js`) y los de los modelos que juegan; de 1 a 5, nunca omitidos (si falta lugar se quitan los del final, nunca `#IAvsIA`). El **título mide
  como máximo 90 caracteres** y la descripción 280 (`MAX_TITULO`, `MAX_DESCRIPCION`). Una prueba lo exige en todas las piezas de todos los juegos. Regla decidida 26-10-2026.
  Un modelo nuevo se agrega también a `MODELOS` en `web/casino/paquete-textos.js` para que tenga su hashtag.
- **LEEME de cada paquete** (`herramientas/paquete.mjs`, `leemeDe`): todo lo que se copia va en bloques de código, nunca suelto en una frase: direcciones de grabación, nombre al que se
  renombra cada `.mkv`, carpeta de destino y comandos `node ...` (recorte, regenerar imagen, servidor). Empieza con un «Resumen rápido» con todos los nombres y todos los comandos juntos. Los
  nombres de los videos que quedan van en código en línea. Una prueba lo exige. Regla decidida 26-10-2026.
- **Sitio (`web/*.html`, `sitio.css`) 100 % responsivo**: sin desborde horizontal de 280 px a 2560 px, `viewport-fit=cover` con zonas seguras, objetivos táctiles de 44 px con el dedo. Las
  tarjetas de juego de la portada van en un carrusel (`web/carrusel.js`) que se desliza solo cuando no caben en el ancho. Un juego nuevo aparece solo en la portada cuando tiene una partida
  en `data/publicas/`; si guarda un registro por fase (como Lobo) hay que revisar en `src/publicacion.js` qué se publica a medias y cómo se cuenta `hasta`. Regla decidida 26-10-2026.
- Tests funcionales con bots/mocks. Pruebas afectadas primero; suite completa al
  cerrar cambios de codigo. `npm.cmd test` funciona en PowerShell. No repetirla
  si no hay nuevos cambios, fallos o dudas que lo justifiquen.

- **Una sola partida por corrida, en cualquier juego:** el default es 1 partida (`--partidas=1`, siempre explícito). Nunca series (varias partidas, rotación de asientos) a menos que el usuario las pida.
  Regla decidida 27-10-2026.
- **Toda partida jugada con modelos termina con su voz y su paquete `jN`, sin que el usuario lo pida:** al acabar la corrida (oficial o de práctica, de cualquier juego) correr `node herramientas/narrar.mjs --archivo=...` y
  `node herramientas/paquete.mjs --archivo=... --partida=1` (el `jN` es el siguiente libre del juego; si el usuario nombra uno, `--juego=N`), y decir dónde quedó (`grabaciones/listos/<juego>/<fecha>_seed-<seed>/paquete-jN`). Sin gasto de
  API. No aplica a pruebas de bots ni a ensayos parciales. Regla decidida 28-10-2026.
- **Prompt completo en cada juego (los hechos y los futuros):** el prompt de sistema explica el juego ENTERO y sin ambigüedad: reglas exactas con cifras, orden de resolución del turno, qué ve y qué no ve el modelo, cómo leer cada línea de su estado,
  cada orden con su sintaxis y sus errores comunes, y el formato de respuesta explicado campo por campo (tipo, límites, significado) con un ejemplo de valores inventados y la advertencia de no copiarlos. Un prompt escaso hace que el modelo juegue a
  «descifrar el juego» y no el juego diseñado: eso sesga. La claridad va primero y el costo se analiza DESPUÉS de escribirlo; nunca se recorta claridad para caber en un tope (subir el tope de tokens del prompt pide orden del usuario). Cada afirmación se
  verifica contra el motor y el texto se prueba como variante sobre prompts reales antes de adoptarlo. Procedimiento y lista de verificación: `docs/guia-de-prompts.md`. Regla decidida 28-10-2026.
- **Todo audio con la voz clonada del dueño se genera por el flujo de `herramientas/voz-clonada/LEEME.md` (`voz.py`), sin atajos:** si da un audio, se transcribe literal (`transcribir`) y él devuelve el texto con frases numeradas («1. », «2. »...); si da solo texto, se numera igual.
  Cada frase se ajusta a la duración que tuvo en su grabación, con pausa corta entre frases (un número = un clip para cortar en DaVinci Resolve), y **siempre se narra en las dos voces** (`normal` y `amable`) para que él elija; si dio grabación, `narrar` entrega además **su voz original** limpia, cortada en las mismas frases y sin repeticiones (tres pistas en Resolve), con acabado a −16 LUFS e `informe.txt` en las tres (23-11-2026). Sin API pagada; la voz y lo generado viven en `grabaciones/voz-clonada/` y nunca se publican.
  Regla decidida 22-11-2026.
- Sin sondeos al otro asistente: esperar su entrega y aviso final; no revisar archivos durante su trabajo ni duplicar sus comprobaciones sin un hallazgo concreto.

## Contexto por tarea

No cargar CLAUDE.md ni el historial completo por rutina. Buscar con `rg -n` y
leer solo la seccion necesaria. Estado actual unico:
`privado/planes/estado-compartido.md`; confirmar con codigo y pruebas. El relevo
historico sigue en `privado/planes/relevo-asistentes.md`, solo bajo demanda.

Trabajo conjunto autorizado: aplicar `docs/colaboracion-asistentes.md` y la skill
`colaboracion-por-lotes`. Un coordinador actualiza el estado; encargos por archivos,
una entrega y una revision por lote. El usuario elige el primer lote antes de
iniciar producto. No duplicar reglas ni estado operativo en CLAUDE.md.

| Tarea | Entrada |
|---|---|
| Videos, archivos, audio, guion | `docs/produccion-videos.md` |
| Juego y balance | `src/juegos/lobo/`, spec en `privado/spec/` |
| WorldBox (arena, puente, protocolo) | `docs/worldbox.md`, `src/worldbox/`, `worldbox-puente/`; evidencia en `privado/worldbox/` |
| Pokémon Showdown (ARCHIVADO, NO publicar: sin permiso del titular, 4-12-2026) | solo local e ignorado por git; veredicto en `privado/planes/pokemon-viabilidad-legal-2026-12-04.md` |
| Escena y diseno | `web/casino/mesa-lobo.js`, `layout-lobo.js` y `mesa.css` |
| API y costos | `src/modelos.js`, `parametros.js`, `docs/metodologia.md` |
| Redes y perfiles | `web/redes.js`, `marca/perfiles.md` |
| Publicacion al avisar subida | `docs/politica-publicacion.md` |
| Decisiones antiguas | buscar tema en `docs/contexto-historico.md` y `docs/decisiones-detalle.md` |

Relevo breve en `privado/planes/relevo-asistentes.md`, sin copiar conversaciones.
Para reducir exploracion repetida usar la skill local `contexto-proyecto`.
