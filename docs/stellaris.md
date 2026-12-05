# Stellaris · Los Decretos

Tres modelos diseñan un imperio y deciden decretos en cuatro ventanas; la IA de
Stellaris ejecuta sus decisiones. Reglamento `decretos-1.1`: diseño antes de
2200; decretos en 2205, 2230, 2255 y 2280; final previsto el 2300.01.01.
El generador funciona sin modelos; el orquestador permite bots, respuestas de
chats guardadas y, solo por orden con presupuesto, modelos por API.

## Hojas de narración

Después de grabar, cruza los sucesos del mod con los decretos y discursos del
orquestador. `--inicio` es la hora local del primer segundo del video; la zona
por omisión es `America/Mexico_City` (`--zona` permite cambiarla).

```powershell
node src/stellaris/narracion/generar-hoja.mjs --log=ruta/game.log --eventos=ruta/eventos.jsonl --inicio=14:30:00 --salida=privado/stellaris-spike/hoja
```

Escribe `hoja.md` y `hoja.html`, con una fila por segundo que tenga sucesos y
filtros por prioridad e imperio. Lee los nombres oficiales del español instalado
en Stellaris; `--localizacion=carpeta` permite usar otra copia. No arranca el juego
ni usa modelos. Los JSONL antiguos sin `hora` se omiten con aviso. El marcador
anual muestra cifras observadas y un subtotal territorial aproximado, no el
resultado oficial. Conserva un log de una sola grabación: el reloj sin fecha real
no permite reconstruir reinicios, pausas de varios días ni sesiones mezcladas.

## Tarjetas del video

`herramientas/stellaris-tarjetas.mjs` arma los PNG (16:9 y 9:16) a partir del `eventos.jsonl` de la partida. Los nombres oficiales en
español son texto del juego y git no los versiona: en cada equipo se generan una vez desde la instalación propia (y de nuevo si el
juego se actualiza). Sin ese archivo, las pruebas de tarjetas que lo usan se omiten.

```powershell
node herramientas/stellaris-tarjetas.mjs --actualizar-oficiales
node herramientas/stellaris-tarjetas.mjs --eventos=ruta/eventos.jsonl --salida=carpeta --modelos=Claude,GPT,Gemini
```

## Generar el mod

Preparar un JSON privado con exactamente tres entradas `{ modelo, diseno }`,
en el orden de asientos ya asignado por el motor. Cada diseño tiene esta forma:

```json
{
  "nombre": "Unión Estelar",
  "etica": ["materialista_fanatica", "xenofila"],
  "autoridad": "oligarquica",
  "civicos": ["tecnocracia", "meritocracia"],
  "especie": {
    "clase": "mamifero",
    "rasgos": ["aprendices_rapidos", "tradicionales"]
  },
  "lema": "El conocimiento nos une."
}
```

Este es el diseño por omisión, que el motor debe aplicar solo tras dos intentos
inválidos (`resolverDiseno`). `especie.nombre` es opcional; si falta, usa `nombre`.
Todas las listas y sus fuentes de Stellaris 4.6.0 están en
`src/stellaris/catalogo-diseno.json`. El validador devuelve errores concretos y
no corrige combinaciones. El generador no sustituye automáticamente un diseño
inválido: aborta antes de escribir.

```powershell
node src/stellaris/generar-mod.mjs --archivo=privado/stellaris-spike/disenos.json --simular
node src/stellaris/generar-mod.mjs --archivo=privado/stellaris-spike/disenos.json
```

Los imperios predefinidos y la localización llevan los diseños de cada partida: git no los
versiona, así que en una copia nueva hay que generar el mod antes de abrir el juego.

`--simular` imprime los cinco archivos completos sin escribir. El destino fijo
es `stellaris-puente/mod/iapuente/`: imperios predefinidos, localización inglesa
UTF-8 con BOM, escenario `ia_arena` e inicializadores propios. No instala el mod
ni arranca el juego. Las ejecuciones con los mismos diseños producen los mismos
bytes. Los textos se referencian mediante claves fijas; nombres de modelo con
controles o sustituciones especiales del juego se rechazan. El lema se conserva
para la narración y no se inserta en el mod.

## Estado y límites

Verificado en vivo (23-11 a 4-12-2026): la arena se crea con el mapa fijo de 48 sistemas y 75 hiperlíneas (simetría de 120°; en un
autoguardado real: 10 saltos entre cada par de capitales, 15 sistemas más cercanos a cada una y 3 equidistantes), tres imperios con
asiento por bandera de origen, banderas y colores por asiento, nada ajeno (guardián), partida completa de 2200 a 2300 con bots,
autoguardado final y clasificación, los 20 decretos y el volcado con guerra/tregua. Crisis, primitivos, caídos, merodeadores y
nómadas salen en cero; en las partidas de prueba no aparecieron caravaneros, tormentas ni monstruos (el SAV conserva sus ajustes por
omisión, que son de DLC de pago que no hay).

**Versiones:** reglas `decretos-1.1`, prompt `decretos-1.3`.

**Regla de la arena (27-11-2026, decidida por el usuario): ningún imperio debe verse afectado o beneficiado por algo azaroso o que no
dependa de las decisiones de los modelos.** Aplicada así:

- **Recursos nivelados.** Los depósitos de los planetas continentales los sortea el juego y salían distintos entre sectores (la capital
  del asiento 2 traía otros depósitos y bloqueadores; los neutrales variaban hasta 18 sobre ~165). `events/ia_puente_eventos.txt`
  (`ia_puente.3`, al empezar) deja todas las capitales y todos los continentales neutrales con el mismo conjunto de 10 depósitos, sin
  bloqueadores. Verificado con `privado/stellaris-spike/auditar-recursos.mjs`: capitales idénticas y neutrales 150 / 150 / 150.
- **Sin vasallaje.** `common/game_rules/zz_ia_arena_rules.txt` apaga la subyugación (`can_subjugate_empires`), pero **eso no basta**:
  la IA del juego siguió haciendo súbditos por otras guerras. El guardián libera en el mismo momento (`ia_guardia.4`,
  `on_becoming_subject`; probado en vivo) y repasa cada mes (`ia_guardia.3`).
- **Sin federaciones.** El juego no trae regla para apagarlas. El guardián saca a cualquier asiento de su federación en el mismo momento
  (`ia_guardia.5`, `on_join_federation`) y repasa cada mes. En una partida real deshizo 124 federaciones y 36 vasallajes
  (`IA_GUARDIA accion=federacion_deshecha_al_instante` / `vasallaje_deshecho_al_instante` en `game.log`).
- **Lo que no se puede quitar:** la IA del juego, los combates y los eventos tienen azar propio.

**Sesgo de asiento (medido):** diez partidas reales con tres bots idénticos y el guardián al instante: victorias por asiento 2 / 6 / 2,
puntos medios 3863 / 4082 / 3870. La ventaja del asiento del operador que había antes desapareció; con diez partidas la diferencia que
queda no se distingue del azar.

**Edictos:** la capacidad base es 1 (`common/defines`) y el propio juego avisa que pasarla aumenta el tamaño del imperio. Cuánto aumenta
no se midió en la arena.

El ciclo V1–V5 y el final están implementados y probados con el mundo simulado y con el juego real. Órdenes, formato de estado y
límites del puente: [protocolo](stellaris-protocolo.md).

## Lo que falta

1. Partida de práctica con respuestas pegadas de chats reales.
2. Ensayo de grabación con OBS (16:9 y 9:16), con la cámara, la hoja de narración y la voz grabada después en el editor.
3. Reanudar una partida real cortada: hoy no se puede; se empieza de nuevo.
4. Medir cuánto sube el tamaño del imperio al pasar la capacidad de edictos.
5. Confirmar la causa del cierre del juego en el primer arranque del día.
6. Probar una federación forzada a mano (solo se ha visto deshacer las que arma la IA del juego).
7. Revisar la orientación del mapa en las tarjetas frente al mapa del juego (puede estar en espejo).
8. Partida con modelos por API, solo con orden y tope de gasto.
9. Publicación: registro de partidas externas en el sitio, textos para subir y descripción con comentario propio.
## Partida de prueba con bots (sin juego ni API)

```powershell
node src/stellaris/correr-stellaris.js --adaptador=simulado --participantes=bot:cientifico,bot:conquistador,bot:pacifista --semilla=73 --partidas=1 --salida=privado/stellaris-spike/prueba-bots
```

La carpeta de salida debe ser nueva: `eventos.jsonl` se abre en modo exclusivo.
`--partidas=1` es obligatorio; no hay series. La asignación a asientos y el orden
cíclico de aplicación se reproducen con la semilla. El simulador usa economía,
guerras y eliminaciones de juguete; **no imita Stellaris**. Todos sus eventos
llevan `origen: "simulado"`. El mod se genera solo en memoria en este modo.
El bot `roto` fuerza errores de JSON/diseño y decretos para probar penalizaciones.

El JSONL conserva configuración, versiones, SHA-256 y texto íntegro de los
prompts, respuestas crudas de ambos intentos, errores, diseños/omisión, mod,
volcados anuales y pedidos, eliminaciones, discursos, orden de aplicación,
órdenes solicitadas/enviadas, árbitro, resultado y cierre. Un error fatal deja
un evento `bloqueo`. No se genera voz ni paquete de video para estas pruebas.

## Respuestas guardadas de chats, sin API

```powershell
node src/stellaris/correr-stellaris.js --adaptador=simulado --participantes=modelo:chat-a,modelo:chat-b,modelo:chat-c --respuestas=privado/stellaris-spike/chats --semilla=73 --partidas=1 --salida=privado/stellaris-spike/prueba-chats
```

Se preparan los tres prompts antes de leer las respuestas de cada ventana. Se
guardan como `V1/asiento-1.prompt.json` (y asientos 2 y 3), dentro de la carpeta
de respuestas; lo mismo para V2–V5, solo para supervivientes. Pegar `sistema` como
instrucción del chat y `usuario` como mensaje. No mostrar a ningún participante
las respuestas de los otros de la ventana en curso. El texto de sistema es
idéntico para todos; cambia asiento, foto e historial del mensaje usuario.

Guardar la respuesta **literal**, sin quitar Markdown si el modelo lo incluyó,
en `V1/asiento-1.txt`, etc. La terminal espera Enter cuando falta un archivo.
Solo después de reunir y validar respuestas se aplican órdenes. V1 permite una
corrección por cualquier diseño inválido; V2–V5 solo por JSON ilegible. El prompt
con el error exacto se escribe como `asiento-1.correccion.prompt.json`; la segunda
respuesta va en `asiento-1.correccion.txt`. Dos fallos V1 dan diseño por omisión;
dos JSON ilegibles en otra ventana dejan al participante sin órdenes esa ventana.

Para preparar una ventana sin esperar interactivamente, usar
`--sin-espera=true`: exporta sus prompts y termina con un bloqueo si faltan
respuestas. En **simulado** puede repetirse con la misma semilla, respuestas y una
carpeta de salida nueva; reconstruye las ventanas anteriores determinísticamente.
Un prompt ya presente e incompatible provoca error, nunca se sobrescribe.
En **real** mantener el proceso y la terminal abiertos durante las esperas:
no hay restauración automática de una sesión interrumpida ni reejecución segura
de órdenes de una partida real empezada. No reutilizar una carpeta entre partidas
reales distintas, aunque sus parámetros coincidan: el azar interno es diferente.

## Modelos por API (requiere orden del usuario)

La CLI y el motor se niegan sin **ambos** `--modo=pago` y `--tope-usd=X` positivo.
También se requieren tarifas explícitas para cada ID en un archivo JSON privado:

```json
{
  "proveedor/id-a": { "entrada": 1, "salida": 5 },
  "proveedor/id-b": { "entrada": 1, "salida": 5 },
  "proveedor/id-c": { "entrada": 1, "salida": 5 }
}
```

**Esos IDs y precios son ejemplos inventados**, en USD por millón de tokens.
Reemplazarlos por los vigentes antes de autorizar gasto. Se usa el cliente del
repositorio mediante el trabajador de WorldBox, cargado solo al invocar una
llamada autorizada. Bots, estimación y chats guardados no cargan `.env`.
La salida máxima es 16 000 tokens por llamada (`PARAMETROS.maxTokens`, el tope del proyecto: incluye el razonamiento oculto y con menos las respuestas se cortan); el evento `uso` registra `finishReason`. No se reduce el prompt para caber en un presupuesto.
Cada llamada reserva antes de salir el coste conservador de bytes de entrada
más envoltura y toda la salida máxima. Las reservas son compartidas entre las
tres consultas y los reintentos y no se reutilizan tras fallos. Si falta saldo,
la corrida se bloquea antes de la llamada. Es una reserva conservadora, no una
promesa de coste final del proveedor; el uso reportado también se guarda.

Plantilla, ejecutar solo después de recibir orden y presupuesto:

```powershell
node src/stellaris/correr-stellaris.js --adaptador=simulado --participantes=modelo:proveedor/id-a,modelo:proveedor/id-b,modelo:proveedor/id-c --semilla=73 --partidas=1 --modo=pago --tope-usd=1 --tarifas=privado/stellaris-spike/tarifas.json --salida=privado/stellaris-spike/prueba-autorizada
```

## Juego real: operación y límites pendientes

No abre Stellaris ni instala el mod. Con el juego y mod preparados por el operador:

```powershell
node src/stellaris/correr-stellaris.js --adaptador=real --participantes=modelo:chat-a,modelo:chat-b,modelo:chat-c --respuestas=privado/stellaris-spike/chats-reales --semilla=73 --partidas=1 --documentos="C:/ruta/Documentos/Paradox Interactive/Stellaris" --sav-final="C:/ruta/partida/autosave_2300.01.01.sav" --salida=privado/stellaris-spike/partida-real
```

Tras V1 genera los archivos del mod mediante `generar-mod.mjs` y pide crear
`ia_arena`, elegir `ia_modelo_1`, iniciar y usar `observe` desde el día 1. Pulsar
Enter con el juego listo. La fecha de esa primera foto debe ser 2200.01.01.
Entre ventanas avanza por tramos según los días que faltan: velocidad 5 (más de
120), 3 (15-120) y 1 (el final, con un día de margen para cruzar el 1 de enero),
con pasos calculados a partir del ritmo medido. Cada avance es **cronometrado en un
solo proceso del inyector** (`-Accion avanzar`: ESPACIO, espera exacta, ESPACIO);
pausar por consola tardaba 1-2 s, que a velocidad 5 son cientos de días. La **foto de
la ventana es el volcado anual del mod escrito el 1 de enero exacto**; la pausa real
cae 0-2 días después (medido en una partida real: 1, 0, 2, 0 y 2 días), se registra
en `captura_ventana` y las órdenes de los tres asientos se aplican en esa misma
pausa: el retraso es idéntico para los tres. Si se pasa de la fecha sin ese volcado
anual, aborta y deja el bloqueo. Cada decreto confirma su efecto en el juego
(`IA_DEC … estado=aplicada|no_aplicada`); lo no aplicado se muestra al modelo en
`decretos_vigentes.no_aplicados` y no penaliza. Sin recarga de guardados.

Preparar la partida: `stellaris-puente/preparar-arena.ps1` (probado en vivo el 24-11-2026,
2560x1440, juego en español o inglés) reinicia el juego con el mod generado, elige
`ia_modelo_1` (primero de los tres del mod, al final de la lista), «Arena de IAs»
(2 imperios IA + el del operador = 3), «Play», «BEGIN», `observe` y después toma el
**país espectador** (`play 3`). Espera 75 s a que cargue el menú antes de hacer clic:
con 50 s, en el primer arranque del día (29-11 y 4-12) el juego acabó en «Créditos» y se
cerró con una violación de acceso (causa probable, no confirmada). Mientras prepara no se
debe tocar teclado ni ratón; si falla, repetir.

**País espectador y cámara.** `move_camera_to` no hace nada en modo observador. El
operador controla el país oculto `global_event` (índice 3 en la arena; sin IA,
planetas, fronteras ni diplomacia): la regla `has_full_sensor_range` del mod
(`common/game_rules/zz_ia_espectador_rules.txt`) le da visión total y
comunicaciones + información le muestran las banderas. Los tres asientos siguen en
manos de la IA del juego (comprobado con `is_ai`). El **director de cámara**
(`events/ia_camara_eventos.txt`) mueve la cámara sin consola: prioridad alta
(batalla, guerra, ocupación, conquista; 30 días entre altas) y baja (colonia o
sistema nuevo; solo sin movimientos en 60 días). Cada movimiento deja `IA_CAMARA`.

**Nada ajeno.** `events/ia_guardia_eventos.txt` corta cada mes las revueltas de los
asientos (`destroy_situation`, efecto en el tick siguiente) y, como respaldo,
devuelve los planetas de cualquier país nuevo al asiento de su especie (o con el que
está en guerra) antes de disolverlo. No usar `on_country_created` (un país recién
creado no tiene planetas; un planeta que reciba después se pierde).

El final exige un SAV de 2300.01.01 y tres puntuaciones completas para asientos
vivos; desempata con potencia militar y económica. Empate exacto comparte puesto.
Los eliminados van detrás, primero quien sobrevivió más; una misma foto de
eliminación comparte puesto. **Un asiento ausente del volcado queda eliminado**
(`motivo: ausente_del_volcado`): el juego borra al conquistado antes de un volcado
con cero planetas. El SAV final se copia intacto a la carpeta privada de salida.

## Estimar tokens y coste sin API

Se mide el texto íntegro de cada prompt registrado, incluido reintento si lo hay,
con el mismo supuesto de WorldBox: **3.5 bytes UTF-8/token + 60 tokens de chat**.
No es un tokenizador de proveedor; no se asume ahorro de caché. Se informa además
la longitud estimada de las respuestas observadas. Las tarifas se pasan igual que
en su estimador; no hay precios estáticos vigentes exportados por `src/modelos.js`.

```powershell
node src/stellaris/estimar-costo.js --archivo=privado/stellaris-spike/prueba-bots/eventos.jsonl --modelo=ejemplo-a,1,5 --modelo=ejemplo-b,1,5 --modelo=ejemplo-c,1,5 --salida-tokens=4096
```

Cada `--modelo` corresponde al asiento 1, 2 y 3, respectivamente, **después** de
la asignación con semilla. Los precios del comando también son ilustrativos.
El total cambia con los discursos, supervivientes y reintentos. El informe por
ventana y el coste de la corrida de aceptación constan en la entrega privada S2b;
no representan un precio cotizado de modelos vigentes ni una partida real.
