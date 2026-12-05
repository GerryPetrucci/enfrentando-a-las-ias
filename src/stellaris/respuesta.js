// Lectura tolerante de una respuesta pegada a mano desde un chat (revisión S4, hallazgo B1).
// Un chat suele devolver el JSON dentro de un bloque ```json, con texto alrededor, comillas tipográficas, comentarios o comas
// finales, y un editor de Windows puede añadir un BOM. Eso es del chat o del editor, no del modelo: aquí solo se RECUPERA el
// objeto JSON sin inventar nada. El validador del motor (reglas-decretos.js, diseno-imperio.js) sigue decidiendo si vale.

const INVISIBLES = /[​-‍⁠﻿]/g;
const esObjeto = x => x !== null && typeof x === 'object' && !Array.isArray(x);

// Respuesta de decretos (V2-V5) y de diseño (V1): el objeto «parece» una respuesta si trae alguno de sus campos.
export const esRespuestaDecretos = o => esObjeto(o) && ('decretos' in o || 'discurso' in o);
export const esRespuestaDiseno = o => esObjeto(o) && ['nombre', 'etica', 'autoridad', 'civicos', 'especie'].some(k => k in o);

// Índice de la llave que cierra la que abre en `inicio`, respetando cadenas con comillas rectas y tipográficas; -1 si no cierra.
function cierre(texto, inicio) {
  let nivel = 0, abre = '';
  for (let i = inicio; i < texto.length; i++) {
    const c = texto[i];
    if (abre) {
      if (c === '\\' && abre === '"') { i++; continue; }
      if ((abre === '"' && c === '"') || (abre === '“' && (c === '”' || c === '"'))) abre = '';
      continue;
    }
    if (c === '"' || c === '“') { abre = c; continue; }
    if (c === '{') nivel++;
    else if (c === '}' && --nivel === 0) return i;
  }
  return -1;
}

// Quita comentarios // y /* */ y comas finales FUERA de cadenas.
function limpiar(texto) {
  let sinComentarios = '', enCadena = false, comentarios = 0, comas = 0;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (enCadena) { sinComentarios += c; if (c === '\\') sinComentarios += texto[++i] ?? ''; else if (c === '"') enCadena = false; continue; }
    if (c === '"') { enCadena = true; sinComentarios += c; continue; }
    if (c === '/' && texto[i + 1] === '/') { while (i < texto.length && texto[i] !== '\n') i++; sinComentarios += '\n'; comentarios++; continue; }
    if (c === '/' && texto[i + 1] === '*') { const f = texto.indexOf('*/', i + 2); i = f < 0 ? texto.length : f + 1; comentarios++; continue; }
    sinComentarios += c;
  }
  let r = '', cad = false;
  for (let i = 0; i < sinComentarios.length; i++) {
    const c = sinComentarios[i];
    if (cad) { r += c; if (c === '\\') r += sinComentarios[++i] ?? ''; else if (c === '"') cad = false; continue; }
    if (c === '"') { cad = true; r += c; continue; }
    if (c === ',') { let j = i + 1; while (j < sinComentarios.length && /\s/.test(sinComentarios[j])) j++; if (sinComentarios[j] === '}' || sinComentarios[j] === ']') { comas++; continue; } }
    r += c;
  }
  return { texto: r, comentarios, comas };
}

function leerCandidato(candidato) {
  const avisos = [];
  const variantes = [{ texto: candidato, aviso: null }, { texto: candidato.replace(/[“”]/g, '"'), aviso: 'comillas tipográficas leídas como comillas rectas' }];
  for (const v of variantes) {
    const l = limpiar(v.texto);
    try {
      const valor = JSON.parse(l.texto);
      if (v.aviso) avisos.push(v.aviso);
      if (l.comentarios) avisos.push(`${l.comentarios} comentario(s) dentro del JSON ignorados`);
      if (l.comas) avisos.push(`${l.comas} coma(s) sobrante(s) ignoradas`);
      return { valor, avisos };
    } catch { /* probar la siguiente variante */ }
  }
  return null;
}

// Devuelve { ok:true, valor, avisos } o { ok:false, mensaje }. `reconocer` decide qué objeto es la respuesta cuando hay varios:
// se usa el ÚLTIMO reconocido; si ninguno se reconoce pero hay uno legible, ese (el validador explicará qué falta).
export function leerRespuesta(entrada, reconocer = () => true) {
  if (esObjeto(entrada)) return { ok: true, valor: entrada, avisos: [] };
  if (typeof entrada !== 'string') return { ok: false, mensaje: 'sin texto' };
  const texto = entrada.replace(INVISIBLES, '').replace(/\r\n?/g, '\n');
  if (!texto.trim()) return { ok: false, mensaje: 'archivo vacío' };
  const objetos = [];
  let desde = 0;
  for (;;) {
    const i = texto.indexOf('{', desde);
    if (i < 0) break;
    const f = cierre(texto, i);
    if (f < 0) { desde = i + 1; continue; }
    const leido = leerCandidato(texto.slice(i, f + 1));
    if (leido) { objetos.push({ ...leido, inicio: i, fin: f }); desde = f + 1; } else desde = i + 1;
  }
  if (!objetos.length) return { ok: false, mensaje: texto.includes('{') ? 'JSON ilegible o cortado' : 'sin JSON' };
  const reconocidos = objetos.filter(o => reconocer(o.valor));
  const elegido = reconocidos.length ? reconocidos.at(-1) : objetos.at(-1);
  const avisos = [...elegido.avisos];
  if (objetos.length > 1) avisos.push(`había ${objetos.length} objetos JSON; se usó el ${reconocidos.length ? 'último reconocido' : 'último'}`);
  const fuera = (texto.slice(0, elegido.inicio) + texto.slice(elegido.fin + 1)).replace(/```[A-Za-z]*/g, '').trim();
  if (fuera) avisos.push(`había ${fuera.length} caracteres de texto fuera del JSON; se ignoraron`);
  return { ok: true, valor: elegido.valor, avisos };
}
