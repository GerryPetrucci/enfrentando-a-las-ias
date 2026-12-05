import { readFileSync } from 'node:fs';
import { leerRespuesta, esRespuestaDecretos } from './respuesta.js';

const congelar = x => { if (x && typeof x === 'object') { Object.values(x).forEach(congelar); Object.freeze(x); } return x; };
export const CATALOGO_DECRETOS = congelar(JSON.parse(readFileSync(new URL('./catalogo-decretos.json', import.meta.url), 'utf8')));
// 1.1 (4-12-2026): reglas de la arena vigentes desde el 27/28-11: depósitos idénticos en capitales y neutrales, sin vasallaje ni
// federaciones (guardián al instante). Spec: privado/spec/stellaris-decretos-1.1.md.
export const RULES_VERSION = 'decretos-1.1';
export const CALENDARIO = congelar([
  { ventana: 'V1', fecha: null, tipo: 'diseno' },
  { ventana: 'V2', fecha: '2205.01.01', tipo: 'decretos' },
  { ventana: 'V3', fecha: '2230.01.01', tipo: 'decretos' },
  { ventana: 'V4', fecha: '2255.01.01', tipo: 'decretos' },
  { ventana: 'V5', fecha: '2280.01.01', tipo: 'decretos' },
  { ventana: 'Final', fecha: '2300.01.01', tipo: 'puntuacion' },
]);
export const objeto = x => x !== null && typeof x === 'object' && !Array.isArray(x);
export const tiene = (x, k) => typeof k === 'string' && Object.hasOwn(x, k);
const longitud = x => [...x].length;

// Solo devuelve entradas del catálogo; nunca se interpola texto libre del modelo.
export function describirDecreto(d) {
  if (!objeto(d) || !tiene({ postura: 1, politica: 1, edicto: 1, declarar_guerra: 1, firmar_paz: 1 }, d.accion)) throw new Error('Acción fuera de la lista blanca');
  const campos = { postura: ['tipo'], politica: ['grupo', 'opcion'], edicto: ['clave'], declarar_guerra: ['objetivo'], firmar_paz: ['objetivo'] }[d.accion];
  if (Object.keys(d).some(k => !['accion', ...campos].includes(k)) || campos.some(k => !Object.hasOwn(d, k))) throw new Error('Parámetros inválidos');
  const c = CATALOGO_DECRETOS;
  let valor, grupo;
  if (d.accion === 'postura' && tiene(c.postura, d.tipo)) valor = c.postura[d.tipo];
  if (d.accion === 'edicto' && tiene(c.edicto, d.clave)) valor = c.edicto[d.clave];
  if (d.accion === 'politica' && tiene(c.politica, d.grupo)) {
    grupo = c.politica[d.grupo];
    if (tiene(grupo.opciones, d.opcion)) valor = grupo.opciones[d.opcion];
  }
  if (['declarar_guerra', 'firmar_paz'].includes(d.accion)) {
    if (!Number.isInteger(d.objetivo) || d.objetivo < 1 || d.objetivo > 3) throw new Error('Objetivo inválido: entero de 1 a 3');
    valor = c.diplomacia[d.accion];
  }
  if (!valor) throw new Error('Valor fuera de la lista blanca');
  if (valor.verificada !== true) throw new Error('no verificado');
  return { familia: ['declarar_guerra', 'firmar_paz'].includes(d.accion) ? 'diplomacia' : d.accion, valor, grupo };
}

// Contexto del motor, no del modelo: { ventana, asiento, estado: { filas } }.
// Se valida contra una única foto sin mutarla; los errores conservan índice desde 0.
export function validarRespuestaVentana(respuesta, { ventana, asiento, estado } = {}) {
  const errores = [], aceptados = [];
  const error = (indice, texto) => errores.push({ indice, error: texto });
  if (typeof respuesta === 'string') {
    // Lectura tolerante (S4-B1): vallas ```json, BOM, texto alrededor, comillas tipográficas, comas finales.
    const lectura = leerRespuesta(respuesta, esRespuestaDecretos);
    if (!lectura.ok) { error(null, 'JSON ilegible'); return { aceptados, errores, discurso: '' }; }
    respuesta = lectura.valor;
  }
  if (!['V2', 'V3', 'V4', 'V5'].includes(ventana) || !Number.isInteger(asiento) || asiento < 1 || asiento > 3) {
    error(null, 'Contexto de ventana inválido'); return { aceptados, errores, discurso: '' };
  }
  if (!objeto(respuesta) || Object.keys(respuesta).some(k => !['decretos', 'discurso'].includes(k)) || !Array.isArray(respuesta.decretos) || typeof respuesta.discurso !== 'string') {
    error(null, 'Respuesta inválida: se requieren decretos y discurso'); return { aceptados, errores, discurso: '' };
  }
  // Un discurso largo se omite, sin penalizar decretos válidos.
  const discurso = longitud(respuesta.discurso) <= 200 ? respuesta.discurso : '';
  if (longitud(respuesta.discurso) > 200) error(null, 'Discurso demasiado largo: máximo 200 caracteres');
  const filas = estado?.filas;
  const propios = Array.isArray(filas) ? filas.filter(f => f.asiento === asiento) : [];
  if (propios.length !== 1 || !Number.isFinite(propios[0].planetas) || propios[0].planetas <= 0) {
    error(null, 'Asiento propio ausente o eliminado'); return { aceptados, errores, discurso };
  }
  const propio = propios[0], familias = new Set();
  respuesta.decretos.forEach((d, indice) => {
    try {
      if (indice >= 3) throw new Error('Máximo 3 decretos por ventana');
      const { familia } = describirDecreto(d);
      if (familias.has(familia)) throw new Error('Familia repetida: ' + familia);
      // La primera aparición verificada reserva la familia, aunque su estado sea inválido.
      familias.add(familia);
      if (familia === 'diplomacia') {
        if (d.objetivo === asiento) throw new Error('El objetivo no puede ser el asiento propio');
        const rivales = filas.filter(f => f.asiento === d.objetivo);
        if (rivales.length !== 1 || !Number.isFinite(rivales[0].planetas) || rivales[0].planetas <= 0) throw new Error('Objetivo ausente o eliminado');
        const relacionesValidas = lista => Array.isArray(lista) && lista.every(n => Number.isInteger(n) && n >= 1 && n <= 3 && n !== asiento) && new Set(lista).size === lista.length;
        if (!relacionesValidas(propio.guerra) || !relacionesValidas(propio.tregua)) throw new Error('Estado diplomático ausente o inválido');
        if (d.accion === 'declarar_guerra') {
          if (ventana === 'V2') throw new Error('Guerra no permitida en V2');
          if (propio.guerra.includes(d.objetivo)) throw new Error('Ya está en guerra con el objetivo');
          if (propio.tregua.includes(d.objetivo)) throw new Error('Tregua vigente con el objetivo');
        } else if (!propio.guerra.includes(d.objetivo)) throw new Error('Paz solo permitida en guerra con el objetivo');
      }
      aceptados.push(structuredClone(d));
    } catch (e) { error(indice, e.message); }
  });
  return { aceptados, errores, discurso };
}
