// Las tarjetas estaticas de WorldBox llanura salen del reglamento y del catalogo reales, caben en la zona segura y no leen «jugador N».
//
//   node --test src/pruebas/worldbox-tarjetas.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { modeloTarjetasEstaticas, renderizarTarjeta } from '../../herramientas/worldbox-tarjetas.mjs';
import { servirWeb } from '../../herramientas/gancho-imagen.mjs';
import { buscarChrome } from '../../herramientas/capturar-escena.mjs';
import { TARJETAS_ESTATICAS, FORMATOS_TARJETA, htmlDeTarjeta, medidasDeTarjeta, direccionDeTarjeta, nombreDeTarjeta } from '../../web/casino/worldbox-tarjetas.js';
import { razasOfrecidas } from '../worldbox/era/reglas-era.js';
import { CATALOGO_ERA } from '../worldbox/llanura/reglas-llanura.js';

const modelo = modeloTarjetasEstaticas();

test('el modelo sale de las cifras reales del reglamento llanura-1.0', () => {
  assert.equal(modelo.reglas.rules_version, 'llanura-1.0');
  assert.equal(modelo.decisiones, 6);
  assert.deepEqual(modelo.calendario.map((h) => h.anio), [1, 50, 150, 250, 500, 501, 503, 650]);
  assert.equal(modelo.anioMuro, 500);
  assert.equal(modelo.mapa.orientacion, 'horizontal');
  assert.equal(modelo.mapa.regiones, 2);
  assert.equal(modelo.presupuesto, 4);
  assert.equal(modelo.razas.length, razasOfrecidas(CATALOGO_ERA).length);
  assert.equal(modelo.minerales.length, CATALOGO_ERA.minerales.length);
  assert.equal(modelo.biomas.length, CATALOGO_ERA.biomas.length);
});

test('las acciones: maldecir e incendiar solo en guerra; crear unidades cuesta 2; la intervencion da 4 puntos y 3 acciones', () => {
  const por = Object.fromEntries(modelo.intervencion.acciones.map((a) => [a.id, a]));
  assert.equal(por.crear_unidades.puntos, 2);
  assert.equal(por.donar_recursos.puntos, 1);
  assert.equal(por.maldecir.guerra, true);
  assert.equal(por.incendiar.guerra, true);
  assert.equal(por.bendecir.guerra, false);
  assert.equal(modelo.intervencion.puntos, 4);
  assert.equal(modelo.intervencion.maxAcciones, 3);
  assert.ok(!('rasgo_extra' in por), 'llanura no tiene rasgos');
});

test('el puntaje suma 1 y el calendario marca el muro y el limite', () => {
  assert.ok(Math.abs(modelo.puntaje.reduce((s, p) => s + p.peso, 0) - 1) < 1e-9);
  assert.equal(modelo.calendario.find((h) => h.anio === 500).clase, 'muro-cae');
  assert.equal(modelo.calendario.at(-1).clase, 'limite');
});

test('cada tarjeta se dibuja en los dos formatos, con marca y aviso, sin «jugador N»', () => {
  for (const id of TARJETAS_ESTATICAS) for (const formato of FORMATOS_TARJETA) {
    const html = htmlDeTarjeta(modelo, id, formato);
    assert.match(html, /Enfrentando a las IAs/, `${id} ${formato}`);
    assert.match(html, /Contenido generado por IA/, `${id} ${formato}`);
    assert.doesNotMatch(html, /jugador\s*\d/i, `${id} ${formato}`);
  }
});

test('el texto del modelo se escapa y los numeros salen del modelo', () => {
  const raro = { ...modelo, razas: ['<b>Orco</b>', ...modelo.razas.slice(1)] };
  assert.match(htmlDeTarjeta(raro, 'razas', '16x9'), /&lt;b&gt;Orco&lt;\/b&gt;/);
  assert.match(htmlDeTarjeta({ ...modelo, decisiones: 9 }, 'portada', '9x16'), /9 decisiones/);
});

test('tarjeta o formato desconocidos fallan con un mensaje claro; las medidas son las de la escena', () => {
  assert.throws(() => htmlDeTarjeta(modelo, 'nada', '16x9'), /tarjeta desconocida/);
  assert.throws(() => htmlDeTarjeta(modelo, 'mapa', '4x5'), /formato desconocido/);
  assert.deepEqual([medidasDeTarjeta('16x9').ancho, medidasDeTarjeta('16x9').alto], [1920, 1080]);
  assert.deepEqual([medidasDeTarjeta('9x16').ancho, medidasDeTarjeta('9x16').alto], [1080, 1920]);
  assert.equal(medidasDeTarjeta('9x16').zona.y, 285);
});

test('direccion y nombre de archivo', () => {
  assert.equal(direccionDeTarjeta({ id: 'mapa', formato: '9x16' }), 'worldbox-tarjetas.html?tarjeta=mapa&formato=9x16');
  assert.equal(nombreDeTarjeta({ id: 'mapa', formato: '9x16' }), '02-mapa_9x16.png');
});

test('el servidor de captura sirve las rutas propias antes que los archivos de web/', async () => {
  const s = await servirWeb(undefined, { '/datos-tarjetas.json': { tipo: 'application/json', contenido: '{"hola":1}' } });
  try {
    const r = await fetch(`http://127.0.0.1:${s.puerto}/datos-tarjetas.json`);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { hola: 1 });
    assert.equal((await fetch(`http://127.0.0.1:${s.puerto}/worldbox-tarjetas.html`)).status, 200, 'sigue sirviendo web/');
  } finally { await s.cerrar(); }
});

// Solo las dos tarjetas mas apretadas (las que mas se acercan al borde de la zona segura): cada captura abre un navegador y la suite ya tiene otras pruebas con navegador que compiten por la maquina.
// Las 14 se comprueban cada vez que se corre herramientas/worldbox-tarjetas.mjs (falla si algo sale de la zona).
const APRETADAS = ['terreno', 'calendario'];
test('con navegador: las tarjetas mas apretadas salen del tamano exacto del formato y con NADA fuera de la zona segura', { skip: !buscarChrome() && 'sin Chrome ni Edge', timeout: 180000 }, async () => {
  const carpeta = mkdtempSync(join(tmpdir(), 'tarjetas-prueba-'));
  const servidor = await servirWeb(undefined, { '/datos-tarjetas.json': { tipo: 'application/json; charset=utf-8', contenido: JSON.stringify(modelo) } });
  try {
    for (const id of APRETADAS) for (const formato of FORMATOS_TARJETA) {
      const destino = join(carpeta, nombreDeTarjeta({ id, formato }));
      const r = await renderizarTarjeta({ id, formato, destino, servidor });
      assert.ok(existsSync(destino), `${id} ${formato}`);
      assert.equal(r.ancho, medidasDeTarjeta(formato).ancho);
    }
  } finally { await servidor.cerrar(); rmSync(carpeta, { recursive: true, force: true }); }
});
