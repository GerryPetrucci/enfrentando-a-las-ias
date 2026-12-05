import { tmpdir } from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, appendFile, rm, rename } from 'node:fs/promises';
import path from 'node:path';
import { leerLog, crearLectorLog } from '../../stellaris/lector-log.js';

const prefijo = '[22:01:03][effect_impl.cpp:123] [2203.7.1] Log effect, file: events/ia_puente_eventos.txt line: 1. ';
const linea = texto => prefijo + texto + '\r\n';
const fila = 'IA_ESTADO asiento=1.000 planetas=3 tamano=42.5 naval=10 energia=-2 minerales=300 aleaciones=20 energia_mes=-1.25';
async function muestra(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 's1-prueba-log-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return path.join(dir, 'game.log');
}
test('reconstruye volcado y UTF-8 partidos en varias lecturas con cursor en bytes', async t => {
  const archivo = await muestra(t);
  const asiento = Buffer.from(linea('IA_ASIENTO n=1 pais=Unión Estelar'));
  const corte = asiento.indexOf(Buffer.from('ó')) + 1;
  await writeFile(archivo, asiento.subarray(0, corte));
  let c = await leerLog(archivo);
  assert.equal(c.asientos.length, 0);
  await appendFile(archivo, Buffer.concat([asiento.subarray(corte), Buffer.from(linea('IA_VOLCADO_INICIO fecha=2203.7.1') + prefijo + fila.slice(0, 40))]));
  c = await leerLog(archivo, c);
  assert.equal(c.asientos[0].pais, 'Unión Estelar');
  assert.equal(c.volcados.length, 0);
  await appendFile(archivo, fila.slice(40) + '\r\n' + linea('IA_VOLCADO_FIN') + linea('IA_DEC A_EN_GUERRA=si'));
  c = await leerLog(archivo, c);
  assert.deepEqual(c.volcados, [{ fecha: '2203.7.1', filas: [{ asiento: 1, planetas: 3, tamano: 42.5, naval: 10, energia: -2, minerales: 300, aleaciones: 20, energia_mes: -1.25 }] }]);
  assert.equal(c.decisiones[0].campos.A_EN_GUERRA, 'si');
  assert.equal((await leerLog(archivo, c)).volcados.length, 0);
  assert.equal(c.desplazamiento, Buffer.byteLength(asiento.toString() + linea('IA_VOLCADO_INICIO fecha=2203.7.1') + linea(fila) + linea('IA_VOLCADO_FIN') + linea('IA_DEC A_EN_GUERRA=si')));
});
test('tolera inicio perdido, descarta volcados incompletos y filas inválidas o duplicadas', async t => {
  const archivo = await muestra(t);
  await writeFile(archivo, linea('IA_VOLCADO_FIN') + linea('IA_VOLCADO_INICIO') + linea(fila) +
    linea('IA_VOLCADO_INICIO') + linea(fila) + linea(fila) + linea('IA_VOLCADO_FIN') +
    linea('IA_VOLCADO_INICIO') + linea('IA_ESTADO asiento=2 energia=NaN') + linea('IA_VOLCADO_FIN') +
    'eco effect = { log = "IA_VOLCADO_INICIO" }\n' +
    linea('IA_VOLCADO_INICIO') + linea(fila) + linea('IA_VOLCADO_FIN'));
  const r = await leerLog(archivo);
  assert.equal(r.volcados.length, 1);
  assert.equal(r.volcados[0].fecha, '2203.7.1');
});
test('detecta truncado y rotación sin mezclar la partida anterior', async t => {
  const archivo = await muestra(t), leer = crearLectorLog(archivo);
  await writeFile(archivo, linea('IA_VOLCADO_INICIO') + linea(fila));
  await leer();
  await writeFile(archivo, linea('IA_VOLCADO_FIN'));
  assert.equal((await leer()).reiniciado, true);
  await rename(archivo, archivo + '.viejo');
  await writeFile(archivo, linea('IA_VOLCADO_INICIO') + linea(fila) + linea('IA_VOLCADO_FIN'));
  const r = await leer();
  assert.equal(r.reiniciado, true);
  assert.equal(r.volcados.length, 1);
});
test('acepta desplazamiento en bytes y rechaza cursores inválidos', async t => {
  const archivo = await muestra(t);
  await writeFile(archivo, 'ruido\n' + linea('IA_DEC B_EN_GUERRA=si'));
  assert.equal((await leerLog(archivo, 6)).decisiones.length, 1);
  await assert.rejects(leerLog(archivo, -1), /Desplazamiento/);
});
