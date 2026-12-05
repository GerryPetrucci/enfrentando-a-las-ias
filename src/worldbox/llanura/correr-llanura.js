import { pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { crearAdaptadorHttp } from '../adaptador-http.js';
import { crearPasarela, llamarReal } from '../pasarela.js';
import { crearTelemetria } from '../telemetria.js';
import { cargarVariablesWorldbox, cuentaAtras } from '../correr.js';
import { resolverPresentacion } from '../era/presentacion-era.js';
import { ErrorArena, exigir, normalizarError } from '../util.js';
import { PERFIL_ERA } from '../era/reglas-era.js';
import { plazosPuenteEra, TAMANOS_MAPA } from '../era/correr-era.js';
import { cargarAlmacen } from '../era/respuestas/almacen.js';
import { crearAdaptadorLlanuraSimulado } from './adaptador-llanura-simulado.js';
import { participanteGuardadoLlanura } from './participante-guardado.js';
import { BOTS_LLANURA, crearBotLlanura } from './bots-llanura.js';
import { correrLlanura } from './orquestador-llanura.js';
import { resolverPartidaLlanura, validarPartidaLlanura } from './reglas-llanura.js';
import { escribirReporteLlanura, reconstruirReporteLlanura, reporteLlanura } from './reporte-llanura.js';

// Linea de comandos del formato «llanura» (docs/worldbox-llanura.md). Una sola partida por corrida. Sin `--modo=pago` jamas se importa ni se llama a un
// modelo real: los participantes son bots. Modelos reales: `--modo=pago` explicito, presupuesto y tarifas, y solo con orden del usuario.
export const OPCIONES_LLANURA = ['adaptador', 'regiones', 'orientacion', 'grabacion', 'cuenta', 'aviso-ms', 'fin-ms', 'sin-camara', 'interfaz-visible', 'zoom-lejos', 'nombre-reino-a', 'nombre-reino-b', 'guerra-desde', 'raza-a', 'raza-b', 'bioma-a', 'bioma-b', 'mineral-a', 'mineral-b', 'tamano', 'mapa', 'intervenciones', 'intervenciones-guerra', 'anio-muro', 'anio-limite', 'velocidad-desarrollo', 'velocidad-guerra', 'cantidad-minerales', 'sin-vigilante', 'vigilante-modo', 'sin-unico-reino', 'sin-renovar-guerra',
  'modo', 'semilla', 'modelo-a', 'modelo-b', 'respuestas', 'partidas', 'presupuesto', 'presupuesto-modelo', 'tarifa-entrada', 'tarifa-salida', 'max-tokens', 'tiempo-ms', 'timeout-ms', 'timeout-puente-ms', 'salida', 'unidades-iniciales', 'muestreo-anios', 'primero'];
const BOOLEANAS = new Set(['grabacion', 'sin-camara', 'interfaz-visible', 'sin-vigilante', 'sin-unico-reino', 'sin-renovar-guerra']);
// Zoom del juego con el que el mapa de 192x192 llena el alto de una ventana 16:9 (medido en vivo el 18-11-2026: 100 llena justo, 115 deja margen); crece con el tamano del mapa.
const ZOOM_MAPA_192 = 105;
const SOLO_GRABACION = ['cuenta', 'aviso-ms', 'fin-ms', 'sin-camara', 'interfaz-visible', 'zoom-lejos', 'nombre-reino-a', 'nombre-reino-b'];
const NUMERICAS = ['cuenta', 'aviso-ms', 'fin-ms', 'zoom-lejos', 'regiones', 'mapa', 'anio-muro', 'anio-limite', 'cantidad-minerales', 'semilla', 'partidas', 'presupuesto', 'presupuesto-modelo', 'tarifa-entrada', 'tarifa-salida', 'max-tokens', 'tiempo-ms', 'timeout-ms', 'timeout-puente-ms', 'unidades-iniciales', 'muestreo-anios'];
const lista = texto => { const v = String(texto).split(',').map(x => Number(x.trim())); exigir(v.length > 0 && v.every(Number.isInteger), 'argumento_invalido'); return v; };

export function opcionesLlanura(args) {
  const o = {};
  for (const arg of args) {
    const bandera = /^--([^=]+)$/.exec(arg)?.[1];
    if (bandera && BOOLEANAS.has(bandera)) { exigir(!Object.hasOwn(o, bandera), 'argumento_invalido'); o[bandera] = true; continue; }
    const m = /^--([^=]+)=(.+)$/.exec(arg);
    exigir(m && OPCIONES_LLANURA.includes(m[1]) && !BOOLEANAS.has(m[1]) && !Object.hasOwn(o, m[1]), 'argumento_invalido'); o[m[1]] = m[2];
  }
  for (const k of NUMERICAS) exigir(o[k] === undefined || (o[k].trim() !== '' && Number.isFinite(Number(o[k]))), 'argumento_invalido');
  exigir(o.grabacion === true || SOLO_GRABACION.every(k => o[k] === undefined), 'argumento_invalido');
  exigir(o.modo === undefined || ['gratis', 'pago'].includes(o.modo), 'argumento_invalido');
  exigir(['simulado', 'http'].includes(o.adaptador ?? 'simulado'), 'adaptador_invalido');
  for (const k of ['modelo-a', 'modelo-b']) exigir(o[k] === undefined || /^[\w./:-]{1,60}$/.test(o[k]), 'argumento_invalido');
  exigir(o.orientacion === undefined || ['horizontal', 'vertical'].includes(o.orientacion), 'argumento_invalido');
  exigir(o.mapa === undefined || o.tamano === undefined, 'argumento_invalido');
  exigir(o.tamano === undefined || Object.hasOwn(TAMANOS_MAPA, o.tamano), 'argumento_invalido');
  return o;
}
// Los valores que no se pasan salen de PERFIL_LLANURA.partida; con un muro antes y sin pasar el limite, el limite acompana (muro + 150 anos por omision).
export function partidaLlanuraDesdeCli(o) {
  const n = k => o[k] === undefined ? undefined : Number(o[k]);
  return resolverPartidaLlanura({ regiones: n('regiones'), orientacion: o.orientacion, tamanoMapa: o.tamano !== undefined ? TAMANOS_MAPA[o.tamano] : n('mapa'), anioMuro: n('anio-muro'), anioLimite: n('anio-limite'), cantidadMinerales: n('cantidad-minerales'), unidadesIniciales: n('unidades-iniciales'),
    intervencionesDesarrollo: o.intervenciones === undefined ? undefined : lista(o.intervenciones), intervencionesGuerra: o['intervenciones-guerra'] === undefined ? undefined : lista(o['intervenciones-guerra']),
    velocidadDesarrollo: o['velocidad-desarrollo'] ?? (o.grabacion === true ? VELOCIDAD_GRABACION : undefined), velocidadGuerra: o['velocidad-guerra'] ?? (o.grabacion === true ? VELOCIDAD_GRABACION : undefined),
    renovarGuerra: o['sin-renovar-guerra'] === true ? false : undefined, vigilante: o['sin-vigilante'] === true ? false : undefined,
    vigilanteModo: o['vigilante-modo'], unicoReino: o['sin-unico-reino'] === true ? false : undefined, maxTiempoMs: n('tiempo-ms') ?? (o.grabacion === true ? TIEMPO_MAXIMO_GRABACION_MS : undefined), timeoutMs: n('timeout-ms') });
}
// Una partida GRABADA (--grabacion) nunca arranca en x40 (regla del usuario, 19-11-2026): empieza en x1 y quien graba maneja el tiempo en el juego (el orquestador solo cambia la velocidad si
// la de guerra es distinta de la actual, y aqui son la misma). El limite de tiempo real sube a 10 h porque a x1 el desarrollo completo tarda horas si no se acelera a mano.
export const VELOCIDAD_GRABACION = 'x1';
export const TIEMPO_MAXIMO_GRABACION_MS = 36_000_000;
const AYUDA = {
  configuracion_llanura_invalida: 'Configuración inválida para llanura. En la etapa 1: regiones = 2 (3 y 4 llegan en las etapas 2 y 3), muro de 2 casillas, tamaño del mapa múltiplo de 16 (tiny 128, small 192, standard 256, large 320, huge 384), intervenciones de desarrollo crecientes entre el año 2 y el año anterior a la caída del muro, y de guerra entre 1 y (límite − muro − 1) años después.',
  pago_no_autorizado: 'Un modelo real exige --modo=pago explícito (y orden del usuario). Sin él solo se aceptan los bots: ' + BOTS_LLANURA.join(', ') + '.',
  presupuesto_y_tarifas_requeridos: 'Con --modo=pago hacen falta --presupuesto (mayor que 0 en dólares) y --tarifa-entrada y --tarifa-salida (dólares por millón de tokens).',
  argumento_invalido: 'Argumento no reconocido, repetido o mal formado. Opciones válidas: ' + OPCIONES_LLANURA.map(k => `--${k}`).join(' '),
  partidas_invalidas: 'Una sola partida por corrida: --partidas, si se pasa, debe ser 1.',
  respuestas_invalidas: 'No se pudieron leer las respuestas guardadas: --respuestas debe ser una carpeta con a/ y b/ (etapa1.txt, y opcionalmente desarrollo-N.txt y guerra-N.txt). No se combina con --modo=pago.',
  participantes_invalidos: 'Participantes inválidos: con bots usa ' + BOTS_LLANURA.join(', ') + '; con modelos reales, --modo=pago y --modelo-a/--modelo-b con ids como proveedor/modelo.',
};
const fechaLocal = (d = new Date()) => { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`; };

// `io`: salida (texto), env, llamar (modelo; solo con --modo=pago), sim (eliminaciones forzadas del simulado, solo pruebas), limitador. Devuelve el codigo de salida.
export async function main(args = process.argv.slice(2), io = {}) {
  const salida = io.salida ?? (t => console.log(t)), env = io.env ?? process.env;
  let carpeta = null;
  try {
    const o = opcionesLlanura(args);
    exigir(o.partidas === undefined || Number(o.partidas) === 1, 'partidas_invalidas'); // una sola partida por corrida
    const partida = partidaLlanuraDesdeCli(o);
    validarPartidaLlanura(partida);
    if (o.adaptador === 'http') await cargarVariablesWorldbox(env, io.envRuta ?? '.env');
    // --respuestas: respuestas pegadas a mano de dos chats; los nombres son solo etiquetas (no llaman a ningun modelo).
    const guardadas = o.respuestas !== undefined;
    exigir(!guardadas || o.modo !== 'pago', 'respuestas_invalidas');
    const nombres = [o['modelo-a'] ?? (guardadas ? 'chat-a' : 'bot-llanura-militar'), o['modelo-b'] ?? (guardadas ? 'chat-b' : 'bot-llanura-economico')];
    const bots = !guardadas && nombres.every(n => BOTS_LLANURA.includes(n)), modelos = !guardadas && !bots;
    exigir(bots || nombres.every(n => /^[\w./:-]+$/.test(n)), 'participantes_invalidos');
    let almacen = null;
    if (guardadas) { try { almacen = await cargarAlmacen(resolve(o.respuestas)); } catch { throw new ErrorArena('respuestas_invalidas'); } }
    exigir(!modelos || o.modo === 'pago', 'pago_no_autorizado');
    const presupuesto = Number(o.presupuesto ?? env.WORLDBOX_PRESUPUESTO_USD ?? 0);
    exigir(Number.isFinite(presupuesto) && presupuesto >= 0, 'argumento_invalido');
    const tarifas = Object.fromEntries(nombres.map(n => [n, { entrada: Number(o['tarifa-entrada']), salida: Number(o['tarifa-salida']) }]));
    if (modelos) exigir(presupuesto > 0 && Object.values(tarifas).every(t => [t.entrada, t.salida].every(v => Number.isFinite(v) && v >= 0)), 'presupuesto_y_tarifas_requeridos');
    const semilla = Number(o.semilla ?? 1);
    // La pasarela (unica puerta a modelos reales) solo existe con --modo=pago y modelos que no son bots.
    const pasarela = modelos ? crearPasarela({ modo: o.modo, llamar: io.llamar ?? llamarReal, presupuesto, presupuestoModelo: Number(o['presupuesto-modelo'] ?? presupuesto / nombres.length), tarifas, timeoutMs: Number(o['timeout-ms'] ?? PERFIL_ERA.partida.timeoutMs), limitador: io.limitador }) : null;
    const participantes = nombres.map((modelo, i) => guardadas ? participanteGuardadoLlanura({ id: `f${i + 1}`, almacen, modelo }) : ({ id: `f${i + 1}`, modelo, ...(modelos ? {} : { decidir: crearBotLlanura(modelo, semilla + i, { raza: o[i === 0 ? 'raza-a' : 'raza-b'], bioma: o[i === 0 ? 'bioma-a' : 'bioma-b'], mineral: o[i === 0 ? 'mineral-a' : 'mineral-b'] }) }) }));
    const { httpMs, avanceMs } = plazosPuenteEra(partida, o['timeout-puente-ms']);
    const adaptador = o.adaptador === 'http' ? crearAdaptadorHttp({ url: env.WORLDBOX_PUENTE_URL, token: env.WORLDBOX_PUENTE_TOKEN, timeoutMs: httpMs }) : crearAdaptadorLlanuraSimulado({ sim: io.sim });
    const competitionId = randomUUID();
    // --grabacion: el mundo se prepara SIN grabar; luego aviso del juego, «Listo para grabar» (aqui empieza a contar la linea de tiempo) y cuenta atras. Docs: worldbox-llanura.md.
    let presentacion, reinos;
    if (o.grabacion === true) {
      reinos = resolverPresentacion({ participantes: participantes.map(x => ({ id: x.id, modelo: x.modelo })), o });
      const dormir = io.dormir ?? (ms => new Promise(r => setTimeout(r, ms)));
      const preludio = async ({ listo } = {}) => { const aviso = Number(o['aviso-ms'] ?? 6000); if (aviso > 0) await dormir(aviso); listo?.(); await cuentaAtras(Number(o.cuenta ?? 15), { avisar: io.avisar, dormir }); };
      presentacion = { preludio, finMs: Number(o['fin-ms'] ?? 8000), dormir, timeoutAvanceMs: avanceMs,
        ...(o['sin-camara'] === true ? {} : { zooms: { lejos: Number(o['zoom-lejos'] ?? Math.round(ZOOM_MAPA_192 * partida.tamanoMapa / 192)) } }), ...(o['interfaz-visible'] === true ? { interfazVisible: true } : {}) };
    }
    const raiz = resolve(o.salida ?? 'data/pruebas/worldbox');
    carpeta = join(raiz, `${fechaLocal()}-${competitionId.slice(0, 8)}-1`);
    const telemetria = await crearTelemetria(join(carpeta, 'eventos.jsonl'));
    let resultado;
    try { resultado = await correrLlanura({ adaptador, participantes, pasarela, semilla, partida, presupuesto, maxTokens: Number(o['max-tokens'] ?? 1_000_000), competitionId, telemetria, presentacion, reinos, guerraDesde: o['guerra-desde'], timeoutAvanceMs: avanceMs, ...(o['muestreo-anios'] !== undefined ? { muestreoAnios: Number(o['muestreo-anios']) } : {}), ...(o.primero !== undefined ? { primero: o.primero } : {}) }); }
    catch (e) { if (telemetria.eventos.length === 0) await rm(carpeta, { recursive: true, force: true }); throw e; }
    const reporte = reconstruirReporteLlanura(resultado.eventos), { resumen_publico, marcadores } = reporteLlanura({ eventos: resultado.eventos });
    await escribirReporteLlanura(reporte, carpeta, resumen_publico);
    await mkdir(carpeta, { recursive: true });
    await writeFile(join(carpeta, 'linea-de-tiempo.json'), JSON.stringify(resultado.linea.documento({ competition_id: competitionId, rules_version: reporte.rules_version, velocidades: { desarrollo: partida.velocidadDesarrollo, guerra: partida.velocidadGuerra },
      anio_muro: partida.anioMuro, anio_limite: partida.anioLimite, participantes: nombres.map((m, i) => ({ id: `f${i + 1}`, modelo: m })), marcadores }), null, 2) + '\n');
    salida(JSON.stringify({ carpeta, formato: 'llanura', rules_version: reporte.rules_version, prompt_version: reporte.prompt_version, origen: reporte.origen, completo: reporte.completo, razon: reporte.razon, anio_final: reporte.anio_final, ganador: reporte.ganador,
      clasificacion: resumen_publico.clasificacion, eliminaciones: reporte.eliminaciones, modelos: reporte.modelos.map(m => ({ participant_id: m.participant_id, model_id: m.model_id, llamadas: m.llamadas, intentos: m.intentos, correcciones: m.correcciones, infracciones: m.infracciones, fallos_tecnicos: m.fallos_tecnicos })), consumo: reporte.consumo }, null, 2));
    return reporte.completo ? 0 : 1;
  } catch (e) {
    const codigo = e instanceof ErrorArena ? e.codigo : normalizarError(e).codigo;
    salida(`Error (${codigo}): ${AYUDA[codigo] ?? 'ver la guía docs/worldbox-llanura.md.'}`);
    return codigo === 'argumento_invalido' ? 2 : 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then(c => { process.exitCode = c; }).catch(e => { console.error(`correr-llanura: ${e.codigo ?? e.message}`); process.exitCode = 1; });
}
