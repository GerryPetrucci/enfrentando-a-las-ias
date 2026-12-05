import { entero, exigir, ErrorArena } from '../util.js';
import { CATALOGO_ERA, PERFIL_ERA, PESOS_ERA, NINGUNO, evaluarEleccion, resolverPartida, validarPartida } from '../era/reglas-era.js';

// Reglamento «llanura» (docs/worldbox-llanura.md): terreno llano de un solo tipo por region, muro delgado con vigilante, eleccion inicial
// (raza, mineral, bioma) e intervenciones, sin rasgos. `era` queda intacto: aqui solo se reutilizan funciones puras suyas.
// Cambiar una cifra de este archivo es cambiar el reglamento: se sube RULES_VERSION_LLANURA (y PROMPT_VERSION_LLANURA si cambia el texto).
export const RULES_VERSION_LLANURA = 'llanura-1.0';
export const PROMPT_VERSION_LLANURA = 'llanura-1.1';
export { CATALOGO_ERA, NINGUNO };
// Etapa 1 del formato: solo 2 regiones. El codigo se escribe para N (ver diseno, seccion 4); las etapas 2 y 3 amplian esta lista.
export const REGIONES_ACTIVAS = Object.freeze([2]);

export const PERFIL_LLANURA = Object.freeze({
  nombre: 'llanura', rules_version: RULES_VERSION_LLANURA, prompt_version: PROMPT_VERSION_LLANURA, pesos: PESOS_ERA, victoriaSupervivencia: true,
  partida: Object.freeze({
    ...PERFIL_ERA.partida, regiones: 2, orientacion: 'horizontal', aniosEsperaRasgos: 0, muroAncho: 2,
    intervencionesDesarrollo: Object.freeze([50, 150, 250]), intervencionesGuerra: Object.freeze([1, 3]),
  }),
});

// Mismo mecanismo de configuracion que `era` (anioLimite = anioMuro + aniosGuerra), con los valores por omision de llanura.
export const resolverPartidaLlanura = (c = {}) => resolverPartida({ ...PERFIL_LLANURA.partida, ...Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined)) });

const invalida = () => new ErrorArena('configuracion_llanura_invalida');
const crece = lista => lista.every((a, i) => i === 0 || a > lista[i - 1]);
export function validarPartidaLlanura(p) {
  exigir(REGIONES_ACTIVAS.includes(p.regiones) && ['horizontal', 'vertical'].includes(p.orientacion) && p.muroAncho === 2 && entero(p.tamanoMapa, 16, 10000) && p.tamanoMapa % 16 === 0, 'configuracion_llanura_invalida');
  // Lo general (velocidades, limites, leyes...) lo valida `era`; el calendario de intervenciones es propio (aqui no hay etapas de rasgos: desde el ano 2).
  try { validarPartida({ ...p, muroAncho: 2, intervencionesDesarrollo: [], intervencionesGuerra: [] }); } catch (e) { throw e instanceof ErrorArena ? invalida() : e; }
  const desarrollo = p.intervencionesDesarrollo, guerra = p.intervencionesGuerra;
  exigir(Array.isArray(desarrollo) && Array.isArray(guerra), 'configuracion_llanura_invalida');
  exigir(desarrollo.every(a => entero(a, 2, p.anioMuro - 1)) && crece(desarrollo), 'configuracion_llanura_invalida');
  exigir(guerra.every(a => entero(a, 1, p.anioLimite - p.anioMuro - 1)) && crece(guerra), 'configuracion_llanura_invalida');
}

// Hitos en orden: eleccion inicial (ano 1), intervenciones de desarrollo, caida del muro y intervenciones de guerra (relativas al muro).
export function calendarioLlanura(p) {
  const h = [{ tipo: 'eleccion', anio: 1 }];
  p.intervencionesDesarrollo.forEach((anio, i) => h.push({ tipo: 'intervencion', fase: 'desarrollo', indice: i + 1, de: p.intervencionesDesarrollo.length, anio }));
  h.push({ tipo: 'muro', anio: p.anioMuro });
  p.intervencionesGuerra.forEach((desp, i) => h.push({ tipo: 'intervencion', fase: 'guerra', indice: i + 1, de: p.intervencionesGuerra.length, anio: p.anioMuro + desp }));
  return h.sort((a, b) => a.anio - b.anio); // estable
}
export const totalLlamadasLlanura = p => 1 + p.intervencionesDesarrollo.length + p.intervencionesGuerra.length;

// Eleccion inicial: mismas reglas de compatibilidad bioma-raza y presupuesto que la etapa 1 de era.
export const evaluarInicio = (parametros, cat = CATALOGO_ERA) => evaluarEleccion(1, parametros, cat);
