#!/usr/bin/env node
// Guia para OBS: un PNG TRANSPARENTE del tamano del lienzo (3840x2160) con el cuadrado que entra en el recorte vertical 9:16 (herramientas/worldbox-formatos.mjs: VISTA), las lineas de tercios,
// una cruz al centro y, aparte, el recuadro de la tarjeta «Reinos en juego» (TARJETA), que el recorte vertical pone debajo. Sirve para colocar la camara mientras grabas.
// NO se graba: se usa solo en la escena «Guia» del Modo estudio de OBS (docs/worldbox-grabacion.md, seccion «Guia del recorte vertical en OBS»), que el usuario ve en la vista previa
// y OBS no graba (se graba la escena de programa, la limpia). Necesita ffmpeg en el PATH. Sin dependencias.
//
//   node herramientas/obs-guia-vertical.mjs [--salida=grabaciones/obs/guia-vertical-3840x2160.png] [--sin-texto]

import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PANTALLA, VISTA, TARJETA } from './worldbox-formatos.mjs';

const VERDE = '0x00E676', AMBAR = '0xFFB300', BLANCO = '0xFFFFFF';
const FUENTE = 'C\\:/Windows/Fonts/arialbd.ttf'; // ruta de Windows escrita como la quiere el filtro drawtext

// Cada rectangulo se dibuja con replace=1: pisa el color Y la transparencia (si no, sobre el fondo transparente no se veria).
const caja = (x, y, w, h, color, alfa, grosor) => `drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=${color}@${alfa}:t=${grosor}:replace=1`;
const relleno = (x, y, w, h, color, alfa) => caja(x, y, w, h, color, alfa, 'fill');
const texto = (t, x, y, tam, color) => `drawtext=fontfile='${FUENTE}':text='${t}':x=${x}:y=${y}:fontsize=${tam}:fontcolor=${color}@1:box=1:boxcolor=0x000000@0.65:boxborderw=14`;

// La cadena de filtros de la guia. `conTexto` agrega las etiquetas (necesitan la fuente de Windows).
export function filtroDeGuia({ conTexto = true } = {}) {
  const { x, y, lado } = VISTA, tercio = Math.round(lado / 3), cx = x + lado / 2, cy = y + lado / 2;
  const f = [
    caja(x, y, lado, lado, VERDE, 1, 12),                                   // el cuadrado del recorte vertical
    relleno(x + tercio - 1, y, 3, lado, BLANCO, 0.55), relleno(x + 2 * tercio - 1, y, 3, lado, BLANCO, 0.55),   // tercios
    relleno(x, y + tercio - 1, lado, 3, BLANCO, 0.55), relleno(x, y + 2 * tercio - 1, lado, 3, BLANCO, 0.55),
    relleno(cx - 70, cy - 2, 140, 4, VERDE, 1), relleno(cx - 2, cy - 70, 4, 140, VERDE, 1),                     // cruz al centro
    caja(TARJETA.x, TARJETA.y, TARJETA.ancho, TARJETA.alto, AMBAR, 1, 6),   // la tarjeta de reinos (no la muevas)
  ];
  if (conTexto) f.push(texto('VERTICAL 9\\:16', x + 36, y + 36, 64, VERDE), texto('Tarjeta de reinos\\: no la muevas', TARJETA.x + 14, TARJETA.y + TARJETA.alto + 18, 34, AMBAR));
  return `color=c=black@0:s=${PANTALLA.ancho}x${PANTALLA.alto}:d=1,format=rgba,${f.join(',')}`;
}

export function argumentosDeGuia(salida, opciones = {}) {
  return ['-v', 'error', '-y', '-f', 'lavfi', '-i', filtroDeGuia(opciones), '-frames:v', '1', '-pix_fmt', 'rgba', salida];
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const a = Object.fromEntries(process.argv.slice(2).map((x) => { const [k, ...v] = x.replace(/^--/, '').split('='); return [k, v.length ? v.join('=') : 'true']; }));
  const salida = resolve(a.salida ?? 'grabaciones/obs/guia-vertical-3840x2160.png');
  mkdirSync(dirname(salida), { recursive: true });
  let r = spawnSync('ffmpeg', argumentosDeGuia(salida, { conTexto: a['sin-texto'] !== 'true' }), { encoding: 'utf8' });
  if (r.status !== 0 && a['sin-texto'] !== 'true') { // sin la fuente de Windows (otro sistema): la guia sale igual, sin etiquetas
    console.error('No pude escribir las etiquetas (¿falta la fuente?); genero la guía sin texto.');
    r = spawnSync('ffmpeg', argumentosDeGuia(salida, { conTexto: false }), { encoding: 'utf8' });
  }
  if (r.status !== 0) { console.error(`ffmpeg falló (¿está en el PATH?): ${String(r.stderr).trim().slice(-300)}`); process.exit(1); }
  console.log(`Guía lista: ${salida}`);
}
