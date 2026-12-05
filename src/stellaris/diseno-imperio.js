import { readFileSync } from 'node:fs';
import { objeto, tiene } from './reglas-decretos.js';
import { leerRespuesta, esRespuestaDiseno } from './respuesta.js';

const congelar = x => { if (x && typeof x === 'object') { Object.values(x).forEach(congelar); Object.freeze(x); } return x; };
export const CATALOGO_DISENO = congelar(JSON.parse(readFileSync(new URL('./catalogo-diseno.json', import.meta.url), 'utf8')));
export const DISENO_POR_OMISION = CATALOGO_DISENO.omision;
const len = x => [...x].length;
const nombreValido = x => typeof x === 'string' && len(x) >= 3 && len(x) <= 40 && /^[\p{L} -]+$/u.test(x) && /\p{L}/u.test(x);
const claves = (x, permitidas) => Object.keys(x).every(k => permitidas.includes(k));

export function validarDiseno(diseno) {
  const errores = [], c = CATALOGO_DISENO;
  if (!objeto(diseno) || !claves(diseno, ['nombre', 'etica', 'autoridad', 'civicos', 'especie', 'lema'])) return { valido: false, errores: ['Diseño inválido: campos desconocidos o no es objeto'], diseno: null };
  const d = structuredClone(diseno);
  if (!nombreValido(d.nombre)) errores.push('Nombre inválido: 3-40 letras, espacios o guion');
  if (typeof d.lema !== 'string' || len(d.lema) > 140) errores.push('Lema inválido: texto de hasta 140 caracteres');
  const eticas = Array.isArray(d.etica) ? d.etica : [];
  if (!Array.isArray(d.etica) || eticas.length < 2 || eticas.length > 3 || eticas.some(k => !tiene(c.eticas, k))) errores.push('Éticas fuera de la lista blanca');
  else {
    if (new Set(eticas).size !== eticas.length) errores.push('Ética repetida');
    if (eticas.reduce((n, k) => n + c.eticas[k].coste, 0) !== 3) errores.push('Las éticas deben sumar exactamente 3 puntos');
    if (new Set(eticas.map(k => c.eticas[k].categoria)).size !== eticas.length) errores.push('Éticas opuestas o variantes de la misma ética');
  }
  const autoridad = tiene(c.autoridades, d.autoridad) ? c.autoridades[d.autoridad] : null;
  if (!autoridad) errores.push('Autoridad fuera de la lista blanca');
  else for (const e of autoridad.prohibe_eticas) if (eticas.includes(e)) errores.push('Autoridad ' + d.autoridad + ' incompatible con ética ' + e);
  if (!Array.isArray(d.civicos) || d.civicos.length !== 2 || d.civicos.some(k => !tiene(c.civicos, k))) errores.push('Cívicos inválidos: exactamente 2 de la lista blanca');
  else {
    if (new Set(d.civicos).size !== 2) errores.push('Cívico repetido');
    const elegidos = d.civicos.map(k => c.civicos[k].clave);
    for (const k of d.civicos) {
      const r = c.civicos[k];
      if (r.autoridades && !r.autoridades.includes(d.autoridad)) errores.push('Cívico ' + k + ': autoridad incompatible');
      if (r.requiere_alguna_etica && !r.requiere_alguna_etica.some(e => eticas.includes(e))) errores.push('Cívico ' + k + ': requiere ética ' + r.requiere_alguna_etica.join(' o '));
      for (const e of r.prohibe_eticas ?? []) if (eticas.includes(e)) errores.push('Cívico ' + k + ': ética incompatible ' + e);
      for (const otro of r.excluye_claves ?? []) if (elegidos.includes(otro)) errores.push('Cívico ' + k + ': incompatible con ' + otro);
    }
  }
  if (!objeto(d.especie) || !claves(d.especie, ['clase', 'rasgos', 'nombre'])) errores.push('Especie inválida: campos desconocidos o no es objeto');
  else {
    if (!tiene(c.clases, d.especie.clase)) errores.push('Clase visual fuera de la lista blanca');
    if (d.especie.nombre !== undefined && !nombreValido(d.especie.nombre)) errores.push('Nombre de especie inválido: 3-40 letras, espacios o guion');
    const rasgos = d.especie.rasgos;
    if (!Array.isArray(rasgos) || rasgos.length !== 2 || rasgos.some(k => !tiene(c.rasgos, k))) errores.push('Rasgos inválidos: exactamente 2 positivos de coste 1 de la lista blanca');
    else {
      if (new Set(rasgos).size !== 2) errores.push('Rasgo repetido');
      const clavesRasgos = [...c.fijos.rasgos, ...rasgos.map(k => c.rasgos[k].clave)];
      for (const k of rasgos) for (const otro of c.rasgos[k].excluye_claves) if (clavesRasgos.includes(otro)) errores.push('Rasgo ' + k + ': incompatible con ' + otro);
    }
  }
  return { valido: errores.length === 0, errores, diseno: errores.length ? null : d };
}

// El llamador conserva intentos y respuestas crudas: solo tras dos fallos aplica omisión.
export function resolverDiseno(intentos) {
  if (!Array.isArray(intentos) || intentos.length < 1 || intentos.length > 2) throw new Error('Se requieren uno o dos intentos de diseño');
  const errores = [];
  for (const intento of intentos) {
    let d = intento;
    if (typeof d === 'string') {
      // Lectura tolerante (S4-B1): vallas ```json, BOM, texto alrededor, comillas tipográficas, comas finales.
      const lectura = leerRespuesta(d, esRespuestaDiseno);
      if (!lectura.ok) { errores.push(['JSON ilegible']); continue; }
      d = lectura.valor;
    }
    const r = validarDiseno(d);
    if (r.valido) return { diseno: r.diseno, omision: false, reintentar: false, errores };
    errores.push(r.errores);
  }
  return { diseno: intentos.length === 2 ? structuredClone(DISENO_POR_OMISION) : null, omision: intentos.length === 2, reintentar: intentos.length < 2, errores };
}

const asientoValido = n => { if (!Number.isInteger(n) || n < 1 || n > 3) throw new Error('Asiento inválido: entero de 1 a 3'); };
// YAML entre comillas dobles; sin comandos, saltos de línea ni claves creadas por el modelo.
export function escaparLocalizacion(texto) {
  if (typeof texto !== 'string' || /[\u0000-\u001f\u007f$\[\]§£]/u.test(texto)) throw new Error('Texto de localización inválido: controles o sustituciones del juego');
  return JSON.stringify(texto);
}

export function generarEntradaImperio(diseno, asiento) {
  asientoValido(asiento);
  const r = validarDiseno(diseno);
  if (!r.valido) throw new Error(r.errores.join('; '));
  const c = CATALOGO_DISENO, d = r.diseno, a = c.autoridades[d.autoridad], e = c.clases[d.especie.clase];
  const base = 'ia_modelo_' + asiento;
  return `${base} = {
 name = "${base}_nombre"
 adjective = "${base}_nombre"
 spawn_enabled = always
 ignore_portrait_duplication = yes
 species = {
  class = "${e.clave}"
  portrait = "${e.retrato}"
  name = "${base}_especie"
  plural = "${base}_especie"
  adjective = "${base}_especie"
  name_list = "${c.fijos.name_list}"
  ${[...c.fijos.rasgos, ...d.especie.rasgos.map(k => c.rasgos[k].clave)].map(k => 'trait = "' + k + '"').join('\n  ')}
 }
 room = "${c.fijos.room}"
 authority = "${a.clave}"
 civics = { ${d.civicos.map(k => '"' + c.civicos[k].clave + '"').join(' ')} }
 government = ${a.gobierno}
 ${d.etica.map(k => 'ethic = "' + c.eticas[k].clave + '"').join('\n ')}
 origin = "${c.fijos.origen}"
 planet_name = "${base}_planeta"
 planet_class = "${c.fijos.planeta}"
 initializer = "ia_casa_${asiento}_init"
 system_name = "${base}_sistema"
 graphical_culture = "${e.cultura}"
 city_graphical_culture = "${e.cultura}"
 empire_flag = {
  icon = { category = "domination" file = "${BANDERAS[asiento].icono}" }
  background = { category = "backgrounds" file = "00_solid.dds" }
  colors = { "${BANDERAS[asiento].color}" "black" "null" "null" }
 }
 ruler = {
  name = "${base}_gobernante"
  gender = male
  portrait = "${e.retrato}"
  leader_class = official
 }
}\n`;
}

// Bandera y color de mapa FIJOS por asiento (no los elige el modelo): el público distingue los tres imperios
// siempre igual. Archivos y colores de flags/domination/*.dds y flags/colors.txt del juego base.
export const BANDERAS = Object.freeze({
  1: { color: 'red', icono: 'domination_1.dds' },
  2: { color: 'blue', icono: 'domination_10.dds' },
  3: { color: 'green', icono: 'domination_11.dds' },
});

export function generarLocalizacion(entradas, idioma = 'english') {
  if (!['english', 'spanish'].includes(idioma)) throw new Error('Idioma de localización inválido');
  return '\uFEFFl_' + idioma + ':\n' + entradas.map(({ modelo, diseno }, i) => {
    const r = validarDiseno(diseno);
    if (!r.valido) throw new Error(r.errores.join('; '));
    const base = 'ia_modelo_' + (i + 1);
    // El lema pertenece a la narración; no necesita pasar por la localización del juego.
    const valores = { nombre: diseno.nombre, especie: diseno.especie.nombre ?? diseno.nombre, modelo, planeta: diseno.nombre + ' Prime', sistema: diseno.nombre, gobernante: 'Fundador de ' + diseno.nombre };
    return Object.entries(valores).map(([k, v]) => ' ' + base + '_' + k + ':0 ' + escaparLocalizacion(v)).join('\n');
  }).join('\n') + '\n ia_arena:0 "Arena de IAs"\n';
}
