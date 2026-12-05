import test from 'node:test';
import assert from 'node:assert/strict';
import { crearArchivoOrdenes, validarOrden } from '../../stellaris/ordenes.js';

test('órdenes de control y guerra producen únicamente comandos permitidos', () => {
  const texto = crearArchivoOrdenes([
    { accion: 'pausar' }, { accion: 'velocidad', parametros: { n: 5 } },
    { accion: 'volcar' }, { accion: 'declarar_guerra', parametros: { atacante: 1, objetivo: 3 } }, { accion: 'reanudar' },
  ]);
  assert.match(texto, /^game_paused true\ngame_speed 5\neffect = /);
  assert.match(texto, /has_country_flag = ia_asiento_3/);
  assert.match(texto, /has_country_flag = ia_asiento_1/);
  assert.match(texto, /save_global_event_target_as = ia_objetivo/);
  assert.match(texto, /attacker_war_goal = wg_conquest/);
  assert.ok(texto.endsWith('game_paused false'));
  assert.equal(texto.split('\n').length, 5);
});

test('se rechazan órdenes, campos e interpolaciones ajenas incluso en un lote válido', () => {
  for (const orden of [
    null, [], {}, { accion: 'run' }, { accion: 'constructor' }, { accion: '__proto__' },
    { accion: 'pausar\nobserve' }, { accion: 'pausar', texto: 'observe' },
    { accion: 'pausar', parametros: { texto: 'observe' } },
    { accion: 'volcar', parametros: [] },
    { accion: 'declarar_guerra', parametros: { atacante: '1 } log=x', objetivo: 2 } },
  ]) assert.throws(() => crearArchivoOrdenes([{ accion: 'pausar' }, orden]));
  assert.throws(() => crearArchivoOrdenes([]));
});

test('asientos enteros 1-3 distintos; velocidad entera 1-5', () => {
  for (const n of [0, 4, -1, 1.5, NaN, Infinity, '1', null, undefined]) {
    assert.throws(() => validarOrden({ accion: 'declarar_guerra', parametros: { atacante: n, objetivo: 2 } }));
    assert.throws(() => validarOrden({ accion: 'declarar_guerra', parametros: { atacante: 2, objetivo: n } }));
  }
  assert.throws(() => validarOrden({ accion: 'declarar_guerra', parametros: { atacante: 2, objetivo: 2 } }));
  for (const n of [0, 6, 1.2, '5', null]) assert.throws(() => validarOrden({ accion: 'velocidad', parametros: { n } }));
  for (let n = 1; n <= 5; n++) assert.equal(crearArchivoOrdenes([{ accion: 'velocidad', parametros: { n } }]), 'game_speed ' + n);
});

test('el volcado por run es el mismo texto que el evento anual del mod', async () => {
  const { readFile } = await import('node:fs/promises');
  const { EFECTO_VOLCADO } = await import('../../stellaris/ordenes.js');
  const evento = await readFile(new URL('../../../stellaris-puente/mod/iapuente/events/ia_puente_eventos.txt', import.meta.url), 'utf8');
  const plano = evento.split(/\r?\n/).filter(l => !l.trim().startsWith('#')).join(' ').split(/\s+/).join(' ');
  assert.ok(plano.includes(EFECTO_VOLCADO), 'EFECTO_VOLCADO debe coincidir con ia_puente.1');
});

test('cada decreto comprueba su efecto en la misma línea y escribe aplicada o no_aplicada', () => {
  const casos = [
    [{ accion: 'postura', parametros: { asiento: 1, tipo: 'paz' } }, 'has_ai_personality = peaceful_traders'],
    [{ accion: 'edicto', parametros: { asiento: 2, clave: 'flota' } }, 'has_edict = fleet_supremacy'],
    [{ accion: 'politica', parametros: { asiento: 3, grupo: 'guerra', opcion: 'liberacion' } }, 'has_policy_flag = liberation_wars'],
    [{ accion: 'politica', parametros: { asiento: 3, grupo: 'economia', opcion: 'equilibrada' } }, 'NOT = { has_policy_flag = economic_policy_military }'],
    [{ accion: 'declarar_guerra', parametros: { atacante: 1, objetivo: 2 } }, 'is_at_war_with = event_target:ia_objetivo'],
    [{ accion: 'firmar_paz', parametros: { asiento: 1, objetivo: 2 } }, 'has_truce = event_target:ia_objetivo'],
  ];
  for (const [orden, comprobacion] of casos) {
    const linea = crearArchivoOrdenes([orden]);
    assert.ok(linea.includes(comprobacion), comprobacion);
    assert.ok(linea.includes('estado=aplicada') && linea.includes('estado=no_aplicada'));
    assert.ok(!linea.includes('estado=solicitada'));
  }
});
