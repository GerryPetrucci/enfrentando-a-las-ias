#!/usr/bin/env node
// Saca de una grabacion de WorldBox hecha con OBS (3840x2160, ventana del juego a pantalla completa, camara movida a mano) los dos formatos del video por tramos:
// NOMBRE_16x9.mp4 (1920x1080: la pantalla completa) y NOMBRE_9x16.mp4 (1080x1920: la vista del juego en cuadrado arriba y la tarjeta «Reinos en juego» abajo).
// Plan: privado/planes/worldbox-video-por-tramos-plan-2026-11-18.md. Necesita ffmpeg en el PATH. Sin dependencias.
//
//   node herramientas/worldbox-formatos.mjs "grabaciones/2026-11-18 23-45-54.mkv"
//   node herramientas/worldbox-formatos.mjs GRABACION.mkv --inicio=19 --fin=120 --carpeta=grabaciones/listos/worldbox --nombre=prueba
//
// El cuadrado del 9x16 es la zona central de la pantalla (donde queda el mapa aunque cambies el zoom o te acerques a un reino); no lleva los paneles de la derecha ni el registro de
// eventos de arriba a la izquierda. La tarjeta de reinos se recorta aparte y se pone debajo. Las medidas son pixeles de la grabacion de 3840x2160.
//
// --inicio=S  --fin=S   recorta por segundos (opcional)    --carpeta=RUTA  (por omision, la de la grabacion)    --nombre=TEXTO (por omision, el nombre de la grabacion)    --crf=N (18)

import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Las medidas del recorte (PANTALLA, VISTA, TARJETA) viven en web/casino/worldbox-recorte.js: las comparten la guia de OBS (PNG y fuente de navegador) y este recorte.
import { PANTALLA, VISTA, TARJETA } from '../web/casino/worldbox-recorte.js';
export { PANTALLA, VISTA, TARJETA };
// Lienzo vertical y colocacion (tokens de marca: fondo --noche del sitio). Arriba y abajo quedan libres de los controles de las redes (zona segura de formatos.mjs: 285..1500).
export const VERTICAL = { ancho: 1080, alto: 1920, fondo: '0x101014', vista: { lado: 880, x: 100, y: 250 }, tarjeta: { ancho: 660, x: 210, y: 1160 } };

const par = (n) => Math.round(n / 2) * 2;

// Deja transparente lo que queda fuera del rectangulo de esquinas redondeadas de la tarjeta (alfa 0 en las cuatro esquinas, a mas de `radio` del centro del arco).
export function mascara(r = TARJETA.radio) {
  const dx = `abs(X-W/2)-(W/2-${r})`, dy = `abs(Y-H/2)-(H/2-${r})`;
  return `format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(gt(${dx},0)*gt(${dy},0)*gt(hypot(${dx},${dy}),${r}),0,255)'`;
}

// Filtro de ffmpeg con los dos formatos a la vez: [v169] y [v916].
export function filtro(v = VERTICAL) {
  const alto = par((TARJETA.alto * v.tarjeta.ancho) / TARJETA.ancho);
  return [
    '[0:v]split=3[a][b][c]',
    `[a]scale=1920:1080:flags=lanczos[v169]`,
    `[b]crop=${VISTA.lado}:${VISTA.lado}:${VISTA.x}:${VISTA.y},scale=${v.vista.lado}:${v.vista.lado}:flags=lanczos[vista]`,
    `[c]crop=${TARJETA.ancho}:${TARJETA.alto}:${TARJETA.x}:${TARJETA.y},${mascara()},scale=${v.tarjeta.ancho}:${alto}:flags=lanczos[tarj]`,
    `color=c=${v.fondo}:s=${v.ancho}x${v.alto}:r=30[fondo]`,
    `[fondo][vista]overlay=${v.vista.x}:${v.vista.y}:shortest=1[t1]`,
    `[t1][tarj]overlay=${v.tarjeta.x}:${v.tarjeta.y}:shortest=1[v916]`,
  ].join(';');
}

export function argumentos(entrada, salida169, salida916, { inicio, fin, crf = 18 } = {}) {
  const recorte = [...(inicio != null ? ['-ss', String(inicio)] : []), ...(fin != null ? ['-to', String(fin)] : [])];
  const codec = ['-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k'];
  return ['-v', 'error', '-y', ...recorte, '-i', entrada, '-filter_complex', filtro(),
    '-map', '[v169]', '-map', '0:a?', ...codec, salida169,
    '-map', '[v916]', '-map', '0:a?', ...codec, salida916];
}

function leer(argv) {
  const o = { _: [] };
  for (const a of argv) { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); if (m) o[m[1]] = m[2] ?? true; else o._.push(a); }
  return o;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const o = leer(process.argv.slice(2));
  const entrada = o._[0];
  if (!entrada) { console.error('Uso: node herramientas/worldbox-formatos.mjs GRABACION.mkv [--inicio=S] [--fin=S] [--carpeta=RUTA] [--nombre=TEXTO] [--crf=N]'); process.exit(2); }
  const carpeta = o.carpeta ? resolve(String(o.carpeta)) : dirname(resolve(entrada));
  const nombre = String(o.nombre ?? basename(entrada, extname(entrada))).replace(/\s+/g, '_');
  mkdirSync(carpeta, { recursive: true });
  const s169 = join(carpeta, `${nombre}_16x9.mp4`), s916 = join(carpeta, `${nombre}_9x16.mp4`);
  const num = (x) => (x === undefined || x === true ? undefined : Number(x));
  const r = spawnSync('ffmpeg', argumentos(resolve(entrada), s169, s916, { inicio: num(o.inicio), fin: num(o.fin), crf: num(o.crf) ?? 18 }), { stdio: 'inherit' });
  if (r.status !== 0) { console.error('ffmpeg fallo (necesita ffmpeg en el PATH).'); process.exit(r.status ?? 1); }
  console.log(`Listo:\n  ${s169}\n  ${s916}`);
}
