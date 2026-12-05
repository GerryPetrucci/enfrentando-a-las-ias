import { tmpdir } from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm, readdir } from 'node:fs/promises';
import path from 'node:path';
import { instalarMod } from '../../../stellaris-puente/instalar-mod.mjs';

async function carpeta(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 's1-prueba-instalar-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
test('simular no crea archivos ni carpetas', async t => {
  const dir = await carpeta(t);
  const plan = await instalarMod({ documentos: dir, simular: true });
  assert.equal(plan.escrituras.length, 2);
  assert.match(plan.escrituras[0].contenido, /supported_version="v4\.6\.\*"/);
  assert.deepEqual(await readdir(dir), []);
});
test('instala con path absoluto y conserva otros mods, opciones y orden; es idempotente', async t => {
  const dir = await carpeta(t);
  await writeFile(path.join(dir, 'dlc_load.json'), JSON.stringify({ enabled_mods: ['mod/otro.mod'], disabled_dlcs: ['dlc_x'], otra: 7 }));
  await instalarMod({ documentos: dir });
  await instalarMod({ documentos: dir });
  const r = JSON.parse(await readFile(path.join(dir, 'dlc_load.json'), 'utf8'));
  assert.deepEqual(r, { enabled_mods: ['mod/otro.mod', 'mod/iapuente.mod'], disabled_dlcs: ['dlc_x'], otra: 7 });
  const descriptor = await readFile(path.join(dir, 'mod/iapuente.mod'), 'utf8');
  assert.ok(path.isAbsolute(descriptor.match(/path="([^"]+)"/)[1]));
  assert.match(descriptor, /stellaris-puente\/mod\/iapuente/);
});
test('configuración inválida aborta sin sobreescribir', async t => {
  const dir = await carpeta(t), archivo = path.join(dir, 'dlc_load.json');
  for (const texto of ['{', 'null', '[]', '{"enabled_mods":"otro"}']) {
    await writeFile(archivo, texto);
    await assert.rejects(instalarMod({ documentos: dir }));
    assert.equal(await readFile(archivo, 'utf8'), texto);
    assert.deepEqual(await readdir(dir), ['dlc_load.json']);
  }
});
