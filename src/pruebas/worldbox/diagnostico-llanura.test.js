import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizarEstadoEra } from '../../worldbox/era/observacion-era.js';
import { crearTelemetria } from '../../worldbox/telemetria.js';
import { crearAdaptadorLlanuraSimulado } from '../../worldbox/llanura/adaptador-llanura-simulado.js';
import { crearBotLlanura } from '../../worldbox/llanura/bots-llanura.js';
import { correrLlanura } from '../../worldbox/llanura/orquestador-llanura.js';

// Diagnostico del sesgo de asiento (20-11-2026): el puente manda muertes por causa y fuego por mitad del mapa; el registro lo guarda y el modelo NO lo ve.
const crudo = extra => ({ hay_era: true, anio: 12, tiempo_juego_s: 720, muro: { puesto: false }, civilizaciones: [
  { faccion: 'f1', vivo: true, poblacion: 10, ciudades: 1, territorio: 5, ejercito: 2, edificios: 3 },
  { faccion: 'f2', vivo: true, poblacion: 8, ciudades: 1, territorio: 4, ejercito: 1, edificios: 2 }], ...extra });

test('normalizarEstadoEra conserva el diagnostico (solo numeros, claves validas) y lo deja en null si no viene', () => {
  const e = normalizarEstadoEra(crudo({ diagnostico: { muertes: { f1: { fuego: 7, armas: 3, raro: 'x' }, f2: { fuego: 1 }, 'mal id!': { fuego: 9 } }, fuego: { ardiendo_f1: 12, quemadas_f2: 40, texto: 'no' } } }));
  assert.deepEqual(e.diagnostico, { muertes: { f1: { fuego: 7, armas: 3 }, f2: { fuego: 1 } }, fuego: { ardiendo_f1: 12, quemadas_f2: 40 } });
  assert.equal(normalizarEstadoEra(crudo()).diagnostico, null);
});

// Adaptador simulado que ademas devuelve un diagnostico creciente con el anio (como el puente real).
function conDiagnostico() {
  const ad = crearAdaptadorLlanuraSimulado();
  const original = ad.era._crudo.estado.bind(ad.era._crudo);
  ad.era._crudo.estado = desde => { const x = original(desde); return { ...x, diagnostico: { muertes: { f1: { fuego: x.anio ?? 0 }, f2: { fuego: 2 * (x.anio ?? 0) } }, fuego: { ardiendo_f1: 1, ardiendo_f2: 2 } } }; };
  return ad;
}
async function jugar(opciones = {}) {
  const telemetria = await crearTelemetria();
  const participantes = ['f1', 'f2'].map(id => ({ id, modelo: 'bot-llanura-militar', decidir: crearBotLlanura('bot-llanura-militar', 1) }));
  await correrLlanura({ adaptador: conDiagnostico(), participantes, semilla: 7, telemetria, presupuesto: 0, partida: { anioMuro: 40, aniosGuerra: 10, intervencionesDesarrollo: [10, 20, 30], intervencionesGuerra: [1, 3] }, ...opciones });
  return telemetria.eventos;
}

test('orquestador llanura: cada evento anio y el fin llevan el diagnostico; el modelo no lo ve', async () => {
  const eventos = await jugar();
  const anios = eventos.filter(e => e.tipo === 'anio');
  assert.ok(anios.length >= 3);
  for (const a of anios) assert.deepEqual(a.diagnostico.muertes.f1, { fuego: a.anio });
  assert.deepEqual(eventos.find(e => e.tipo === 'fin').diagnostico.fuego, { ardiendo_f1: 1, ardiendo_f2: 2 });
  for (const d of eventos.filter(e => e.tipo === 'decision')) assert.doesNotMatch(JSON.stringify(d.observation ?? {}), /diagnostico|ardiendo|muertes/);
});

// Prueba 3 del sesgo de asiento: fijar quien ejecuta primero en TODAS las intervenciones (por omision el orden rota con el numero de llamada).
const primeros = eventos => { const vistos = new Set(), r = []; for (const e of eventos.filter(x => x.tipo === 'intervencion')) if (!vistos.has(e.llamada)) { vistos.add(e.llamada); r.push(e.participant_id); } return r; };
test('orquestador llanura: por omision el orden rota; primero=f1|f2 lo fija en todas las intervenciones y queda en el inicio', async () => {
  assert.deepEqual(primeros(await jugar()), ['f1', 'f2', 'f1', 'f2', 'f1'], 'rotacion por omision: 3 de desarrollo y la 1.a de guerra la abre f2');
  for (const id of ['f1', 'f2']) {
    const ev = await jugar({ primero: id });
    assert.deepEqual(primeros(ev), Array(5).fill(id));
    assert.equal(ev.find(e => e.tipo === 'inicio').config.primero, id);
  }
  assert.equal((await jugar()).find(e => e.tipo === 'inicio').config.primero, null);
  await assert.rejects(jugar({ primero: 'f3' }), { codigo: 'argumento_invalido' });
});

test('orquestador llanura: muestreoAnios=1 registra un evento anio por cada anio avanzado (por omision cada 10)', async () => {
  const normal = (await jugar()).filter(e => e.tipo === 'anio').length;
  const fino = await jugar({ muestreoAnios: 1 });
  const anios = fino.filter(e => e.tipo === 'anio').map(e => e.anio);
  assert.ok(anios.length > normal * 3, `${anios.length} vs ${normal}`);
  assert.equal(fino.find(e => e.tipo === 'inicio').config.muestreo_anios, 1);
  await assert.rejects(jugar({ muestreoAnios: 0 }), { codigo: 'argumento_invalido' });
});
