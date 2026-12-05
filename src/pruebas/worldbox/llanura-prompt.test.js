import test from 'node:test';
import assert from 'node:assert/strict';
import { CATALOGO_ERA, PESOS_ERA, INTERVENCION } from '../../worldbox/era/reglas-era.js';
import { resolverPartidaLlanura } from '../../worldbox/llanura/reglas-llanura.js';
import { construirSistemaLlanura, construirUsuarioLlanura, construirPromptLlanura } from '../../worldbox/llanura/prompt-llanura.js';
import { construirSistemaEra } from '../../worldbox/era/prompt-era.js';
import { resolverPartida } from '../../worldbox/era/reglas-era.js';

const P = resolverPartidaLlanura();
const S = construirSistemaLlanura(P);
const tokens = t => t.length / 3.5;

test('versiones y cantidad de rivales en el encabezado y el texto', () => {
  assert.ok(S.startsWith('prompt_version=llanura-1.1; rules_version=llanura-1.0'));
  assert.match(S, /1 rival\b/);
});

test('calendario con todos los anos y 6 llamadas', () => {
  for (const a of [50, 150, 250, 500, 501, 503, 650]) assert.match(S, new RegExp(`Año ${a}:`), `año ${a}`);
  assert.match(S, /6 llamadas/);
});

test('describe el muro de 2 casillas, la franja neutral de 16 y el terreno llano', () => {
  assert.match(S, /MURO de 2 casillas/); assert.match(S, /franja neutral de 16 casillas/); assert.match(S, /vigilante/i); assert.match(S, /llano/i);
});

test('explica puntaje con los pesos, victoria del ultimo vivo y clasificacion por eliminacion', () => {
  for (const peso of [PESOS_ERA.poblacion, PESOS_ERA.territorio, PESOS_ERA.ciudades, PESOS_ERA.edificios, PESOS_ERA.ejercito]) assert.ok(S.includes(String(peso).replace('.', ',')), `peso ${peso}`);
  assert.match(S, /ÚLTIMA civilización viva/); assert.match(S, /orden inverso de eliminación/); assert.match(S, /puesto/);
});

test('elección inicial con ejemplo de valores inventados y aviso de no copiarlos', () => {
  assert.match(S, /"action":"elegir_inicio"/); assert.match(S, /no los copies/);
  assert.match(S, /reasoning_summary/);
});

test('no hay rasgos: la palabra solo aparece en la frase que dice que no existen', () => {
  const apariciones = S.match(/[^.\n]*rasgo[^.\n]*/gi) ?? [];
  assert.equal(apariciones.length, 1, apariciones.join(' | '));
  assert.match(apariciones[0], /no (tiene|hay|existen)/i);
  assert.ok(!/rasgo_extra|elegir_rasgos/.test(S));
});

test('determinista: el sistema es identico llamada tras llamada y para cualquier par de rivales', () => {
  assert.equal(construirSistemaLlanura(P), S);
  const a = construirPromptLlanura(P, { llamada: { tipo: 'eleccion', numero: 1 }, anio: 1, rivales: [{ id: 'f2' }], tu: { id: 'f1' } });
  const b = construirPromptLlanura(P, { llamada: { tipo: 'intervencion', numero: 3 }, anio: 150, rivales: [{ id: 'otro-id' }], tu: { id: 'x' } });
  assert.equal(a.sistema, b.sistema); assert.equal(a.sistema, S);
  assert.equal(a.prompt_version, 'llanura-1.1'); assert.equal(a.rules_version, 'llanura-1.0');
});

test('mucho mas corto que el de era (menos de 6000 tokens estimados)', () => {
  assert.ok(tokens(S) < 6000, `${Math.round(tokens(S))} tokens`);
  assert.ok(S.length < construirSistemaEra(resolverPartida()).length / 2);
});

test('todo id de raza, bioma y mineral citado existe en el catalogo; el catalogo ofrecido aparece completo', () => {
  const ids = new Set([...CATALOGO_ERA.razas.map(r => r.id), ...CATALOGO_ERA.biomas.map(b => b.id), ...CATALOGO_ERA.minerales.map(m => m.id)]);
  for (const id of S.match(/\b(?:biome|mineral|civ)_[a-z_]+/g) ?? []) assert.ok(ids.has(id), id);
  for (const r of CATALOGO_ERA.razas.filter(x => x.ofrecible)) assert.ok(S.includes(r.id), r.id);
  for (const b of CATALOGO_ERA.biomas) assert.ok(S.includes(b.id), b.id);
  for (const m of CATALOGO_ERA.minerales) assert.ok(S.includes(m.id), m.id);
});

test('intervenciones: las cifras salen del motor y no se ofrecen acciones de rasgos ni maldecir/incendiar en el desarrollo', () => {
  assert.ok(S.includes(`${INTERVENCION.puntosAccion} puntos de acción`)); assert.ok(S.includes(`${INTERVENCION.topes.unidades}`));
  for (const a of ['crear_unidades', 'donar_recursos', 'bendecir', 'maldecir', 'incendiar', 'esperar']) assert.ok(S.includes(a), a);
  assert.match(S, /rivales/); assert.match(S, /objetivo/);
});

test('no habla de asientos ni de ids de facción', () => { assert.ok(!/asiento|\bf1\b|\bf2\b/.test(S)); });

test('usuario: JSON con llamada, anio, presupuesto, tu, rivales, observacion y correccion', () => {
  const u = JSON.parse(construirUsuarioLlanura({ llamada: { tipo: 'intervencion', numero: 2 }, anio: 50, presupuesto: { puntos_accion: 4 }, tu: { id: 'a' }, rivales: [{ id: 'b' }], observacion: { guerra_declarada: false } }));
  assert.deepEqual(Object.keys(u), ['llamada', 'anio', 'presupuesto', 'tu', 'rivales', 'observacion', 'correccion']);
  assert.equal(u.correccion, null); assert.deepEqual(u.rivales, [{ id: 'b' }]);
  const vacio = JSON.parse(construirUsuarioLlanura({ llamada: { tipo: 'eleccion', numero: 1 }, anio: 1 }));
  assert.deepEqual(vacio.rivales, []); assert.equal(vacio.tu, null); assert.equal(vacio.observacion, null);
});

test('el prompt describe las mitades según la orientación (horizontal por omisión: arriba y abajo)', () => {
  assert.match(S, /la de arriba y la de abajo/); assert.doesNotMatch(S, /izquierda y derecha/);
  const V = construirSistemaLlanura(resolverPartidaLlanura({ orientacion: 'vertical' }));
  assert.match(V, /izquierda y derecha/); assert.doesNotMatch(V, /la de arriba y la de abajo/);
});

test('llanura-1.1: el texto del bioma dice lo medido (el celestial da menos poblacion), ya no que no se pudo demostrar', () => {
  assert.doesNotMatch(S, /NO se pudo demostrar/);
  assert.match(S, /biome_celestial[^\n]*(menos población|la mitad)/);
  assert.match(S, /biome_infernal[^\n]*no dio ventaja/);
});
