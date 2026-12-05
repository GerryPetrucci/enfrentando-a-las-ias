import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { crearEscenario, generarEscenario, generarInicializadores } from '../../stellaris/escenario.js';
import { prepararMod, generarMod, MOD_REPO } from '../../stellaris/generar-mod.mjs';
import { DISENO_POR_OMISION } from '../../stellaris/diseno-imperio.js';
import { parsearClausewitz } from '../../stellaris/lector-sav.js';
const ejecutar = promisify(execFile);
const entradas = () => [1, 2, 3].map(n => ({ modelo: 'Modelo ' + n, diseno: structuredClone(DISENO_POR_OMISION) }));
const arista = (a, b) => [a, b].sort((x, y) => x - y).join(',');

test('48 sistemas distintos, grafo conectado y rotación preserva grados, coordenadas y distancias desde cada natal', () => {
  const { sistemas: s, hiperlaneas: h } = crearEscenario();
  assert.equal(s.length, 48);
  assert.equal(h.length, 75);
  assert.equal(new Set(s.map(p => p.x + ',' + p.y)).size, 48);
  assert.deepEqual(s.filter(p => p.natal).map(p => p.natal), [1, 2, 3]);
  const aristas = new Set(h.map(([a, b]) => arista(a, b)));
  assert.equal(aristas.size, h.length);
  const vecinos = s.map(() => []);
  for (const [a, b] of h) { assert.notEqual(a, b); vecinos[a].push(b); vecinos[b].push(a); assert.ok(aristas.has(arista((a + 16) % 48, (b + 16) % 48))); }
  for (const p of s) {
    const q = s[(p.id + 16) % 48], t = 2 * Math.PI / 3;
    assert.ok(Math.abs(q.x - (p.x * Math.cos(t) - p.y * Math.sin(t))) < 2e-9);
    assert.ok(Math.abs(q.y - (p.x * Math.sin(t) + p.y * Math.cos(t))) < 2e-9);
    assert.equal(vecinos[p.id].length, vecinos[q.id].length);
  }
  const distancia = (a, b) => Math.hypot(s[a].x - s[b].x, s[a].y - s[b].y);
  const distancias = raiz => {
    const d = s.map(() => Infinity), usados = new Set(); d[raiz] = 0;
    while (usados.size < 48) {
      const u = s.filter(p => !usados.has(p.id)).sort((a, b) => d[a.id] - d[b.id])[0].id;
      assert.ok(Number.isFinite(d[u])); usados.add(u);
      for (const v of vecinos[u]) d[v] = Math.min(d[v], d[u] + distancia(u, v));
    }
    return d;
  };
  const raices = s.filter(p => p.natal), d = raices.map(p => distancias(p.id));
  for (let k = 0; k < 3; k++) for (let i = 0; i < 48; i++) {
    assert.ok(Math.abs(distancia(raices[k].id, i) - distancia(raices[(k + 1) % 3].id, (i + 16) % 48)) < 3e-9);
    assert.ok(Math.abs(d[k][i] - d[(k + 1) % 3][(i + 16) % 48]) < 1e-7);
  }
});

test('escenario generado conserva grafo y extras en cero; inicializadores natales iguales salvo bandera', () => {
  const escenario = parsearClausewitz(generarEscenario()).static_galaxy_scenario;
  assert.equal(escenario.system.length, 48);
  assert.equal(escenario.add_hyperlane.length, 75);
  // Imperios IA: 2 + el del operador = 3 (probado en vivo 23-11: con 3 IA aparece un cuarto imperio).
  assert.equal(escenario.num_empires.min, 2); assert.equal(escenario.num_empires.max, 2);
  for (const k of ['fallen_empire_default', 'fallen_empire_max', 'marauder_empire_default', 'marauder_empire_max', 'nomad_empire_default', 'nomad_empire_max', 'advanced_empire_default', 'primitive_odds', 'crisis_strength']) assert.equal(escenario[k], 0);
  assert.equal(escenario.random_hyperlanes, 'no');
  assert.deepEqual(escenario.system.filter(s => s.spawn_design).map(s => s.spawn_design), ['ia_modelo_1', 'ia_modelo_2', 'ia_modelo_3']);
  const init = parsearClausewitz(generarInicializadores());
  for (const n of [1, 2, 3]) {
    const p = init['ia_casa_' + n + '_init'];
    assert.ok(p.flags.includes('ia_casa_' + n));
    assert.equal(p.init_effect.set_star_flag, 'ia_casa_' + n);
    assert.ok(!('neighbor_system' in p));
    assert.equal(p.planet.find(p => p.home_planet === 'yes').size, 20);
  }
  assert.equal(JSON.stringify(init.ia_casa_1_init).replaceAll('ia_casa_1', 'casa').replaceAll('ia_modelo_1', 'modelo'), JSON.stringify(init.ia_casa_2_init).replaceAll('ia_casa_2', 'casa').replaceAll('ia_modelo_2', 'modelo'));
  assert.equal(JSON.stringify(init.ia_casa_1_init).replaceAll('ia_casa_1', 'casa').replaceAll('ia_modelo_1', 'modelo'), JSON.stringify(init.ia_casa_3_init).replaceAll('ia_casa_3', 'casa').replaceAll('ia_modelo_3', 'modelo'));
});

test('generador idempotente, valida tres diseños antes de escribir y simulación CLI no modifica el mod', async t => {
  const e = entradas(), a = prepararMod(e);
  assert.deepEqual(a, prepararMod(e));
  // Los archivos que dependen de los diseños de cada partida no se versionan: en una copia limpia aún no existen (null).
  const leerSiExiste = k => readFile(path.join(MOD_REPO, k)).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
  const actuales = await Promise.all(Object.keys(a).map(leerSiExiste));
  assert.deepEqual(await generarMod(e, { simular: true }), a);
  assert.throws(() => prepararMod(e.slice(1)), /exactamente 3/);
  e[2].diseno.nombre = 'X';
  await assert.rejects(generarMod(e), /Asiento 3: Nombre inválido/);
  const dir = await mkdtemp(path.resolve('src/pruebas/stellaris/.s2a-cli-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const archivo = path.join(dir, 'disenos.json');
  await writeFile(archivo, JSON.stringify(entradas()));
  const r = await ejecutar(process.execPath, ['src/stellaris/generar-mod.mjs', '--archivo=' + archivo, '--simular'], { windowsHide: true });
  assert.deepEqual(JSON.parse(r.stdout).archivos, a);
  for (let i = 0; i < actuales.length; i++) assert.deepEqual(await leerSiExiste(Object.keys(a)[i]), actuales[i]);
  await assert.rejects(ejecutar(process.execPath, ['src/stellaris/generar-mod.mjs', '--archivo=' + archivo, '--destino=C:/otro'], { windowsHide: true }), /Uso:/);
});
