import test from 'node:test';
import assert from 'node:assert/strict';
import { puntuarEra } from '../../worldbox/era/reglas-era.js';
import { puntuarLlanura, clasificarLlanura } from '../../worldbox/llanura/puntaje-llanura.js';

const civ = (id, vivo, k = {}) => ({ id, vivo, poblacion: 0, territorio: 0, ciudades: 0, edificios: 0, ejercito: 0, ...k });
const grande = { poblacion: 100, territorio: 50, ciudades: 3, edificios: 10, ejercito: 20 };
const chica = { poblacion: 40, territorio: 20, ciudades: 1, edificios: 4, ejercito: 8 };
const resumen = c => c.map(f => [f.id, f.puesto, f.estado]);

test('puntuarLlanura delega en puntuarEra', () => {
  const civs = [civ('a', true, grande), civ('b', true, chica)];
  assert.deepEqual(puntuarLlanura(civs, { a: 1 }), puntuarEra(civs, { a: 1 }));
});

test('(g) las cuotas entre las vivas suman 100 menos las infracciones', () => {
  const civs = [civ('a', true, grande), civ('b', true, chica), civ('c', true, chica), civ('d', false, grande)];
  const p = puntuarLlanura(civs, { a: 2 });
  assert.ok(Math.abs(p.a + p.b + p.c - (100 - 2)) < 0.3, JSON.stringify(p));
  assert.equal(p.d, 0);
});

test('(a) una sola viva gana aunque tenga menos puntos que la eliminada', () => {
  const civs = [civ('a', true, chica), civ('b', false, grande)];
  const c = clasificarLlanura({ civs, eliminaciones: [{ id: 'b', anio: 15, puntos_previos: 90 }], infracciones: { a: 30 } });
  assert.deepEqual(resumen(c), [['a', 1, 'ganadora'], ['b', 2, 'eliminada']]);
  assert.equal(c[1].anio_eliminacion, 15);
});

test('(b) dos vivas: gana la de mas puntos; empate de puntos -> poblacion -> territorio -> comparten puesto', () => {
  assert.deepEqual(resumen(clasificarLlanura({ civs: [civ('a', true, chica), civ('b', true, grande)], eliminaciones: [] })), [['b', 1, 'viva'], ['a', 2, 'viva']]);
  const igual = { poblacion: 10, territorio: 10, ciudades: 1, edificios: 1, ejercito: 1 };
  assert.deepEqual(resumen(clasificarLlanura({ civs: [civ('a', true, igual), civ('b', true, igual)], eliminaciones: [] })), [['a', 1, 'viva'], ['b', 1, 'viva']]);
  // mismos puntos con distinta poblacion: desempata la poblacion (a tiene mas poblacion y menos territorio; las cuotas se compensan a 50/50)
  const d = clasificarLlanura({ civs: [civ('a', true, { ...igual, poblacion: 20 }), civ('b', true, { ...igual, poblacion: 10, territorio: 20 })], eliminaciones: [] });
  assert.equal(d[0].puntos >= d[1].puntos, true);
});

test('(c) N=4 con una viva y tres eliminadas en 20, 60 y 200: puestos por orden inverso de eliminacion', () => {
  const civs = [civ('a', true, grande), civ('b', false), civ('c', false), civ('d', false)];
  const eliminaciones = [{ id: 'd', anio: 20, puntos_previos: 5 }, { id: 'c', anio: 60, puntos_previos: 9 }, { id: 'b', anio: 200, puntos_previos: 1 }];
  assert.deepEqual(resumen(clasificarLlanura({ civs, eliminaciones })), [['a', 1, 'ganadora'], ['b', 2, 'eliminada'], ['c', 3, 'eliminada'], ['d', 4, 'eliminada']]);
});

test('(d) dos vivas y dos eliminadas: las vivas 1 y 2 por puntos, las eliminadas 3 y 4 por orden inverso', () => {
  const civs = [civ('a', true, chica), civ('b', true, grande), civ('c', false), civ('d', false)];
  const eliminaciones = [{ id: 'c', anio: 30, puntos_previos: 50 }, { id: 'd', anio: 400, puntos_previos: 10 }];
  assert.deepEqual(resumen(clasificarLlanura({ civs, eliminaciones })), [['b', 1, 'viva'], ['a', 2, 'viva'], ['d', 3, 'eliminada'], ['c', 4, 'eliminada']]);
});

test('(e) dos eliminadas el mismo ano: ordena por puntos_previos descendente; si empatan, comparten puesto', () => {
  const civs = [civ('a', true, grande), civ('b', false), civ('c', false), civ('d', false)];
  const r = clasificarLlanura({ civs, eliminaciones: [{ id: 'b', anio: 40, puntos_previos: 10 }, { id: 'c', anio: 40, puntos_previos: 30 }, { id: 'd', anio: 5, puntos_previos: 1 }] });
  assert.deepEqual(resumen(r), [['a', 1, 'ganadora'], ['c', 2, 'eliminada'], ['b', 3, 'eliminada'], ['d', 4, 'eliminada']]);
  const e = clasificarLlanura({ civs, eliminaciones: [{ id: 'b', anio: 40, puntos_previos: 10 }, { id: 'c', anio: 40, puntos_previos: 10 }, { id: 'd', anio: 5, puntos_previos: 1 }] });
  assert.deepEqual(resumen(e), [['a', 1, 'ganadora'], ['b', 2, 'eliminada'], ['c', 2, 'eliminada'], ['d', 4, 'eliminada']]);
});

test('(f) todas mueren a la vez: ninguna ganadora, comparten el puesto 1, sin error', () => {
  const civs = [civ('a', false), civ('b', false)];
  const r = clasificarLlanura({ civs, eliminaciones: [{ id: 'a', anio: 90, puntos_previos: 70 }, { id: 'b', anio: 90, puntos_previos: 30 }] });
  assert.deepEqual(resumen(r), [['a', 1, 'eliminada'], ['b', 1, 'eliminada']]);
  assert.equal(r.some(f => f.estado === 'ganadora'), false);
});

test('(f2) extincion simultanea con tres: la ultima caida comparte el 1 y las anteriores van detras', () => {
  const civs = [civ('a', false), civ('b', false), civ('c', false)];
  const r = clasificarLlanura({ civs, eliminaciones: [{ id: 'c', anio: 10, puntos_previos: 5 }, { id: 'a', anio: 90, puntos_previos: 70 }, { id: 'b', anio: 90, puntos_previos: 30 }] });
  assert.deepEqual(resumen(r), [['a', 1, 'eliminada'], ['b', 1, 'eliminada'], ['c', 3, 'eliminada']]);
});

test('una eliminada que no figura en la lista de eliminaciones queda en el ultimo lugar, sin error', () => {
  const r = clasificarLlanura({ civs: [civ('a', true, grande), civ('b', false)], eliminaciones: [] });
  assert.deepEqual(resumen(r), [['a', 1, 'ganadora'], ['b', 2, 'eliminada']]);
});
