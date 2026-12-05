# Formato «llanura» sobre el WorldBox real — `llanura-1.0` (etapa 1: 2 regiones)

Versión de reglas: **`rules_version = llanura-1.0`**. Versión del texto que reciben los modelos: **`prompt_version = llanura-1.1`**. Es un segundo reglamento, hermano de `era-1.4`
([`worldbox-era.md`](worldbox-era.md)), que sigue funcionando **sin ningún cambio**. Dos modelos eligen **raza, mineral y bioma** a ciegas y a la vez; el juego corre 500 años sobre un
**mapa llano de un solo tipo de terreno por región**, separado por un muro delgado; al caer el muro el motor declara la guerra. Gana la última civilización viva o, tras 150 años de guerra, la de
más puntos. Cada llamada a un modelo es una decisión puntual: **6 llamadas por modelo** en toda la partida (frente a 8 en `era`).

Diseño y plan (inéditos, en `privado/planes/`): `formato-llanura-diseno-2026-11-14.md` y `formato-llanura-plan-etapa1-2026-11-14.md`. Protocolo del puente: [`worldbox-protocolo.md`](worldbox-protocolo.md), sección «Formato llanura».
Cambiar una cifra de este documento o de `src/worldbox/llanura/reglas-llanura.js` es cambiar el reglamento: se sube `rules_version` (y `prompt_version` si cambia el texto), y los resultados de versiones distintas no se
comparan como equivalentes. Las pruebas (`src/pruebas/worldbox/llanura-*.test.js` y la autoprueba C#) fijan cada cifra.

## 1. Qué es y qué no es (frente a `era`)

| | `era` (congelado) | `llanura` (nuevo) |
|---|---|---|
| Qué decide el modelo | raza, mineral, bioma, 11 casillas de rasgos y rasgos extra | **solo** raza, mineral y bioma, más 5 intervenciones (**no hay rasgos**) |
| Terreno | continente simétrico (espejo de la mitad izquierda) | **llano**: todo el suelo en un solo tipo; cada región con **una sola** superficie, la del bioma elegido |
| Prompt (texto de sistema, 3,5 caracteres por token, sin tokenizador real) | catálogo largo de rasgos: 42 828 caracteres ≈ 12 237 tokens | 20 064 caracteres ≈ 5 733 tokens (tope de la prueba: 6 000) |
| Llamadas por modelo | 8 | 6 |
| Una eliminación | termina la partida (hay 2) | termina la partida solo si queda **una** viva; diseñado para N |
| Regiones | 2 (arriba/abajo por omisión; `--orientacion=vertical` da izquierda/derecha) | 2 hoy (etapa 1); 4 y 3 llegan en las etapas siguientes |

Lo que **no** se hizo: tocar `era` (`RULES_VERSION_ERA = era-1.4`, `PROMPT_VERSION_ERA = era-1.5`, catálogo `era-1.3.catalogo-1`; sus pruebas pasan sin editarse), usar rasgos o razas especiales, ni usar API de pago.

## 2. Mapa y regiones

- Tamaño 192×192 por omisión (múltiplo de 16; `--tamano=tiny|small|standard|large|huge`), plantilla `boring_plains`.
- **Un solo tipo principal de suelo** en todo el mapa (`soil_low`): al reiniciar se aplana hasta el agua y la montaña de la plantilla, y se pinta cada región con la superficie baja (`tile_low`) del bioma elegido
  (nunca `tile_high`). «ninguno» como bioma = pasto (`biome_grass`).
- Las dos regiones son dos mitades de **áreas idénticas** (`RegionesLlanura.Region`); la flora de la plantilla se rehace en las mismas posiciones espejadas con las especies de cada bioma, y los dos sitios de capital y los
  depósitos de mineral (8 por civilización) se eligen a distancias equivalentes (reflexión solo para decidir posiciones: el terreno ya es uniforme).
- Compatibilidad raza–bioma y presupuesto de la elección (`mineral + bioma ≤ 4`): las de la etapa 1 de `era` (catálogo `era-1.3.catalogo-1`); se reutilizan sus funciones puras.

## 3. Muro delgado con vigilante

**Orientación: horizontal por omisión (decisión del usuario, 15-11-2026).** Las dos regiones son la de arriba (región 0, menor `y`, facción 1) y la de abajo (región 1, facción 2); con `--orientacion=vertical` son izquierda y derecha.
Se eligió porque con el corte vertical ganaba la facción 2 en 12 de 12 partidas con bots idénticos y con el horizontal no se distingue de un reparto parejo (§8). El código intercambia los ejes (`OrientacionLlanura`), así que las zonas, el muro y el vigilante
funcionan igual; en este documento «columnas 95 y 96» valen como «filas 95 y 96» cuando el corte es horizontal.

Muro de montaña de **2 casillas** de borde a borde en el centro (columnas 95 y 96 en 192×192). Las zonas territoriales de 8×8 que lo tocan quedan sin dueño: franja neutral de 16 casillas con el muro en medio. El **vigilante**
(modo `devolver` por omisión) revisa cada 0,25 s reales toda unidad: una que está en la franja neutral de **su propio lado** es correcta; sobre el muro o en la otra región se devuelve junto a la ciudad más cercana de su civilización
(barcos o unidades sin ciudad a donde volver: se eliminan). El guardián de territorio libera toda zona de una ciudad que toque el muro o caiga en otra región. Lo decide una sola función `Region(x, y)` (en C#, `src/ControlLlanura.cs`),
no «izquierda o derecha», para que las etapas con 4 y 3 regiones no reescriban nada. Con otro número de regiones hoy lanza `ArgumentException`.

## 4. Calendario y llamadas

| Año | Hito |
|---|---|
| 1 | **Elección inicial** (llamada 1): raza, mineral y bioma, a ciegas y simultánea; se funda el mundo |
| 50, 150, 250 | tres intervenciones del desarrollo (`--intervenciones=`; deben estar entre el año 2 y el anterior al muro) |
| 500 | caen los muros y el motor declara la guerra entre todas las parejas (si una guerra termina en paz, la vuelve a declarar) |
| 501, 503 | dos intervenciones de guerra (`--intervenciones-guerra=1,3`, años después de la caída) |
| 650 | límite: si siguen vivas varias, se decide por puntos |

Velocidad **x40** en el desarrollo y **x5** en la guerra (`--velocidad-desarrollo`, `--velocidad-guerra`); **con `--grabacion` la partida arranca en x1** y no cambia la velocidad sola (quien graba maneja el tiempo en el juego; regla del 19-11-2026: una partida grabada nunca empieza en x40) y el limite de tiempo real sube a 10 h; 4 habitantes iniciales; límite de seguridad del año 650. Intervenciones: 4 puntos de acción, hasta 3 acciones por llamada;
acciones `crear_unidades` (2 puntos), `donar_recursos` (1), `bendecir` (1) y `esperar` en el desarrollo, y además `maldecir` (2) e `incendiar` (2) contra un rival vivo en la guerra. Topes de la partida: 10 unidades, 10 poderes y 100 recursos
donados. **No existe `rasgo_extra`** (pedirlo es una orden inválida).

## 5. Marcadores, puntos y clasificación

- **Fin de la partida:** queda una civilización viva (gana aunque tenga menos puntos), llega el año 650 con varias vivas, o mueren todas a la vez (sin ganador). Una eliminación **no** termina la partida mientras sigan vivas 2 o más.
  Cortes de seguridad (dinero, tokens, tiempo, fallo del puente): partida incompleta, como en `era`.
- **Puntos** (solo ordenan a las que llegan vivas): la fórmula de `era` con cuotas entre las vivas, 0,40 población, 0,20 territorio, 0,10 ciudades, 0,15 edificios, 0,15 ejército; menos 1 por infracción. Desempates: población, territorio;
  si siguen iguales, comparten puesto.
- **Clasificación final** (`clasificarLlanura`): 1.º el único superviviente o, con varias vivas, ellas por puntos; las eliminadas ocupan los puestos siguientes en **orden inverso de eliminación** (la última en caer es la mejor de ellas); mismo
  año: primero la que tenía más puntos justo antes, y si empatan comparten puesto. Un empate comparte el número de puesto y el siguiente se salta. Si mueren todas a la vez, la última caída comparte el puesto 1 y no hay ganadora.
- **Evento `civilizacion_eliminada`** (`id`, `anio`, `puesto`, `causa`: `guerra` o `antes_de_la_guerra`, `puntos_previos`): una sola vez por civilización. Los **marcadores visuales** de la capa de OBS (filas por civilización, tarjeta de
  eliminación) son la etapa 4: hoy el reporte ya trae los datos (`marcadores`: caída del muro, eliminaciones, fin).

## 6. Cómo correr

```
# Una partida con bots, simulada (sin juego ni API):
node src/worldbox/llanura/correr-llanura.js --adaptador=simulado --partidas=1 --semilla=3

# Contra el juego real (lo abre e instala el puente el lanzador; el token no se imprime):
.\worldbox-puente\grabar-llanura.ps1 -Modo corto            # muro 60, límite 90, con bots
.\worldbox-puente\grabar-llanura.ps1 -Modo completo         # 650 años con bots (~45 min)
.\worldbox-puente\grabar-llanura.ps1 -Modo mundo -Tamano small -RazaA human -BiomaA biome_grass -RazaB civ_dog -BiomaB biome_savanna

# Práctica con respuestas pegadas a mano de dos chats (sin API):
node herramientas/worldbox-llanura-prompts.mjs --salida=respuestas-llanura/prompts
node src/worldbox/llanura/correr-llanura.js --respuestas=mi-carpeta --modelo-a=NOMBRE --modelo-b=NOMBRE
```

**Grabar con OBS (`--grabacion`, 18-11-2026).** Es presentación mínima para el plan de video por tramos (`privado/planes/worldbox-video-por-tramos-plan-2026-11-18.md`): se graba la partida de corrida y el video se arma en un editor. Con
`--grabacion` (o `grabar-llanura.ps1 -Grabacion -Cuenta N`): las elecciones se hacen **antes** de crear el mundo; se crea el mundo; se oculta la interfaz del juego y la cámara queda en un **plano fijo del tablero completo** (modo `mapa` del puente, sin seguir a nadie; zoom 105 llena el alto de una ventana 16:9 con el mapa de 192, y crece con el tamaño del mapa; `--zoom-lejos=N` lo cambia; `--sin-camara` e `--interfaz-visible` para no tocarlas);
tras el aviso del juego (`--aviso-ms`, 6000) imprime **«Listo para grabar: pulsa grabar en OBS»** y cuenta atrás (`--cuenta`, 15); `--fin-ms` (8000) mantiene la vista final antes de soltar cámara e interfaz. Esas esperas no cuentan contra el tiempo máximo. Los
reinos llevan el nombre del modelo (`--nombre-reino-a/b` para cambiarlo). `linea-de-tiempo.json` cuenta los segundos reales **desde «Listo para grabar»**: si pulsas grabar en ese instante, el tiempo del video coincide. Sin `--grabacion` no se toca cámara ni interfaz.

Modelos reales solo con `--modo=pago` explícito, `--presupuesto` y `--tarifa-entrada/--tarifa-salida`, y **solo con orden del usuario**; sin `--modo=pago` la CLI jamás crea la pasarela. Una sola partida por corrida.
Bots: `bot-llanura-militar`, `bot-llanura-economico`, `bot-llanura-aleatorio`, `bot-llanura-roto` (siempre responde texto inválido, prueba la corrección y la jugada por defecto). En la etapa 1 las respuestas guardadas solo cubren la
elección inicial (`etapa1.txt`) y las intervenciones opcionales (`desarrollo-N.txt`, `guerra-N.txt`); sin archivo, ese modelo espera. No hay modo asistido. Cada partida deja `eventos.jsonl` (fuente de verdad),
`reporte.json`, `resumen-publico.json`, CSV y `linea-de-tiempo.json`; el reporte se reconstruye solo desde el log.

## 7. Versiones y su historial

| Fecha | `rules_version` | `prompt_version` | Cambio |
|---|---|---|---|
| 15-11-2026 | `llanura-1.0` | `llanura-1.0` | Primera versión (etapa 1, 2 regiones). Aún no se ha jugado con modelos reales: todo lo medido es con bots. |
| 22-11-2026 | `llanura-1.0` | `llanura-1.1` | Solo cambia el texto del bioma: en vez de «NO se pudo demostrar que dé ventaja en población», dice lo medido con bots (§8). Los biomas de costo 0 salen parecidos, el celestial da una desventaja clara y el infernal no da ventaja. Las reglas no cambian. |

## 8. Límites honestos

- Cada condición medida (muro, espejo, partida completa) es **una corrida o muy pocas**, con la semilla del mapa **no controlada** por el juego. Un resultado de una corrida es una observación, no una estimación.
- Las partidas de bots no dicen nada sobre cómo jugarán los modelos; sirven para detectar errores del motor y ventajas de región.
- El prompt afirma que la flora y los recursos del bioma crecen solos: verificado en vivo (el HUD del juego pasó de 3 665 elementos de flora colocados a 4 352 de «Vegetación» en 40 años), no medido por especie ni por bioma.
- Algunos biomas se extienden solos (`spread_biome`: corrupto, infernal, encantado) y podrían teñir la región vecina: **no medido** todavía (riesgo del diseño §10).
- No se probó el efecto de elegir una raza o un bioma sobre el resultado.
- **Ventaja de `f2` sin explicar (15-11-2026).** Con bots idénticos `f2` ganó 12 de 12 partidas y crece más rápido desde los primeros años; sin intervenciones ganó `f1` 4 de 4; el formato `era` congelado también favoreció a `f2` (3 de 3).
  No depende de quién declara la guerra ni de la geometría (áreas, sitios y depósitos simétricos). Hasta aislar la causa, **comparar modelos solo balanceando lados** (cada pareja dos veces con los asientos cambiados). Detalle y
  pruebas sugeridas: `privado/worldbox/llanura-etapa1/resultado.md`.
  **Con el corte horizontal (arriba/abajo, hoy el valor por omisión) el sesgo desaparece:** 9 de 12 las gana f1 (frente a 0 de 12 con el vertical), sin distinguirse de un reparto parejo con tan pocas partidas. Así que depende de la dirección izquierda/derecha del mapa, no de ser la segunda facción. Sigue sin medirse con modelos reales; el vertical queda disponible con `--orientacion=vertical`.
- **Cómo buscar la causa sin partidas largas (19-11-2026).** `node herramientas/worldbox-sesgo.mjs [--desde=AAAAMMDD]` lee las partidas YA guardadas (sin correr nada ni gastar) y, por condición (corte, quién juega cada asiento y con qué raza), da victorias por asiento con su prueba binomial, quién va delante en población en el año 30 y la ventaja media `ln(pob. f1 / pob. f2)` en los años 30 y 50, y el máximo de reinos por asiento antes de la guerra. La población antes de la guerra es una medida continua: con 8 a 10 partidas de 45 años dice más que 30 partidas de «quién ganó». Con lo guardado hasta hoy: con humanos (cuatro parejas de bots, 22 partidas cortas) `f2` ganó 19; con enanos, 3 a 3 y 5 a 0 a favor del enano; la raza pesa más que el asiento y las condiciones están mezcladas (bots, razas, semillas), por eso no concluye.
  **Prueba controlada (20-11-2026, 32 partidas, 8 por condición, semillas 201-208):** el mismo bot (`bot-llanura-militar`) en los dos asientos, una sola raza, muro en el año 50, límite 55, una intervención (año 49), guerra declarada por `f1`. Cada partida tarda unos 1,9 min.

  | Condición | Gana f1 / f2 | Ventaja de población de f1 en el año 30 (ln) |
  |---|---|---|
  | Horizontal, humanos | 5 / 3 | +0,05 |
  | Vertical, humanos | 6 / 2 | +0,10 |
  | Horizontal, enanos | **1 / 7** | −0,02 |
  | Vertical, enanos | **1 / 7** | −0,22 |

  Lectura: con humanos no hay sesgo en ninguna orientación. Con enanos `f2` gana 14 de 16 (p ≈ 0,01 junta) **en las dos orientaciones**, así que no es la dirección del corte ni el lugar del mapa: sigue al asiento, y solo con esa raza. No viene del crecimiento previo (en el año 30 la población va casi pareja, `f2` apenas por delante en vertical) ni de que los bots sean distintos (es el mismo). Se decide en la fase de guerra: la ventaja de enanos aparece en los 5 años de guerra, cuando juega primero `f1` y después `f2`. Esto era con 5 años de guerra: no dice nada de la partida de 650 años ni de modelos reales. Tener en cuenta al comparar modelos: balancear asientos.

  **Segunda y tercera tanda (20-11-2026, 40 partidas más, mismas semillas 201-208, todo enanos en horizontal salvo la última fila).** Se añadieron cuatro bots de diagnóstico (`bot-llanura-guerra-maldecir|incendiar|unidades|pasivo`: juegan como el militar, pero en la guerra gastan sus 4 puntos solo en esa acción, o en ninguna) y `worldbox-sesgo.mjs --detalle` (estado final por componente y acciones de guerra por asiento).

  | Condición (8 partidas) | Gana f1 / f2 | Población final ln(f1/f2) |
  |---|---|---|
  | Militar en los dos (maldecir + incendiar), declara f1 | 1 / 7 | −0,54 |
  | Igual, pero declara f2 | 3 / 5 | +0,01 |
  | Una sola intervención de guerra, casi al final | 4 / 4 | +0,13 |
  | Solo maldecir (los dos) | 4 / 4 | −0,57 |
  | Solo crear unidades (los dos) | 5 / 3 | +0,18 |
  | **Solo incendiar (los dos)** | **2 / 6** | **−1,40** |
  | Incendia solo f1, f2 pasivo | 4 / 4 | +0,08 |
  | Incendia solo f2, f1 pasivo | 3 / 5 | −0,34 |
  | Solo incendiar (los dos), **humanos** | **7 / 1** | −0,59 |

  Lo que queda establecido: (1) las acciones de guerra se ejecutan igual en los dos asientos (cero rechazos, mismos conteos); (2) sin intervenciones de guerra efectivas la ventaja desaparece (p ≈ 0,03 frente al lote base); (3) el sesgo extremo solo aparece cuando **los dos incendian**: con enanos `f1` gana 4 de 24 en las tres condiciones con fuego de los dos (militar horizontal y vertical, y solo incendiar; p ≈ 0,002) y con humanos gana 7 de 8, es decir, **el lado favorecido cambia con la raza**; (4) si incendia uno solo, el fuego no decide (4/4 y 3/5), y maldecir o crear unidades tampoco. Lectura: no hay una ventaja fija de asiento en el motor, sino que el fuego mutuo sobre pasto llano (todo el mapa es un solo bioma inflamable) vuelve la guerra muy desigual y azarosa, y esa desigualdad cae de un lado u otro según la raza. Cómo elige el puente a quién quemar: las primeras unidades vivas del rival en `units_only_alive` (orden de creación), no por posición. **No está aislado el mecanismo** (orden de ejecución, propagación del fuego, resistencia de la raza): con 8 partidas por condición solo se ven efectos grandes. Decisión que le toca al usuario (cambia reglas, subiría `rules_version`/`prompt_version`): dejar `incendiar` como está, restringirlo o quitarlo de `llanura`.

  **Cuarta tanda, con medición del mecanismo (20-11-2026, 17 partidas).** El puente ahora entrega un bloque `diagnostico` de solo lectura en `GET /v1/era/estado` (`MundoWorldBoxDiagnostico.cs`): muertes por causa de cada civilización (`KingdomData.deaths_*`), casillas ardiendo/quemadas en cada mitad y en la franja de la frontera, y en llanura el pico y el acumulado de casillas ardiendo contados cada 0,5 s reales; `incendiar`/`maldecir` dicen en su efecto dónde cayeron las gotas (`blancos`, `blancos_dist_frontera`). El orquestador lo guarda en los eventos `anio` y `fin` (nunca en la observación del modelo) y `--muestreo-anios=N` registra el estado cada N años (por omisión 10). `worldbox-sesgo.mjs --detalle` lo resume y dice quién actúa primero en la 1.ª intervención de guerra. Resultados, los dos incendian, semillas 201-208:

  | | Gana f1 / f2 (antes) | Gana f1 / f2 (ahora) | Muertes por fuego en la guerra f1 / f2 | Casillas quemadas f1 / f2 | Distancia de las gotas a la frontera (de f1 / de f2) |
  |---|---|---|---|---|---|
  | Enanos | 2 / 6 | 4 / 4 | 14,5 / 17,8 | 21 / 31 | 43 / 41 |
  | Humanos | 7 / 1 | **1 / 7** | 16,5 / 16,8 | 34 / 28 | 43 / 42 |

  Lectura: (1) **el fuego daña igual a los dos lados** (muertes, área quemada y lugar de caída parejos) y no cruza la frontera (0 casillas ardiendo en la franja en la partida medida cada 0,5 s), así que no explica el sesgo por un daño desigual; (2) con la misma configuración y las mismas semillas los humanos pasaron de 7/1 a 1/7: el juego no es determinista con la semilla y **8 partidas por condición son muy poco** (con una docena de condiciones probadas es esperable que alguna salga 7/1 por azar), así que «el lado favorecido cambia con la raza» era ruido; sumado, humanos con fuego mutuo 8/8; enanos con fuego mutuo f1 gana 8 de 32 (p ≈ 0,007), lo único que sigue en pie; (3) en las partidas cortas solo 3 de 16 terminan por eliminación: casi todas se deciden por puntaje en el año 55 con márgenes chicos, un indicador ruidoso; (4) **la única asimetría fija encontrada**: en TODAS las partidas (largas y cortas, con modelos y con bots) `f2` actúa primero en la 1.ª intervención de guerra y `f1` en la 2.ª, porque el orden rota con el número de llamada (`orquestador-llanura.js`, `orden`) y el calendario tiene un número fijo de llamadas; además `f1` declara la guerra por omisión. No se ha probado si importa (prueba pendiente: fijar el orden).

  **Quinta tanda: el orden de ejecución fijo (20-11-2026, 32 partidas, semillas 301-316, los dos incendian, enanos).** `--primero=f1|f2` (opción de diagnóstico del orquestador, queda en `config.primero` del inicio; por omisión la rotación de siempre) hace que ese asiento ejecute primero en TODAS las intervenciones. Resultado: **abre f1 → gana f1 7 / f2 9; abre f2 → gana f1 6 / f2 10**: el orden no cambia nada. Partida por partida (las 32): la mitad de `f1` ardió más en 19 de 32 (p ≈ 0,38; el total sí es mayor en f1, unas 8 700 contra 6 100 casillas-muestra, pero lo inflan pocas partidas con incendios enormes); el lado al que le ardió menos ganó 20 de 32 (p ≈ 0,22, débil); **quien iba delante en población en el año 50 (al caer el muro) ganó 24 de 32** (p ≈ 0,007), el mejor predictor encontrado. La franja de la frontera SÍ arde (corrige la lectura de la cuarta tanda, que salía de una sola partida). Aviso: en esta tanda el acumulado y el pico de fuego del puente no se reiniciaban entre escenarios (el reloj del mundo vuelve a 0, así que la comprobación por `t0Escenario` nunca detectaba uno nuevo); los números por partida de arriba se sacaron restando cada partida de la anterior. Ya corregido (se reinicia con `contadorEscenarios`) y verificado con dos partidas seguidas.

  **Lectura de conjunto (20-11-2026).** No hay una ventaja fija de asiento en el motor que se haya podido encontrar: ni la orientación, ni el orden de ejecución, ni quién declara, ni el fuego (daña parejo y la diferencia de área quemada no es significativa). Lo que sí se ve: (a) mucho ruido, el juego no repite la partida con la misma semilla y 8 partidas por condición engañan; (b) la partida se decide sobre todo en el desarrollo (quien llega con más población al muro gana 3 de cada 4) y la guerra amplifica esa diferencia; (c) en total, enanos con fuego mutuo, f1 gana 21 de 64 (p ≈ 0,009), un resto que no se explica y que, tras haber probado muchas condiciones, puede ser azar. Para comparar modelos: jugar cada pareja con los asientos cambiados y juzgar con varias partidas, no con una.

  **El desarrollo frente a la guerra (20-11-2026, sin partidas nuevas).** `worldbox-sesgo.mjs --espejo` (admite `--carpeta=a,b,c`) junta todas las partidas «espejo» guardadas (misma raza y mismo desarrollo en los dos asientos; los bots de diagnóstico juegan el desarrollo como el militar): **155 partidas**. El desarrollo es parejo: en el año 30 va delante f1 en 75 y f2 en 75; al caer el muro, 82 contra 72 (p ≈ 0,47), ln(f1/f2) medio +0,01. Quien llega delante al muro gana 110 de 153 (72 %). **La asimetría está en la guerra**: cuando f1 llega delante conserva la ventaja en 51 de 82 (62 %); cuando llega delante f2, en 59 de 71 (83 %) (χ² ≈ 8,2, p ≈ 0,004); es decir, f2 remonta 31 veces y f1 solo 12. Va en el mismo sentido con enanos (60 % contra 84 %) y con humanos (67 % contra 80 %). Por omisión **f1 declara la guerra** (y f2 defiende en casa); con las 8 partidas en que declaró f2 no se puede decir nada. Siguiente prueba: solo cambia quién declara (`--guerra-desde`), 24 semillas por lado.
  **Quién declara (21-11-2026, 48 partidas, `data/pruebas/worldbox-declara`).** `bot-llanura-militar` en los dos lados, enanos, horizontal, semillas 501-524, cada una con `--guerra-desde=f1` y con `--guerra-desde=f2`, `--muestreo-anios=1`; las 48 sin fallos. **Gana f1 12 y f2 12 en las dos mitades.** Al muro va delante cada asiento 12 veces por mitad, y quien llega delante gana 18 de 24 en las dos mitades (f1 delante: 9 de 12; f2 delante: 9 de 12, declare quien declare). **No hay ventaja de defender ni asimetría de asiento en la guerra**: la del 62 % contra 83 % no se reproduce en una prueba limpia y equilibrada. Lo más probable es que viniera de juntar condiciones distintas (otros bots, fuego mutuo, otras razas) o del azar tras muchas comparaciones; juntando todo, f1 conserva 69 de 106 (65 %) y f2 78 de 96 (81 %), pero el lote limpio, que es el único diseñado para esta pregunta, da 75 % y 75 %. Las demás medidas también salen parejas: muertes por armas 28,7 contra 23,3 (declara f1) y 25,6 contra 24,7 (declara f2). En la 1.ª intervención de guerra abre siempre f2, declare quien declare, y tampoco pesa. Cuando declara f1 se quema más la mitad de f2 (27 casillas contra 15) sin que f2 pierda más. **Conclusión del lote de diagnóstico:** con el mismo bot y la misma raza, el formato llanura sale parejo (24 a 24). Lo que decide es la población al caer el muro (75 %), y esa ventaja sale del azar del desarrollo, no del asiento.
  **Partidas con modelos reales (21-11-2026).** De llanura no hay ninguna. En las de era, las elecciones de inicio (bioma, mineral, rasgos) movieron el desarrollo mucho más que el asiento, pero siempre jugó el mismo modelo en el mismo asiento. Detalle privado en `privado/worldbox/sesgo-revision-partidas-reales-2026-11-21.md`.
  **Biomas: pastizal contra celestial (21-11-2026, 24 partidas, `data/pruebas/worldbox-biomas`).** `bot-llanura-militar` en los dos lados, orcos y oro en los dos lados (`--bioma-a/-b`, `--mineral-a/-b`). Solo cambia el bioma, y cada semilla (601-612) se juega con el celestial en f1 y con el celestial en f2. Muro en el año 100, límite 105, horizontal. **Gana el pastizal 19 de 24 (p ≈ 0,007): 9 de 12 cuando está en f1 y 10 de 12 cuando está en f2.** Al caer el muro va delante el pastizal en 21 de 24 (p ≈ 0,0003), con unas 2,1 veces la población del celestial (ln medio +0,76). Al final la diferencia crece (ln +1,43), y quien llega delante al muro gana 20 de 24. Una corrida más se cortó al cerrarse el juego (`puente_conexion`) y no cuenta. **El bioma sí da ventaja en población, al menos el celestial frente al pastizal con orcos.** El prompt de `llanura-1.0` dice que el bioma «NO se pudo demostrar que dé ventaja en población», y eso ya no es cierto. Corregirlo cambia el prompt (sube `prompt_version`) y pide decisión del usuario: medir los demás biomas, igualarlos o avisar a los modelos. Lo mismo explica que, en las partidas de era, la elección del pastizal frente al celestial pesara tanto.

  **Criba de los otros 13 biomas de los orcos contra el pastizal (21-11-2026, 104 partidas, `data/pruebas/worldbox-biomas-todos`).** Misma prueba: semillas 701-704, cada bioma una vez en f1 y otra en f2, y resumen con `node herramientas/worldbox-sesgo.mjs --carpeta=... --biomas`. Con 8 partidas por bioma, **ninguno se separa del pastizal por sí solo**. El ln a favor del bioma va de −0,07 (abedul) a +0,36 (sabana), y la mejor marca es 7 de 8, sin llegar a significativa. Juntos, en cambio, **los 13 le ganan al pastizal 66 de 104 (p ≈ 0,008)**, llegan delante al muro en 64 de 104 (p ≈ 0,02) y tienen en promedio unas 1,18 veces su población (ln medio +0,16). Lectura: los biomas gratis salen parejos entre sí, con el pastizal algo por debajo, y **el celestial, que además cuesta 1 punto, es el único claramente peor** (unas 2 veces menos población). Solo se midió con orcos, oro y el bot militar; el infernal (no lo pueden elegir los orcos) y las demás razas no se midieron.

  **Infernal contra pastizal (22-11-2026, 24 partidas, `data/pruebas/worldbox-biomas-infernal`).** Con las dos razas que lo aceptan, gólem de cristal y foca, oro en los dos lados, semillas 801-806 y asientos intercambiados. **El infernal no da ventaja: gana 8 de 24 (p ≈ 0,15)** (5 de 12 con gólem, 3 de 12 con foca), va delante al muro en 9 de 24 y llega con unas 0,9 veces la población del pastizal (ln −0,10). Una partida de foca terminó en segundos sin ninguna intervención. Seguramente fue una eliminación temprana, pero no se revisó; con ella o sin ella la conclusión es la misma. **Decisión del usuario (22-11):** el celestial y el infernal se quedan en el menú, y el prompt pasa a `llanura-1.1` con lo medido (los modelos bien informados no los van a elegir). Falta probar el texto nuevo como variante sobre prompts reales (`docs/guia-de-prompts.md`), lo que pide llamadas pagadas y orden del usuario. El mismo texto viejo sigue en el prompt de `era-1.4`, que no se tocó.
- Medido con el vigilante en `devolver`: 48 cruces en 300 años, los 48 devueltos y nunca más de 1 unidad fuera a la vez; una corrida de otra condición terminó con `puente_respuesta_invalida` y no se reprodujo.

## 9. Qué falta (etapas siguientes)

- Etapa 2: **4 regiones** (cuadrantes con muro en cruz; probar el punto de encuentro central) y tamaño del mapa para N = 4.
- Etapa 3: **3 regiones** (la «Y», con franjas neutrales en diagonal y fronteras de distinto largo).
- Etapa 4: marcadores visuales y grabación (capa de OBS), cámara y presentación (`correrLlanura` aún no acepta `presentacion`).
- Un `auditar-llanura` independiente (como `auditar-era.js`) que repita las validaciones desde el log.
- Integrar `--formato=llanura` en `src/worldbox/correr.js` si se quiere un solo punto de entrada.

## Bots de ensayo y duelo parejo

Los bots `bot-llanura-militar` y `bot-llanura-economico` juegan con la **misma raza** (enano, `RAZA_DE_LOS_BOTS`) y en la guerra los dos maldicen (el militar además incendia; el económico crea unidades). Medido con el juego real en partidas cortas (muro 60, límite 90; unas 6 a 15 por configuración, muestra pequeña): orcos contra humanos ganaban los orcos 7 de 8; enanos contra humanos, 5 de 5; humanos contra humanos ganó el segundo participante 12 de 15 (declarar la guerra pesa poco); **enanos contra enanos salió 3 a 3**. El humano es de las razas más débiles. Se puede cambiar la raza de los bots con `--raza-a=ID --raza-b=ID` (`grabar-llanura.ps1 ... -Extra '--raza-a=orc','--raza-b=orc'`) y quién declara la guerra con `--guerra-desde=f1|f2`. El bioma y el mineral de los bots se fijan con `--bioma-a/-b=ID` y `--mineral-a/-b=ID`; una combinación fuera del reglamento (presupuesto o compatibilidad con la raza) se rechaza sin jugar, y `worldbox-sesgo.mjs` la muestra en la condición. Sigue sin explicación una ventaja del segundo participante con razas iguales; la medición es de partidas cortas, no de la de 650 años.
