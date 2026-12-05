import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { leerSucesos, parsearEventos, segundosReloj } from './lector-sucesos.js';
import { cargarLocalizaciones, generarHoja, hojaHtml, hojaMarkdown } from './hoja-narracion.js';

export async function principal(args) {
  const o = {};
  for (const a of args) {
    const m = /^--(log|eventos|inicio|salida|localizacion|zona)=(.+)$/.exec(a);
    if (!m || o[m[1]]) throw new Error('Argumento inválido o repetido: ' + a);
    o[m[1]] = m[2];
  }
  for (const k of ['log','eventos','inicio','salida']) if (!o[k]) throw new Error('Falta --' + k);
  segundosReloj(o.inicio);
  const sucesos = await leerSucesos(o.log);
  const eventos = parsearEventos(await readFile(o.eventos, 'utf8'));
  let localizaciones;
  try { localizaciones = await cargarLocalizaciones(o.localizacion); }
  catch (e) { throw new Error('No se pudo leer la localización española; usa --localizacion=carpeta: ' + e.message); }
  const hoja = generarHoja({ sucesos, eventos, inicio:o.inicio, localizaciones, zona:o.zona });
  const destino = path.resolve(o.salida);
  const css = path.relative(destino, fileURLToPath(new URL('../../../web/sitio.css',import.meta.url))).replaceAll('\\','/');
  await mkdir(destino, { recursive:true });
  await writeFile(path.join(destino,'hoja.md'),hojaMarkdown(hoja));
  await writeFile(path.join(destino,'hoja.html'),hojaHtml(hoja,{css}));
  return { segundos:hoja.filas.length, avisos:hoja.avisos, salida:destino };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) principal(process.argv.slice(2)).then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e.message);process.exitCode=1;});
