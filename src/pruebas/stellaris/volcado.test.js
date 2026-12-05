import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, writeFile, appendFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { leerLog } from '../../stellaris/lector-log.js';
import { EFECTO_VOLCADO } from '../../stellaris/ordenes.js';
import { parsearClausewitz } from '../../stellaris/lector-sav.js';
const linea = t => '[2205.1.1] Log effect, file: events/ia_puente_eventos.txt line: 1. ' + t + '\n';
const fila = (n, guerra, tregua) => 'IA_ESTADO asiento=' + n + ' planetas=2 tamano=30 naval=10 energia=200 minerales=300 aleaciones=20 energia_mes=2 guerra=' + guerra + ' tregua=' + tregua;
async function archivoTemporal(t) {
  const dir = await mkdtemp(path.resolve('src/pruebas/stellaris/.s2a-log-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return path.join(dir, 'game.log');
}

test('volcado ampliado: guerra múltiple, tregua, vacío y cursor entre líneas completas', async t => {
  const archivo = await archivoTemporal(t);
  await writeFile(archivo, linea('IA_VOLCADO_INICIO fecha=2205.1.1') + linea(fila(1, '2,3', '-')));
  let c = await leerLog(archivo);
  assert.equal(c.volcados.length, 0);
  await appendFile(archivo, linea(fila(2, '1', '3')) + linea(fila(3, '1', '2')) + linea('IA_VOLCADO_FIN'));
  c = await leerLog(archivo, c);
  assert.equal(c.volcados.length, 1);
  assert.deepEqual(c.volcados[0].filas.map(f => [f.guerra, f.tregua]), [[[2, 3], []], [[1], [3]], [[1], [2]]]);
});

test('máscaras del mod: m5 = asientos 1 y 3, m0 = ninguno; una máscara con el propio asiento invalida el bloque', async t => {
  const archivo = await archivoTemporal(t);
  await writeFile(archivo, linea('IA_VOLCADO_INICIO fecha=2205.1.1') + linea(fila(2, 'm5', 'm0')) + linea(fila(1, 'm2', 'm4')) + linea(fila(3, 'm0', 'm1.000')) + linea('IA_VOLCADO_FIN'));
  const c = await leerLog(archivo);
  assert.deepEqual(c.volcados[0].filas.map(f => [f.asiento, f.guerra, f.tregua]), [[2, [1, 3], []], [1, [2], [3]], [3, [], [1]]]);
  for (const invalida of ['m1', 'm8', 'm', 'm-1']) {
    await writeFile(archivo, linea('IA_VOLCADO_INICIO') + linea(fila(1, invalida, 'm0')) + linea('IA_VOLCADO_FIN'));
    assert.equal((await leerLog(archivo)).volcados.length, 0, invalida);
  }
});

test('relaciones malformadas, duplicados y el propio asiento invalidan el bloque', async t => {
  const archivo = await archivoTemporal(t);
  for (const invalida of ['0', '4', '2,2', '1', '2,', 'x', '2.000']) {
    await writeFile(archivo, linea('IA_VOLCADO_INICIO') + linea(fila(1, invalida, '-')) + linea('IA_VOLCADO_FIN'));
    assert.equal((await leerLog(archivo)).volcados.length, 0, invalida);
  }
  await writeFile(archivo, linea('IA_VOLCADO_INICIO') + linea(fila(1, '-', '-').replace(' tregua=-', '')) + linea('IA_VOLCADO_FIN'));
  assert.equal((await leerLog(archivo)).volcados.length, 0);
});

test('el árbol del efecto por run y del evento es idéntico; guerra/tregua van como máscaras y el comando cabe en la consola', async () => {
  const texto = await readFile('stellaris-puente/mod/iapuente/events/ia_puente_eventos.txt', 'utf8');
  const eventos = parsearClausewitz(texto).event;
  const evento = eventos.find(e => e.id === 'ia_puente.1').immediate;
  assert.deepEqual(parsearClausewitz(EFECTO_VOLCADO), evento);
  assert.ok(!EFECTO_VOLCADO.includes('fire_on_action'));
  assert.ok(!EFECTO_VOLCADO.includes('scripted_effect'));
  // Probado en vivo 23-11: con 64 casos explícitos (~26 800 caracteres) la consola respondió «Unknown command».
  assert.ok(EFECTO_VOLCADO.length < 8000, 'largo ' + EFECTO_VOLCADO.length);
  const bloques = evento.every_playable_country;
  const cuerpo = bloques.find(b => typeof b.log === 'string' && b.log.startsWith('IA_ESTADO'));
  assert.match(cuerpo.limit.OR.has_country_flag.join(' '), /ia_asiento_1 ia_asiento_2 ia_asiento_3/);
  assert.match(cuerpo.log, / guerra=m\[This\.ia_guerra\] tregua=m\[This\.ia_tregua\] n=\[This\.ia_volcado_n\]$/);
  assert.ok(bloques.some(b => typeof b.log === 'string' && b.log.startsWith('IA_EXTRA ')));
  // Probado en vivo 23-11: el juego descarta un log idéntico en la misma fecha; el contador n= hace única cada línea.
  assert.ok(bloques.some(b => b.change_variable?.which === 'ia_volcado_n'));
  const aleatorios = [evento.random_playable_country].flat().map(b => b.log);
  assert.deepEqual(aleatorios, ['IA_VOLCADO_INICIO fecha=[GetDate] n=[This.ia_volcado_n]', 'IA_VOLCADO_FIN n=[This.ia_volcado_n]']);
  const asignacion = eventos.find(e => e.id === 'ia_puente.2').immediate;
  const fijos = asignacion.every_playable_country[0].if;
  assert.deepEqual(fijos.map(x => x.limit.capital_scope.solar_system.has_star_flag), ['ia_casa_1', 'ia_casa_2', 'ia_casa_3']);
  assert.deepEqual(fijos.map(x => x.set_variable.value), [1, 2, 3]);
  const respaldo = asignacion.every_playable_country[1];
  assert.match(respaldo.if.log, /IA_ASIENTO_RESPALDO/);
  assert.equal(respaldo.if.limit.NOT.exists, 'event_target:ia_s1');
  assert.equal(respaldo.else_if[0].limit.NOT.exists, 'event_target:ia_s2');
  assert.equal(respaldo.else_if[1].limit.NOT.exists, 'event_target:ia_s3');
});
