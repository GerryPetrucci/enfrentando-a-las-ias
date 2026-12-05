# Puente de Stellaris · protocolo stellaris-1

Puente mínimo para Stellaris 4.6.*, Node 20+ y módulos ES, sin dependencias.
Los canales originales se comprobaron en F0 con Stellaris 4.6.0. Los archivos de
este puente se prueban con muestras y un inyector simulado; todavía requieren
validación integrada en el juego. No define reglamento ni prompt de modelos.

## Instalación

```powershell
node stellaris-puente/instalar-mod.mjs --simular
node stellaris-puente/instalar-mod.mjs --documentos="C:\ruta\de\documentos\Stellaris"
```

La carpeta por omisión es
`%USERPROFILE%\OneDrive\Documents\Paradox Interactive\Stellaris`.
El instalador escribe `mod/iapuente.mod` con ruta absoluta al mod del repositorio,
y agrega ese descriptor a `dlc_load.json`, conservando los demás mods y opciones.
Una configuración inválida aborta. `--simular` devuelve las escrituras previstas
sin crear archivos. El instalador no arranca el juego.

Generar los tres imperios y el escenario con el procedimiento de
`docs/stellaris.md`. Crear manualmente una partida `ia_arena`, elegir
`ia_modelo_1` y pasar a observador. Esto requiere comprobarse en vivo.
El evento `ia_puente.2` asigna asiento por la bandera `ia_casa_1..3` del sistema
de la capital y marca `ia_asiento_1..3`. Primero reserva todos los asientos
natales; después completa los huecos por iteración, registrando
`IA_ASIENTO_RESPALDO n=N motivo=sin_casa`. Si sobran imperios registra
`IA_ASIENTO_RESPALDO_ERROR motivo=mas_de_tres` y deja esos imperios en 0:
la partida no cumple el formato y debe corregirse antes de jugar.
Los asientos nunca se recalculan en un volcado anual. Comprobar en vivo que hay
exactamente tres, que ninguno usa respaldo y que no aparecen imperios extra.

## Órdenes: archivo run

`crearArchivoOrdenes([{ accion, parametros }])` valida todo el lote antes de
devolver texto. El adaptador escribe `ia_ordenes.txt` en la carpeta de usuario y
pide al inyector `consola` con el texto fijo `run ia_ordenes.txt`. Las escrituras y
la inyección se serializan. No se aceptan comandos libres ni campos adicionales.

| Acción | Parámetros | Comando generado |
| --- | --- | --- |
| pausar | ninguno | game_paused true |
| reanudar | ninguno | game_paused false |
| velocidad | n: entero 1–5 | game_speed N |
| volcar | ninguno | `effect = { <EFECTO_VOLCADO> }`: el mismo texto del evento `ia_puente.1`, en una línea. Probado en vivo: un `fire_on_action` propio no dispara desde la consola y un `scripted_effect` rompe los `[This.x]` (los trata como macros) |
| declarar_guerra | atacante y objetivo: enteros 1–3 distintos | Banderas de asiento, objetivo global temporal y declare_war con wg_conquest |
| postura | asiento: 1–3; tipo: ciencia o conquista | set_ai_personality = erudite_explorers / hegemonic_imperialists |
| politica | asiento: 1–3; grupo/opcion: economia/militar o guerra/ninguna | set_policy con economic_policy/economic_policy_military o war_philosophy/no_wars; cooldown = no |
| edicto | asiento: 1–3; clave: investigacion o mineria | add_edict = research_subsidies / mining_subsidies |
| firmar_paz | asiento y objetivo: enteros 1–3 distintos | every_war filtrada por any_war_participant objetivo; remove_war_participant propio; set_truce con type = war |

Estas son las únicas variantes habilitadas. `catalogo-decretos.json` guarda
`verificada` por valor y su fuente local. Los otros 14 valores del reglamento
siguen en el catálogo con `verificada:false` y se rechazan con `no verificado`,
también al generar órdenes. No se aceptan claves internas del juego como
parámetros del modelo, ni siquiera si corresponden a una variante válida.

`ordenes.js` valida sintaxis y lista blanca; las restricciones de la ventana se
aplican antes, con `validarRespuestaVentana(respuesta, contexto)` de
`reglas-decretos.js`. La respuesta es `{ decretos: [{ accion, ...campos }],
discurso }`; contexto del motor: `{ ventana: 'V3', asiento: 1, estado: { filas } }`.
Devuelve `{ aceptados, errores: [{ indice, error }], discurso }`, sin mutar la
foto. `indice` empieza en 0; `null` identifica errores generales. Solo se
consideran las tres primeras posiciones; las posteriores se rechazan. La primera
aparición verificada reserva su familia aunque el estado la invalide. Los
decretos de otras familias se conservan. Un discurso de más de 200 caracteres
se omite con error y no invalida los decretos. JSON ilegible no genera órdenes;
el llamador gestiona un reintento y conserva el texto crudo.

Para convertir un decreto aceptado a orden, separar `accion` y agrupar el resto
en `parametros`, agregando `asiento`; para `declarar_guerra` se agrega `atacante`
en lugar de `asiento`. Se rechazan guerra en V2, guerra repetida, tregua, paz sin
guerra, objetivo propio/ausente/eliminado. Se exige que el propio asiento tenga
planetas y que sus listas diplomáticas estén presentes para diplomacia.

Ejemplo:

```js
import { crearAdaptadorStellaris } from '../src/stellaris/adaptador-stellaris.js';
const puente = crearAdaptadorStellaris({
  documentos: 'C:/ruta/de/documentos/Stellaris',
  archivoSav: 'C:/ruta/de/documentos/Stellaris/save games/partida/autosave_2203.07.01.sav',
});
const estado = await puente.observar(); // Pide pausa y un volcado nuevo.
await puente.ejecutar({
  accion: 'declarar_guerra', parametros: { atacante: 1, objetivo: 2 },
});
await puente.avanzar({ segundos_reales: 2, velocidad: 5 });
await puente.cerrar(); // Envía pausa; no termina el proceso del juego.
```

`ejecutar` devuelve `{ resultado: "enviada", confirmada: false }`: enviar el
comando no demuestra su efecto. Un asiento eliminado o ausente puede no producir
ninguna guerra. Se limpia el objetivo global antes y después para evitar
reutilizar un imperio anterior. La línea IA_DEC indica solicitud, no certifica
que exista una guerra.

El inyector se conserva byte por byte de F0: exige Stellaris en primer plano y
comprueba la consola mediante píxeles antes de escribir. Acciones disponibles:
estado, captura, tecla, escribir, clic, rueda, consola y consola?.
La detección de consola fue medida en 2560×1440 y puede requerir ajuste futuro
si cambia la interfaz. No hay reintentos automáticos de una guerra.

## Estado: logs/game.log

Prefijo observado en F0: `[2203.7.1] Log effect, file: ... line: N. `.
Puede estar precedido por hora y ubicación del código. La fecha del juego se
toma de ese prefijo; el campo fecha del inicio sirve de respaldo si es válido.

```text
IA_ASIENTO n=1 pais=Unión Estelar
IA_VOLCADO_INICIO fecha=2203.7.1
IA_ESTADO asiento=1 planetas=3 tamano=42.5 naval=10 energia=200 minerales=300 aleaciones=20 energia_mes=-1.25 guerra=2 tregua=3
IA_ESTADO asiento=2 planetas=2 tamano=30 naval=8 energia=100 minerales=80 aleaciones=15 energia_mes=2 guerra=1 tregua=-
IA_ESTADO asiento=3 planetas=2 tamano=30 naval=8 energia=100 minerales=80 aleaciones=15 energia_mes=2 guerra=- tregua=1
IA_VOLCADO_FIN
IA_DEC accion=declarar_guerra atacante=1 objetivo=2 estado=solicitada
```

El mod emite asientos y un volcado al comenzar, y otro volcado cada año.
Nombre e identificador son independientes; el juego puede ocultar nombres como
«Unidentified Empire». Las cifras exportadas representan planetas, tamaño del
imperio, capacidad naval usada, reservas de energía/minerales/aleaciones e ingreso
mensual de energía, respectivamente.

Antes de exportar, el volcado limpia y guarda `ia_s1..ia_s3` según las banderas
de asiento. Comprueba `is_at_war_with` y `has_truce` contra cada objetivo existente.
Las máscaras internas se convierten en listas explícitas, por ejemplo
`guerra=1,3` o `tregua=-`; finalmente limpia los objetivos globales. No usa un
`scripted_effect`. El efecto inline de consola y el evento tienen el mismo
árbol de script (también se compara su texto en la prueba de S1).
La ampliación exige verificación en vivo antes de afirmar que exporta el estado real.

El lector devuelve `guerra` y `tregua` como arrays de enteros. Rechaza números
fuera de 1–3, el propio asiento, duplicados y pares de campos incompletos. Las
filas antiguas sin ambos campos siguen siendo legibles y no tienen esas
propiedades: su diplomacia es desconocida y el validador impide usarla.

`leerLog(archivo, cursor)` devuelve un cursor y los eventos nuevos:
`volcados: [{fecha, filas}]`, `asientos: [{asiento, pais, fecha}]` y
`decisiones: [{fecha, campos, linea}]`.
Se debe conservar el resultado completo como cursor para la siguiente llamada,
o utilizar `crearLectorLog(archivo)`. Un desplazamiento numérico también se
acepta, pero por sí solo no conserva un bloque o línea incompletos.

El cursor contiene desplazamiento en bytes, identidad del archivo, bytes UTF-8
pendientes y volcado en curso. Solo se entregan bloques completos; las filas
malformadas o repetidas invalidan el bloque. Un inicio nuevo descarta el bloque
incompleto anterior. Truncado o cambio de identidad reinicia el cursor.
Una reescritura en el mismo archivo que alcance el tamaño previo antes de leer
no se puede detectar solo por tamaño e identidad: reiniciar el lector al abrir
otra partida. Cada lectura consume hasta 4 MiB; `hayMas` indica si queda contenido.
Se rechaza una línea pendiente mayor que 1 MiB.

## Árbitro: guardado .sav

`leerSav(rutaOBuffer)` lee el ZIP, verifica CRC y descomprime solo
`gamestate` mediante `node:zlib`. Admite métodos ZIP 0 y 8, directorio central
clásico y hasta 128 MiB descomprimidos. Rechaza ZIP64, multidisco y cifrado.
No escribe entradas ZIP al disco.

El parser admite clave=valor, comentarios #, comillas, bloques anidados, listas
y claves repetidas. La extracción conserva `fecha`, `galaxy` y
`imperios: [{ id, victory_score, victory_rank, military_power, economy_power,
tech_power, fleet_size, empire_size, ia_asiento }]`.
Campos ausentes se informan como null, sin inventar ceros. El asiento se busca
en variables directas o entradas con key/name/flag y value. Las referencias de
país del guardado son diferentes de los asientos; no deben confundirse.
El resto del guardado se recorre sin construir su árbol completo.

F0 verificó que estas cifras existen, pero no una regla de final automático.
`estadoTerminal()` devuelve `terminal: null`, `soportado: false`,
`razon: "manual"` y el estado extraído bajo `arbitro`.
El autoguardado puede ser anterior al último volcado: cotejar fechas.
`save <nombre>` no dejó archivo en F0; se usa una ruta explícita de autoguardado.

## Adaptador y límites

Métodos: info, reiniciarEscenario, observar, ejecutar, avanzar, estadoTerminal,
cerrar. Las dependencias inyectables son escribirOrdenes(texto),
invocarInyector({accion,texto}), leerLog(), leerSav() y
reloj:{ahora(), dormir(ms)}. info anuncia únicamente declarar_guerra con
verificada:true, por las dos pruebas de F0; no certifica la integración del mod nuevo.

observar drena el log anterior, solicita pausa y volcado, y espera un bloque nuevo
completo durante esperaMs (5000 por omisión). Si falla, devuelve error y no un
estado viejo. La solicitud de pausa tampoco tiene confirmación independiente.

avanzar usa segundos reales, hasta 60 por llamada. No convierte esos segundos
en días del juego. Intenta pausar incluso ante un error; si el inyector falla por
pérdida de primer plano, la pausa no queda garantizada. reiniciarEscenario da
error «manual». cerrar solicita pausa y cierra el adaptador, sin cerrar Stellaris.

Límites conocidos: creación de partida con clics; sin campo de semilla en la
interfaz; azar interno no controlado; 14 variantes de decretos, escenario,
volcado diplomático ampliado, puntuación final automática y rendimiento tardío
sin verificar. `info().acciones` conserva el anuncio conservador de S1 (solo
guerra); el catálogo de reglas es la fuente por valor de S2a. Enviar una orden
nunca certifica su efecto. Los edictos forzados consumen unidad y pueden omitir
condiciones normales de acceso; verificar sus efectos y continuidad.
Los comandos marcan el
guardado como trampa. La carpeta de usuario puede sincronizarse por OneDrive.
El uso de la PC durante la automatización puede detener la inyección.

## Verificación sin juego

```powershell
node --test "src/pruebas/stellaris/*.test.js"
npm.cmd test
```

Se usa glob explícito: Node 24.9 en Windows no admite el directorio
`src/pruebas/stellaris/` como archivo de entrada de --test.
Las muestras, incluido el ZIP de unos 6 MiB, se generan en las pruebas.
Los temporales se crean y eliminan únicamente dentro del repositorio.
