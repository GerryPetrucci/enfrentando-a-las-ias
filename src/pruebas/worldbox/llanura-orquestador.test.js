import test from 'node:test';
import assert from 'node:assert/strict';
import { crearTelemetria } from '../../worldbox/telemetria.js';
import { resolverPartidaLlanura } from '../../worldbox/llanura/reglas-llanura.js';
import { crearAdaptadorLlanuraSimulado } from '../../worldbox/llanura/adaptador-llanura-simulado.js';
import { crearBotLlanura } from '../../worldbox/llanura/bots-llanura.js';
import { correrLlanura } from '../../worldbox/llanura/orquestador-llanura.js';

const bot = (id, nombre = 'bot-llanura-militar', semilla = 1) => ({ id, modelo: nombre, decidir: crearBotLlanura(nombre, semilla) });
const fijo = (id, respuestas) => { let i = 0; return { id, modelo: `fijo-${id}`, decidir: async () => respuestas[Math.min(i++, respuestas.length - 1)] }; };
const eleccion = (raza, mineral, bioma) => JSON.stringify({ actions: [{ action: 'elegir_inicio', parameters: { raza, mineral, bioma } }], reasoning_summary: 'Prueba.' });
async function jugar({ participantes = [bot('f1'), bot('f2')], sim = {}, partida, adaptador } = {}) {
  const ad = adaptador ?? crearAdaptadorLlanuraSimulado({ sim });
  const telemetria = await crearTelemetria();
  const r = await correrLlanura({ adaptador: ad, participantes, semilla: 7, partida, telemetria, presupuesto: 0 });
  return { r, eventos: telemetria.eventos, fin: telemetria.eventos.find(e => e.tipo === 'fin') };
}
const llamadasPor = (eventos, id) => new Set(eventos.filter(e => e.tipo === 'decision' && e.participant_id === id).map(e => e.turn_number)).size;

test('(a) partida completa con dos bots: 6 llamadas por modelo, fin en el año 650 por límite y clasificación de 2 filas', async () => {
  const { r, eventos, fin } = await jugar();
  assert.equal(llamadasPor(eventos, 'f1'), 6); assert.equal(llamadasPor(eventos, 'f2'), 6);
  assert.equal(r.razon, 'limite_anios'); assert.equal(r.completo, true); assert.equal(fin.anio, 650);
  assert.equal(r.clasificacion.length, 2); assert.ok(r.clasificacion.every(c => c.estado === 'viva'));
  assert.equal(fin.formato, 'llanura'); assert.equal(eventos.find(e => e.tipo === 'inicio').config.rules_version, 'llanura-1.0');
  assert.equal(eventos.find(e => e.tipo === 'inicio').config.prompt_version, 'llanura-1.1');
  assert.deepEqual(eventos.filter(e => e.tipo === 'decision' && e.participant_id === 'f1' && e.intento === 0).map(e => e.llamada.tipo + ':' + (e.llamada.fase ?? '')), ['eleccion:inicio', 'intervencion:desarrollo', 'intervencion:desarrollo', 'intervencion:desarrollo', 'intervencion:guerra', 'intervencion:guerra']);
  assert.equal(new Set(eventos.filter(e => e.tipo === 'decision').map(e => e.sistema_hash)).size, 1, 'mismo sistema para todos');
});

test('(b) eliminación antes de la guerra (año 15): fin en ese año, gana f1 y el evento dice puesto 2', async () => {
  const { r, eventos, fin } = await jugar({ sim: { eliminaciones: [{ id: 'f2', anio: 15 }] } });
  assert.equal(r.razon, 'eliminacion'); assert.equal(r.completo, true); assert.equal(fin.anio, 15); assert.equal(r.ganador, 'f1');
  const el = eventos.filter(e => e.tipo === 'civilizacion_eliminada');
  assert.equal(el.length, 1); assert.deepEqual([el[0].id, el[0].anio, el[0].puesto], ['f2', 15, 2]); assert.equal(el[0].causa, 'antes_de_la_guerra');
  assert.deepEqual(r.clasificacion.map(c => [c.id, c.puesto, c.estado]), [['f1', 1, 'ganadora'], ['f2', 2, 'eliminada']]);
  assert.equal(llamadasPor(eventos, 'f1'), 1, 'solo la elección: las intervenciones nunca llegan');
});

test('(f) extinción simultánea: ninguna ganadora, comparten el puesto 1, un evento por civilización y en orden', async () => {
  const { r, eventos } = await jugar({ sim: { eliminaciones: [{ id: 'f1', anio: 20 }, { id: 'f2', anio: 20 }] } });
  assert.equal(r.razon, 'eliminacion'); assert.equal(r.ganador, null);
  assert.deepEqual(r.clasificacion.map(c => [c.id, c.puesto, c.estado]), [['f1', 1, 'eliminada'], ['f2', 1, 'eliminada']]);
  const el = eventos.filter(e => e.tipo === 'civilizacion_eliminada');
  assert.deepEqual(el.map(e => e.id).sort(), ['f1', 'f2']); assert.deepEqual(el.map(e => e.puesto), [1, 1]);
});

test('(c) elección rota: una infracción, elección por defecto y la partida sigue', async () => {
  const { r, fin } = await jugar({ participantes: [bot('f1', 'bot-llanura-roto'), bot('f2')] });
  assert.equal(r.completo, true); assert.ok(['limite_anios', 'eliminacion'].includes(fin.razon), fin.razon); // el roto no interviene: la guerra simulada puede eliminarlo
  assert.deepEqual(fin.elecciones.f1, { raza: 'human', mineral: 'mineral_stone', bioma: null });
  assert.ok(fin.infracciones.f1 >= 1); assert.equal(fin.infracciones.f2, 0);
});

test('(c) bioma incompatible con la raza: infracción y bioma descartado, conservando raza y mineral válidos', async () => {
  const { r, fin } = await jugar({ participantes: [fijo('f1', [eleccion('civ_penguin', 'mineral_gold', 'biome_desert'), eleccion('civ_penguin', 'mineral_gold', 'biome_desert'), '{"actions":[{"action":"esperar","parameters":{}}],"reasoning_summary":"x"}']), bot('f2')] });
  assert.equal(r.completo, true);
  assert.deepEqual(fin.elecciones.f1, { raza: 'civ_penguin', mineral: 'mineral_gold', bioma: null });
  assert.equal(fin.infracciones.f1, 1);
});

test('(c) la corrección sin costo: segunda respuesta válida no cuenta infracción', async () => {
  const { fin } = await jugar({ participantes: [fijo('f1', ['{roto', eleccion('civ_penguin', 'mineral_stone', 'biome_permafrost'), '{"actions":[{"action":"esperar","parameters":{}}],"reasoning_summary":"x"}']), bot('f2')] });
  assert.deepEqual(fin.elecciones.f1, { raza: 'civ_penguin', mineral: 'mineral_stone', bioma: 'biome_permafrost' });
  assert.equal(fin.infracciones.f1, 0);
});

test('(d) los dos eligen lo mismo: válido, y el escenario se crea con dos facciones idénticas', async () => {
  const adaptador = crearAdaptadorLlanuraSimulado();
  let pedido = null; const original = adaptador.reiniciarEscenario.bind(adaptador);
  adaptador.reiniciarEscenario = async x => { pedido = x; return original(x); };
  const igual = id => fijo(id, [eleccion('human', 'mineral_stone', 'biome_grass'), '{"actions":[{"action":"esperar","parameters":{}}],"reasoning_summary":"x"}']);
  const { fin } = await jugar({ participantes: [igual('f1'), igual('f2')], adaptador });
  assert.equal(fin.infracciones.f1, 0); assert.equal(fin.infracciones.f2, 0);
  assert.deepEqual(pedido.facciones.map(f => f.especie), ['human', 'human']);
  assert.deepEqual(pedido.opciones.llanura.biomas, { f1: 'biome_grass', f2: 'biome_grass' });
  assert.deepEqual(pedido.opciones.llanura.minerales.map(m => [m.faccion, m.mineral, m.cantidad]), [['f1', 'mineral_stone', 8], ['f2', 'mineral_stone', 8]]);
  assert.equal(pedido.opciones.llanura.regiones, 2); assert.equal(pedido.opciones.llanura.orientacion, 'horizontal'); assert.deepEqual(pedido.opciones.llanura.muro, { ancho: 2 }); assert.equal(pedido.opciones.era, undefined);
  assert.equal(pedido.opciones.velocidad, 'x40');
});

test('bioma «ninguno» se pinta como pasto (biome_grass) al crear el mundo', async () => {
  const adaptador = crearAdaptadorLlanuraSimulado();
  let pedido = null; const original = adaptador.reiniciarEscenario.bind(adaptador);
  adaptador.reiniciarEscenario = async x => { pedido = x; return original(x); };
  await jugar({ participantes: [fijo('f1', [eleccion('human', 'mineral_stone', 'ninguno'), '{"actions":[{"action":"esperar","parameters":{}}],"reasoning_summary":"x"}']), bot('f2')], adaptador });
  assert.equal(pedido.opciones.llanura.biomas.f1, 'biome_grass');
});

test('en llanura no existe rasgo_extra: pedirlo es una orden inválida con infracción', async () => {
  const esperar = '{"actions":[{"action":"esperar","parameters":{}}],"reasoning_summary":"x"}';
  const rasgo = '{"actions":[{"action":"rasgo_extra","parameters":{"id":"stonefists"}}],"reasoning_summary":"x"}';
  const { fin } = await jugar({ participantes: [fijo('f1', [eleccion('human', 'mineral_stone', 'biome_grass'), rasgo, rasgo, esperar]), bot('f2')], sim: { eliminaciones: [{ id: 'f2', anio: 60 }] } });
  assert.ok(fin.infracciones.f1 >= 1);
});

test('(e) argumentos: participantes fuera de 2 a 4, ids repetidos o distintos de las regiones de la partida', async () => {
  const intenta = participantes => correrLlanura({ adaptador: crearAdaptadorLlanuraSimulado(), participantes, semilla: 1 });
  await assert.rejects(intenta([bot('f1')]), { codigo: 'argumento_invalido' });
  await assert.rejects(intenta(['f1', 'f2', 'f3', 'f4', 'f5'].map(id => bot(id))), { codigo: 'argumento_invalido' });
  await assert.rejects(intenta([bot('f1'), bot('f1')]), { codigo: 'argumento_invalido' });
  await assert.rejects(intenta([bot('f1'), bot('f2'), bot('f3')]), { codigo: 'argumento_invalido' }); // la etapa 1 solo permite regiones: 2
  await assert.rejects(correrLlanura({ adaptador: crearAdaptadorLlanuraSimulado(), participantes: [bot('f1'), bot('f2')], semilla: 1, partida: { regiones: 3 } }), { codigo: 'configuracion_llanura_invalida' });
});

test('una pasarela que falla si se invoca no se usa con participantes de decidir()', async () => {
  const pasarela = { decidir: async () => { throw new Error('no debe llamarse'); } };
  const r = await correrLlanura({ adaptador: crearAdaptadorLlanuraSimulado({ sim: { eliminaciones: [{ id: 'f2', anio: 10 }] } }), participantes: [bot('f1'), bot('f2')], pasarela, semilla: 1, partida: resolverPartidaLlanura() });
  assert.equal(r.completo, true);
});

test('revisión final: una eliminación en el mismo año del muro no ejecuta la caída del muro ni intenta declarar guerra con una sola viva', async () => {
  const { r, eventos, fin } = await jugar({ sim: { eliminaciones: [{ id: 'f2', anio: 500 }] } });
  assert.equal(r.razon, 'eliminacion'); assert.equal(r.ganador, 'f1'); assert.equal(fin.anio, 500);
  assert.equal(fin.anomalias.some(a => a.tipo === 'guerra_no_declarada'), false, JSON.stringify(fin.anomalias));
  assert.equal(eventos.some(e => e.tipo === 'muro' || e.tipo === 'guerra'), false, 'no hay caída de muro ni guerra: la partida ya estaba decidida');
});

// ---- presentación para grabar (F1 del plan de video por tramos, 18-11-2026) ----
function adaptadorConPresentacion() {
  const adaptador = crearAdaptadorLlanuraSimulado();
  const llamadas = [];
  const info = adaptador.info.bind(adaptador);
  adaptador.info = async () => { const i = await info(); return { ...i, capacidades: { ...i.capacidades, camara: true, interfaz: true } }; };
  adaptador.camara = async d => { llamadas.push(['camara', d]); return { hecho: true }; };
  adaptador.interfaz = async d => { llamadas.push(['interfaz', d]); return { hecho: true }; };
  return { adaptador, llamadas };
}
const PARTIDA_CORTA = { anioMuro: 60, anioLimite: 90, intervencionesDesarrollo: [20, 35, 50] };

test('con presentación: oculta la interfaz, enfoca lejos, hace el preludio, mantiene el final y suelta la cámara y la interfaz', async () => {
  const { adaptador, llamadas } = adaptadorConPresentacion();
  const orden = [], esperas = [];
  const presentacion = { zooms: { lejos: 211 }, finMs: 500, pausaInterfazMs: 7, dormir: async ms => { esperas.push(ms); },
    preludio: async ({ listo }) => { orden.push('preludio'); listo(); } };
  const telemetria = await crearTelemetria();
  const r = await correrLlanura({ adaptador, participantes: [bot('f1'), bot('f2')], semilla: 7, partida: resolverPartidaLlanura(PARTIDA_CORTA), telemetria, presupuesto: 0, presentacion });
  assert.equal(r.completo, true);
  assert.deepEqual(llamadas.slice(0, 3), [['interfaz', { visible: true }], ['interfaz', { visible: false }], ['camara', { modo: 'mapa', zoom: 211 }]]);
  assert.deepEqual(llamadas.slice(-2), [['camara', { liberar: true }], ['interfaz', { visible: true }]]);
  assert.deepEqual(orden, ['preludio']);
  assert.ok(esperas.includes(7) && esperas.includes(500), `esperas: ${esperas}`);
  const previos = r.linea.eventos.filter(e => e.previo === true);
  assert.ok(previos.length >= 1 && r.linea.eventos.filter(e => e.tipo === 'llamada').every(e => Number.isFinite(e.t_real_s)), 'la línea de tiempo cuenta desde el preludio');
});

test('el preludio y la espera final no cuentan contra el tiempo máximo de la partida', async () => {
  const { adaptador } = adaptadorConPresentacion();
  let reloj = 0;
  const presentacion = { zooms: { lejos: 211 }, finMs: 1_000_000, dormir: async ms => { reloj += ms; }, preludio: async ({ listo }) => { reloj += 1_000_000; listo(); } };
  const telemetria = await crearTelemetria();
  const r = await correrLlanura({ adaptador, participantes: [bot('f1'), bot('f2')], semilla: 7, partida: resolverPartidaLlanura({ ...PARTIDA_CORTA, maxTiempoMs: 500_000 }), telemetria, presupuesto: 0, presentacion, ahora: () => reloj });
  assert.equal(r.completo, true); assert.notEqual(r.razon, 'limite_tiempo');
});

test('sin presentación no se toca la cámara ni la interfaz; con reinos, los nombres y colores viajan en opciones.llanura.facciones', async () => {
  const { adaptador, llamadas } = adaptadorConPresentacion();
  let pedido = null; const original = adaptador.reiniciarEscenario.bind(adaptador);
  adaptador.reiniciarEscenario = async x => { pedido = x; return original(x); };
  const reinos = { facciones: [{ faccion: 'f1', nombre_reino: 'Claude', color: '#D97757' }, { faccion: 'f2', nombre_reino: 'GPT', color: '#10A37F' }] };
  const telemetria = await crearTelemetria();
  await correrLlanura({ adaptador, participantes: [bot('f1'), bot('f2')], semilla: 7, partida: resolverPartidaLlanura(PARTIDA_CORTA), telemetria, presupuesto: 0, reinos });
  assert.deepEqual(llamadas, []);
  assert.deepEqual(pedido.opciones.llanura.facciones, reinos.facciones);
});
