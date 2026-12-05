import { tmpdir } from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { performance } from 'node:perf_hooks';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { leerSav, parsearClausewitz, extraerGamestate } from '../../stellaris/lector-sav.js';

function zip(texto, metodo = 8) {
  const bytes = Buffer.from(texto), datos = metodo === 8 ? deflateRawSync(bytes) : bytes, nombre = Buffer.from('gamestate');
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  crc = (crc ^ 0xffffffff) >>> 0;
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt16LE(metodo, 8);
  local.writeUInt32LE(crc, 14); local.writeUInt32LE(datos.length, 18); local.writeUInt32LE(bytes.length, 22); local.writeUInt16LE(nombre.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(metodo, 10);
  central.writeUInt32LE(crc, 16); central.writeUInt32LE(datos.length, 20); central.writeUInt32LE(bytes.length, 24); central.writeUInt16LE(nombre.length, 28);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50); fin.writeUInt16LE(1, 8); fin.writeUInt16LE(1, 10);
  fin.writeUInt32LE(central.length + nombre.length, 12); fin.writeUInt32LE(local.length + nombre.length + datos.length, 16);
  return Buffer.concat([local, nombre, datos, central, nombre, fin]);
}
const imperio = `0={ name="Unión #1" victory_score=123.5 victory_rank=2 military_power=500 economy_power=42
 tech_power=21 fleet_size=12 empire_size=80 variables={ variable={ key="ia_asiento" value=1 } }
 ships={ 7={ name="Nave" } } }
 4={ victory_rank=1 variables={ ia_asiento=3 } }
 9=none`;
const texto = 'date="2203.07.01" galaxy={ template="tiny" num_empires=3 valores={ 1 2 "tres" } } country={' + imperio + '}';
test('parser Clausewitz: listas, comentarios, anidación, comillas y claves repetidas', () => {
  const r = parsearClausewitz('# comentario\na={ "hola mundo" 2 -3.5 } x={ k="a\\\"b" k=2 } fecha=2203.7.1');
  assert.deepEqual(r.a, ['hola mundo', 2, -3.5]);
  assert.deepEqual(r.x.k, ['a"b', 2]);
  assert.equal(r.fecha, '2203.7.1');
  for (const s of ['a={', 'a="sin cierre', 'a=}', 'a={b=1}}']) assert.throws(() => parsearClausewitz(s), /Clausewitz/);
});
test('extrae cifras y asientos de un SAV comprimido generado en la prueba', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 's1-prueba-sav-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const archivo = path.join(dir, 'muestra.sav');
  await writeFile(archivo, zip(texto));
  const r = await leerSav(archivo);
  assert.equal(r.fecha, '2203.07.01');
  assert.equal(r.galaxy.template, 'tiny');
  assert.equal(r.galaxy.num_empires, 3);
  assert.deepEqual(r.imperios[0], { id: '0', victory_score: 123.5, victory_rank: 2, military_power: 500, economy_power: 42, tech_power: 21, fleet_size: 12, empire_size: 80, ia_asiento: 1 });
  assert.equal(r.imperios[1].ia_asiento, 3);
  assert.equal(r.imperios[1].victory_score, null);
  assert.equal(r.imperios.length, 2);
});
test('ZIP almacenado y variables con flag; sin asiento se informa null', async () => {
  const r = await leerSav(zip('date=2200.1.1 country={ 1={ variables={ variable={ flag=ia_asiento value=2 } } } 2={} }', 0));
  assert.equal(r.imperios[0].ia_asiento, 2);
  assert.equal(r.imperios[1].ia_asiento, null);
});
test('rechaza ZIP truncado, compresión ajena y CRC alterado', () => {
  assert.throws(() => extraerGamestate(Buffer.from('no ZIP')), /SAV/);
  const original = zip(texto, 0);
  assert.throws(() => extraerGamestate(original.subarray(0, original.length - 2)), /SAV/);
  const corrupto = Buffer.from(original);
  corrupto[39] ^= 1;
  assert.throws(() => extraerGamestate(corrupto), /CRC/);
  const metodo = Buffer.from(original);
  const p = metodo.readUInt32LE(metodo.length - 6);
  metodo.writeUInt16LE(99, p + 10);
  assert.throws(() => extraerGamestate(metodo), /compresión/);
});
test('SAV de unos 6 MiB: extracción selectiva en pocos segundos', async t => {
  const grande = 'date=2250.1.1 galaxy={num_empires=3} ships={' +
    ' 1={name="Relleno" position={x=1 y=2} flags={a=1 b=2}}'.repeat(125000) +
    '} country={' + imperio + '}';
  const comprimido = zip(grande);
  const inicio = performance.now(), memoria = process.memoryUsage().rss;
  const r = await leerSav(comprimido);
  const ms = performance.now() - inicio;
  t.diagnostic(JSON.stringify({ bytes: Buffer.byteLength(grande), ms: Math.round(ms), aumento_rss_MiB: Math.round((process.memoryUsage().rss - memoria) / 1048576) }));
  assert.equal(r.imperios[0].victory_score, 123.5);
  assert.ok(ms < 5000, 'El guardado debe leerse en menos de cinco segundos');
});
