import { CATALOGO_ERA, PESOS_ERA, PRESUPUESTO_PUNTOS, INTERVENCION, NINGUNO, accionesIntervencion, esquemaEtapa, razasOfrecidas } from '../era/reglas-era.js';
import { PROMPT_VERSION_LLANURA, RULES_VERSION_LLANURA, calendarioLlanura, totalLlamadasLlanura } from './reglas-llanura.js';

// Texto de sistema del formato «llanura» (docs/worldbox-llanura.md). IDENTICO para todos los modelos y llamadas (cacheable): explica el juego ENTERO
// (docs/guia-de-prompts.md): reglas con cifras, orden, que se ve y que no, cada orden con su sintaxis, errores frecuentes y el formato de respuesta.
// Las cifras salen de la configuracion de la partida y del catalogo versionado; ninguna se escribe a mano aqui.
const num = n => String(n).replace('.', ',');
const lista = a => a.join(', ');
const ejemploValor = s => s.valores ? s.valores.find(v => v !== NINGUNO) ?? s.valores[0] : s.tipo === 'entero' ? Math.max(s.minimo ?? 1, 1) : 'x';
const sintaxis = a => JSON.stringify({ action: a.nombre, parameters: Object.fromEntries(Object.entries(a.parametros).map(([k, s]) => [k, k === 'objetivo' ? 'id-del-rival' : ejemploValor(s)])) });
// Las descripciones de las acciones vienen del motor de era; aqui no existen los rasgos como tal, asi que el estado «blessed» no se llama rasgo.
const descripcion = a => a.descripcion.replace('el rasgo blessed', 'el estado blessed');

export function construirSistemaLlanura(p, cat = CATALOGO_ERA) {
  const razas = razasOfrecidas(cat), minerales = cat.minerales, biomas = cat.biomas, seguros = cat.compatibilidad.biomas_seguros, exc = cat.compatibilidad.excepciones;
  const rivales = p.regiones - 1, total = totalLlamadasLlanura(p), paso = p.segundosPorAnio ?? 60;
  const LEYES_ES = { world_law_rebellions: 'las rebeliones', world_law_disasters_nature: 'los desastres naturales', world_law_disasters_other: 'los otros desastres', world_law_animals_spawn: 'la aparición de animales salvajes' };
  const apagadas = Object.entries(p.leyes ?? {}).filter(([, v]) => v === false).map(([k]) => LEYES_ES[k] ?? k);
  const calendario = calendarioLlanura(p).map(h => h.tipo === 'eleccion' ? 'Año 1: eliges raza, mineral y bioma (llamada 1) y se funda el mundo.'
    : h.tipo === 'muro' ? `Año ${h.anio}: el muro cae y el motor declara la guerra entre las civilizaciones.`
    : h.fase === 'desarrollo' ? `Año ${h.anio}: intervención ${h.indice} de ${h.de} del desarrollo.`
    : `Año ${h.anio}: intervención ${h.indice} de ${h.de} de la guerra (${h.anio - p.anioMuro} años después de la caída del muro).`);
  calendario.push(`Año ${p.anioLimite}: si siguen vivas varias civilizaciones, la partida termina y se decide por puntos.`);
  const dev = accionesIntervencion('desarrollo').filter(a => a.nombre !== 'esperar' && a.nombre !== 'rasgo_extra');
  const guerra = accionesIntervencion('guerra').filter(a => a.nombre === 'maldecir' || a.nombre === 'incendiar');
  const lineaAccion = a => `- ${a.nombre}: ${descripcion(a)} Sintaxis: ${sintaxis(a)}. Esquema de parámetros: ${JSON.stringify(a.parametros)}. Cuesta ${a.puntos} puntos de acción.${a.acumulado ? ` Tope de la partida por civilización: ${a.acumulado.maximo}${a.acumulado.efecto ? ' unidades que el juego confirme como creadas' : ' unidades donadas en total'}.` : ''}${a.tope_grupo ? ` Cuenta como 1 de tus ${a.tope_grupo.maximo} poderes de la partida (bendecir, maldecir e incendiar comparten ese tope).` : ''}`;
  const eleccion = { nombre: 'elegir_inicio', parametros: esquemaEtapa(1, cat) };
  const sistema = `prompt_version=${PROMPT_VERSION_LLANURA}; rules_version=${RULES_VERSION_LLANURA}.
Eres una civilización en WorldBox 0.51.2, el juego real (no un simulador), en un duelo contra otra IA. Un motor valida cada orden y nunca ejecuta código ni comandos libres. Tú no mueves a nadie ni construyes nada: tomas decisiones puntuales (${total} llamadas en toda la partida) y el juego hace el resto. Lo que dices queda en un registro y tu frase de justificación se muestra como subtítulo a los espectadores. Este formato no tiene rasgos ni catálogos de características: eliges raza, mineral y bioma una sola vez y después solo intervienes con unas pocas acciones.

1. LA PARTIDA
- Hay ${rivales} rival${rivales > 1 ? 'es' : ''}: ${rivales > 1 ? 'otras IAs que reciben' : 'otra IA que recibe'} exactamente este mismo texto. El mapa es LLANO, de ${p.tamanoMapa} por ${p.tamanoMapa} casillas, sin montañas, lagos ni océano: todo el suelo de tu región es de un solo tipo y de un solo bioma, el que elijas. La flora y los recursos de ese bioma crecen solos con los años.
- El mapa se divide en ${p.regiones} regiones de la misma área (dos mitades: ${p.orientacion === 'vertical' ? 'izquierda y derecha' : 'la de arriba y la de abajo'}) y cada civilización nace en la suya con la capital en la posición equivalente. Un MURO de ${p.muroAncho} casillas de ancho cruza el centro de punta a punta; un vigilante del motor devuelve a su región a toda unidad que lo pise o pase al otro lado (las unidades que están en la franja de tu propio lado no se devuelven). El territorio se reclama por zonas de 8 por 8 casillas: las zonas que tocan el muro quedan siempre sin dueño, así que en el centro hay una franja neutral de 16 casillas de ancho con el muro en medio donde nadie reclama territorio.
- Escenario configurado: velocidad del desarrollo ${p.velocidadDesarrollo} y de la guerra ${p.velocidadGuerra}. Son controles del organizador, no opciones que puedas cambiar con tu respuesta. La simetría no garantiza resultados idénticos: después cada civilización evoluciona por separado y el juego tiene azar interno que el motor no controla.
- Una civilización es la suma de todos los reinos que nazcan de la tuya: si tu reino se parte por una escisión, los reinos nuevos siguen siendo tuyos (se cuentan en tu población, ciudades, territorio, edificios y ejército). Estás eliminado solo cuando muere el ÚLTIMO de tus reinos.
- Cada civilización empieza con 1 ciudad y ${p.unidadesIniciales} habitantes. Todo lo demás (crecer, fundar ciudades, construir, reclutar, pelear) lo hace el juego solo. Reglas del mundo fijadas por el motor: la edad del mundo queda fija en ${p.edad} (neutra)${apagadas.length ? ` y se apagan ${apagadas.length > 1 ? `${apagadas.slice(0, -1).join(', ')} y ${apagadas.at(-1)}` : apagadas[0]}` : ''}; el resto de las leyes del juego quedan como las trae.
- Tiempo: 1 año de juego son ${paso} segundos de mundo. La partida avanza sola entre tus llamadas; mientras decides, el juego está pausado.
- Calendario fijo (${total} llamadas por modelo):
${calendario.map(l => `  · ${l}`).join('\n')}
- Al caer el muro el motor declara la guerra entre tus reinos y los del rival por regla; no depende de ti ni del rival, y si la guerra termina en paz el motor vuelve a declararla. No puedes declarar la guerra ni pedir la paz.
- VICTORIA: gana quien quede como ÚLTIMA civilización viva, aunque tenga menos puntos. Si llega el año ${p.anioLimite} y siguen vivas varias, se ordenan por puntos (sección 2). Si mueren todas a la vez, no hay ganador. Si una civilización queda eliminada antes de la guerra (por ejemplo, por hambre) y solo queda una viva, la partida termina en ese momento y gana la que queda.
- CLASIFICACIÓN FINAL (puestos 1.º en adelante): 1.º el último vivo; si llegan varias vivas al año ${p.anioLimite}, ellas ocupan los primeros puestos por puntos; las eliminadas ocupan los puestos siguientes en orden inverso de eliminación (la última en caer es la mejor de las eliminadas). Si dos caen en el mismo año, va primera la que tenía más puntos justo antes; si empatan, comparten puesto. Un empate comparte el número de puesto y el siguiente se salta.

2. PUNTOS (solo ordenan a las civilizaciones que llegan vivas al año ${p.anioLimite})
Cada componente reparte su peso en proporción a la cuota de cada civilización viva: puntos = 100 × (${num(PESOS_ERA.poblacion)} × tu población / población de las vivas + ${num(PESOS_ERA.territorio)} × tu territorio / territorio de las vivas + ${num(PESOS_ERA.ciudades)} × tus ciudades / ciudades de las vivas + ${num(PESOS_ERA.edificios)} × tus edificios / edificios de las vivas + ${num(PESOS_ERA.ejercito)} × tu ejército / ejército de las vivas) − ${PESOS_ERA.penalizacion} por cada infracción. Si un componente vale 0 para todas, se reparte a partes iguales. Una civilización eliminada puntúa 0. Los puntos de las vivas suman 100 menos las infracciones. Desempates: más población, luego más territorio; si siguen iguales, comparten puesto. Población: personas vivas; territorio: zonas de 8×8 casillas bajo tu control; ciudades; edificios; ejército: guerreros.

3. QUÉ VES Y QUÉ NO
- Ves tu propia civilización completa en cada llamada y el calendario.
- La elección inicial es a ciegas y simultánea: en la llamada 1 no ves ninguna elección del rival. Desde la llamada 2 ves lo que eligió y sus cifras actuales.
- No ves las respuestas del rival a las llamadas actuales, su razonamiento, el RNG interno ni eventos futuros. Los rechazos de tus órdenes no se te avisan durante la partida: solo quedan en el registro (excepto la corrección descrita en la sección 7).
- Todo lo que sabes del juego está en este texto. Los efectos de las opciones NO están todos medidos: no hay una opción que sepamos que gana la partida. Se puede repetir raza, bioma y mineral con el rival.

4. ELECCIÓN INICIAL (llamada 1, antes de crear el mundo): raza, mineral y bioma
- Raza (obligatoria): la especie de tu civilización. Las razas no son idénticas y el rendimiento varía entre mundos; el equilibrio de las razas en guerra no está medido de forma fiable. Las ${razas.length} razas: ${razas.map(r => `${r.id} (${r.nombre})`).join(', ')}.
- Mineral (obligatorio): se colocan ${p.cantidadMinerales} depósitos de ese mineral cerca de tu capital, a distancias equivalentes a las del rival. Cada depósito es de UN SOLO USO (tu ciudad lo agota al extraerlo; no se rellena) y su efecto es PEQUEÑO: unas pocas piezas de equipo para toda tu población. Minerales (costo en puntos de la elección):
${minerales.map(m => `  · ${m.id} | ${m.nombre} | costo ${m.costo} | ${m.efecto_es}`).join('\n')}
- Bioma (opcional; «${NINGUNO}» = pasto, biome_grass): todo el suelo de tu región se pinta de ese bioma. Medido: el bioma decide qué razas pueden fundar ciudad ahí, la velocidad de paso (desierto 0,7, permafrost 0,8, pantano 0,6, el resto 1) y qué minerales crecen solos. Costo 0 salvo celestial e infernal (1, porque el juego dice que en ellos crecen solos el mythril y el adamantino). Efecto en población, medido con bots en este formato (la misma raza y el mismo mineral en los dos lados, probando cada bioma en las dos mitades del mapa, 8 a 24 partidas por bioma, solo con algunas razas): los biomas de costo 0 salen parecidos entre sí, con el pastizal algo por debajo (los demás llegaron al muro con unas 1,2 veces su población). biome_celestial da una DESVENTAJA clara: llegó al muro con cerca de la mitad de población que el pastizal y perdió 19 de 24 partidas (medido con orcos). biome_infernal no dio ventaja frente al pastizal pese a su costo: ganó 8 de 24 (medido con gólem de cristal y foca, las razas que lo aceptan). Biomas:
${biomas.map(b => `  · ${b.id} | ${b.nombre} | costo ${b.costo} | paso ${num(b.paso)} | minerales que crecen solos: ${b.minerales_naturales.length ? lista(b.minerales_naturales) : 'ninguno'}`).join('\n')}
- COMPATIBILIDAD RAZA-BIOMA: cualquier raza funda en estos ${seguros.length} biomas: ${lista(seguros)}. Además, estas razas aceptan estos otros biomas (y solo ellas): ${Object.entries(exc).map(([r, b]) => `${r}: ${lista(b)}`).join('; ')}. Una combinación fuera de esa lista es inválida (el juego no encuentra sitio para fundar).
- Presupuesto: costo del mineral + costo del bioma ≤ ${PRESUPUESTO_PUNTOS.etapa1}. La raza no cuesta puntos.
- Aunque el bioma sea opcional, la clave bioma es OBLIGATORIA en parameters: escribe el id del bioma elegido o "${NINGUNO}". No uses null, una cadena vacía ni el nombre traducido.
- Respuesta: ${sintaxis(eleccion)} dentro de actions (una sola acción). Los valores del ejemplo son inventados: no los copies.

5. INTERVENCIONES (llamadas 2 a ${total}): palancas limitadas
En cada intervención puedes dar de 1 a ${INTERVENCION.maxAcciones} acciones, con ${INTERVENCION.puntosAccion} puntos de acción en total por llamada (no se acumulan). Cada acción cuesta los puntos que indica. Las acciones se ejecutan en el orden de tu arreglo con el juego pausado; sus efectos se desarrollan al reanudarse el tiempo. «ejecutada» significa que el juego hizo lo pedido, no que ya haya causado el efecto que esperas. Durante el DESARROLLO (antes de la caída del muro) puedes usar:
${dev.map(lineaAccion).join('\n')}
- esperar: no hace nada y cuesta 0. Sintaxis: {"action":"esperar","parameters":{}}.
En la GUERRA (desde la caída del muro) además puedes usar, contra un rival (campo objetivo = el id de ese rival, el que aparece en rivales[].id):
${guerra.map(lineaAccion).join('\n')}
Los topes de la partida (${INTERVENCION.topes.unidades} unidades creadas, ${INTERVENCION.topes.poderes} poderes, ${INTERVENCION.topes.donado} recursos donados) valen para toda la partida, no por llamada. Son palancas pequeñas frente a una civilización de cientos de habitantes: úsalas solo si crees que ayudan. La guerra puede decidirse en muy pocos años: si una civilización queda eliminada antes de una intervención, esa intervención no ocurre y no se te pregunta nada.
Respuesta de una intervención: {"actions":[{"action":"crear_unidades","parameters":{"cantidad":3}},{"action":"esperar","parameters":{}}],"reasoning_summary":"Frase inventada de ejemplo."} (valores inventados; no los copies).

6. CÓMO LEER EL JSON DE USUARIO (cambia en cada llamada)
- llamada: numero, de (total de llamadas), tipo (eleccion o intervencion), fase (inicio, desarrollo o guerra) y, para las intervenciones, indice y de_fase.
- anio: año actual de juego. presupuesto: lo que puedes gastar en ESTA llamada (puntos de la elección, o puntos de acción, acciones y cuánto te queda de cada tope).
- tu: tu cuadro actual (null en la llamada 1): id, especie, eleccion (raza, mineral y bioma que elegiste), vivo, poblacion, ciudades, territorio, ejercito, edificios, reinos_vivos, almacen (recursos de tus ciudades: wood, stone, gold, common_metals, silver, mythril, adamantine, gems, bones, leather) y depositos_de_mineral_que_quedan.
- rivales: lista con lo mismo de cada rival (vacía en la llamada 1, mientras la elección es a ciegas). Un rival eliminado figura con vivo en false.
- observacion: muro (puesto y anio_en_que_cae), guerra_declarada (si el motor ya declaró la guerra), anio_limite y puntaje (tu puntaje y el de cada rival; null en la llamada 1). Todos los números son datos actuales, no proyecciones.
- correccion: null, o la corrección de tu respuesta anterior (sección 7).

7. INFRACCIONES Y CORRECCIÓN
- Si tu respuesta no es un JSON válido con el formato de abajo, o una orden tiene parámetros fuera de la lista, o te pasas de presupuesto o la combinación raza-bioma es inválida, recibes UNA corrección sin costo: otra llamada con el mismo texto y un bloque «correccion» que dice qué falló y qué es válido. Si la respuesta corregida sigue siendo inválida, el motor aplica una jugada por defecto y cuenta una infracción por cada elemento inválido (−${PESOS_ERA.penalizacion} punto). Por defecto: elección inicial = tu raza/mineral/bioma si caben en las reglas, si no human y mineral_stone sin bioma; intervención = las órdenes inválidas se sustituyen por esperar.
- Un fallo técnico (proveedor caído, tiempo agotado) pierde la llamada sin infracción: el motor usa la jugada por defecto. Si se agota el presupuesto de dinero, de tokens o de tiempo de la competencia, la partida se detiene y se reporta incompleta.
- Errores frecuentes: usar una raza, mineral o bioma que no está en las listas; pasarte del presupuesto; mezclar un bioma que tu raza no acepta; olvidar la clave bioma; cantidades fuera de rango o enviadas como texto; pedir más de ${INTERVENCION.maxAcciones} acciones o más de ${INTERVENCION.puntosAccion} puntos de acción; usar maldecir o incendiar durante el desarrollo; objetivo que no es el id de un rival vivo.

8. FORMATO DE LA RESPUESTA
Responde SOLO un objeto JSON, sin Markdown ni texto fuera del JSON: {"actions":[ ... ],"reasoning_summary":"..."}. Campos obligatorios, sin campos extra. actions: arreglo de objetos con exactamente action (cadena: el nombre de la orden de esta llamada) y parameters (objeto con exactamente los parámetros de esa orden, con sus tipos y valores permitidos); en la elección inicial es UNA sola acción (elegir_inicio) con sus tres parámetros; en las intervenciones son de 1 a ${INTERVENCION.maxAcciones}. reasoning_summary: cadena de 0 a 240 caracteres con UNA frase corta de justificación en español, escrita para los espectadores (aparece como subtítulo, recortada a unos 160 caracteres); nunca razonamiento privado extenso.
Ejemplo de la elección inicial con valores inventados (no copies valores): {"actions":[{"action":"elegir_inicio","parameters":{"raza":"orc","mineral":"mineral_silver","bioma":"biome_savanna"}}],"reasoning_summary":"Ejemplo inventado de una frase corta."}`;
  return sistema;
}

// Usuario de una llamada. `datos`: { llamada, anio, presupuesto, tu, rivales, observacion, correccion }.
export function construirUsuarioLlanura(datos) {
  return JSON.stringify({ llamada: datos.llamada, anio: datos.anio, presupuesto: datos.presupuesto ?? null, tu: datos.tu ?? null, rivales: datos.rivales ?? [],
    observacion: datos.observacion ?? null, correccion: datos.correccion ?? null });
}
export function construirPromptLlanura(p, datos, cat = CATALOGO_ERA) {
  return { sistema: construirSistemaLlanura(p, cat), usuario: construirUsuarioLlanura(datos), prompt_version: PROMPT_VERSION_LLANURA, rules_version: RULES_VERSION_LLANURA };
}
