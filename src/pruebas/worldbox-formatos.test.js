// La geometria del recorte vertical de WorldBox tiene que caber en la pantalla y en el lienzo 9x16, y no tocar los paneles.
//
//   node --test src/pruebas/worldbox-formatos.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PANTALLA, VISTA, TARJETA, VERTICAL, filtro, argumentos, mascara } from '../../herramientas/worldbox-formatos.mjs';

test('la vista cuadrada cabe en la pantalla y termina antes de la tarjeta de reinos', () => {
  assert.ok(VISTA.x >= 0 && VISTA.y >= 0 && VISTA.x + VISTA.lado <= PANTALLA.ancho && VISTA.y + VISTA.lado <= PANTALLA.alto);
  assert.ok(VISTA.x + VISTA.lado <= TARJETA.x, 'la vista no incluye el panel de la derecha');
});

test('la tarjeta cabe en la pantalla', () => {
  assert.ok(TARJETA.x + TARJETA.ancho <= PANTALLA.ancho && TARJETA.y + TARJETA.alto <= PANTALLA.alto);
});

test('la tarjeta queda dentro de los paneles medidos (x 2992..3800, y 540..1283) y sus esquinas se enmascaran', () => {
  assert.ok(TARJETA.x >= 2992 && TARJETA.x + TARJETA.ancho <= 3800,'ni se corta un lado ni se cuela el mapa');
  assert.ok(TARJETA.y >= 540 && TARJETA.y + TARJETA.alto <= 1283);
  assert.match(mascara(), /geq=.*hypot/);
  assert.ok(filtro().includes(mascara()), 'el filtro aplica la mascara a la tarjeta');
});

test('vista y tarjeta caben en el lienzo vertical sin pisarse y con el margen superior de las redes', () => {
  const v = VERTICAL;
  const altoTarjeta = Math.round((TARJETA.alto * v.tarjeta.ancho) / TARJETA.ancho);
  assert.ok(v.vista.y >= 250, 'margen superior de las redes');
  assert.ok(v.vista.x + v.vista.lado <= v.ancho);
  assert.ok(v.tarjeta.x + v.tarjeta.ancho <= v.ancho);
  assert.ok(v.tarjeta.y >= v.vista.y + v.vista.lado, 'la tarjeta va debajo de la vista');
  assert.ok(v.tarjeta.y + altoTarjeta <= v.alto);
});

test('el filtro produce los dos formatos y los argumentos mapean cada uno a su archivo', () => {
  const f = filtro();
  assert.match(f, /\[v169\]/);
  assert.match(f, /\[v916\]/);
  assert.match(f, new RegExp(`s=${VERTICAL.ancho}x${VERTICAL.alto}`));
  const a = argumentos('in.mkv', 'a_16x9.mp4', 'a_9x16.mp4', { inicio: 19, fin: 120 });
  assert.deepEqual(a.slice(a.indexOf('-ss'), a.indexOf('-ss') + 4), ['-ss', '19', '-to', '120']);
  assert.ok(a.indexOf('a_16x9.mp4') < a.indexOf('a_9x16.mp4'));
  assert.equal(a[a.indexOf('a_9x16.mp4') - 0], 'a_9x16.mp4');
});

// ---- guia para OBS: el cuadrado que se dibuja ES el que recorta el vertical ----
import { filtroDeGuia, argumentosDeGuia } from '../../herramientas/obs-guia-vertical.mjs';

test('la guia de OBS dibuja el cuadrado del recorte vertical (VISTA) y el recuadro de la tarjeta, sobre un lienzo transparente de la pantalla completa', () => {
  const f = filtroDeGuia({ conTexto: false });
  assert.match(f, new RegExp(`color=c=black@0:s=${PANTALLA.ancho}x${PANTALLA.alto}`), 'lienzo transparente del tamano de la grabacion');
  assert.match(f, new RegExp(`drawbox=x=${VISTA.x}:y=${VISTA.y}:w=${VISTA.lado}:h=${VISTA.lado}:`), 'el cuadrado del recorte');
  assert.match(f, new RegExp(`drawbox=x=${TARJETA.x}:y=${TARJETA.y}:w=${TARJETA.ancho}:h=${TARJETA.alto}:`), 'la tarjeta de reinos');
  assert.ok(!/drawtext/.test(f), 'sin texto cuando se pide sin texto');
  assert.ok(/drawtext/.test(filtroDeGuia()), 'con texto por omision');
  assert.ok((f.match(/replace=1/g) ?? []).length >= 8, 'todas las lineas pisan la transparencia (si no, no se verian)');
});

test('la guia de OBS se escribe como un solo cuadro RGBA', () => {
  const a = argumentosDeGuia('guia.png');
  assert.deepEqual(a.slice(-5), ['-frames:v', '1', '-pix_fmt', 'rgba', 'guia.png']);
});

// ---- guia como fuente de navegador de OBS (web/worldbox-guia.html): mismas medidas que el recorte, transparente y que nunca se grabe ----
import { readFileSync } from 'node:fs';
import * as recorte from '../../web/casino/worldbox-recorte.js';
import * as formatos from '../../herramientas/worldbox-formatos.mjs';

test('las medidas del recorte tienen UNA sola fuente (web/casino/worldbox-recorte.js): el recorte, la guia en PNG y la guia web dibujan lo mismo', () => {
  assert.equal(formatos.VISTA, recorte.VISTA);
  assert.equal(formatos.TARJETA, recorte.TARJETA);
  assert.equal(formatos.PANTALLA, recorte.PANTALLA);
});

test('web/worldbox-guia.html: importa esas medidas, es transparente en OBS (color-scheme normal) y se oculta sola si OBS la pone activa en el programa', () => {
  const html = readFileSync(new URL('../../web/worldbox-guia.html', import.meta.url), 'utf8');
  assert.match(html, /from '\.\/casino\/worldbox-recorte\.js'/);
  assert.match(html, /color-scheme:\s*normal/);
  assert.match(html, /background:\s*transparent\s*!important/);
  assert.match(html, /obsSourceActiveChanged/);
  assert.match(html, /siempre/, 'con ?siempre=1 se puede desactivar el seguro');
  assert.doesNotMatch(html, /from '\.\.\/(src|herramientas)\//, 'la web no importa src/herramientas');
});
