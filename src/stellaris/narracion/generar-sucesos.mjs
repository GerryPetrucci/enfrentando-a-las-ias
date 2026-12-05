import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Genera SOLO los dos archivos nuevos. Ningún comando de consola ni llamada al juego.
export const JUEGO = 'C:/Program Files (x86)/Steam/steamapps/common/Stellaris';
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const asiento = scope => `${scope} = { OR = { has_country_flag = ia_asiento_1 has_country_flag = ia_asiento_2 has_country_flag = ia_asiento_3 } }`;
// El contador vive en un sistema (no desaparece al eliminar un imperio). Elegir
// el primer asiento existente por iteración, sin consumir azar del juego.
const contador = `if = { limit = { NOT = { exists = event_target:ia_s3_contador } }
 every_playable_country = { limit = { ${asiento('this')} NOT = { exists = event_target:ia_s3_contador } }
  capital_scope = { solar_system = { save_global_event_target_as = ia_s3_contador } }
 }
}
event_target:ia_s3_contador = {
 if = { limit = { NOT = { is_variable_set = ia_sucesos_n } } set_variable = { which = ia_sucesos_n value = 0 } }
 change_variable = { which = ia_sucesos_n value = 1 }
}`;
const actor = scope => `asiento=[${scope}.ia_asiento] pais="[${scope}.GetName]"`;
const rival = scope => `otro=[${scope}.ia_asiento] rival="[${scope}.GetName]"`;
const linea = (tipo, campos) => {
  // From/FromFrom pueden faltar. No leer ia_asiento sin inicializar: 0 = sin asiento.
  const scopes = [...new Set([...campos.matchAll(/\[([\w.]+)\.ia_asiento\]/g)].map(m => m[1]))];
  let preparar = '';
  scopes.forEach((scope,i) => {
    const variable = `ia_s3_asiento_${i}`;
    preparar += `set_variable = { which = ${variable} value = 0 }\nif = { limit = { exists = ${scope} ${scope} = { is_variable_set = ia_asiento } } set_variable = { which = ${variable} value = ${scope}.ia_asiento } }\n`;
    campos = campos.replaceAll(`[${scope}.ia_asiento]`, `[This.${variable}]`);
  });
  return `${contador}\n${preparar}log = "IA_SUCESO tipo=${tipo} fecha=[GetDate] n=[event_target:ia_s3_contador.ia_sucesos_n] ${campos.replaceAll('"', "'")}"`;
};

// This/From documentados en common/on_actions/00_on_actions.txt (líneas en la entrega).
export const SUCESOS = [
  ['on_colonized', 'colonia_fundada', 'carrier_event', ['owner'], `${actor('This.Owner')} lugar='[This.GetName]'`],
  ['on_colony_destroyed', 'colonia_destruida', 'carrier_event', ['owner'], `${actor('This.Owner')} lugar='[This.GetName]'`],
  ['on_system_gained', 'sistema_ganado', 'country_event', ['this', 'fromfrom'], `${actor('This')} ${rival('FromFrom')} lugar='[From.GetName]'`],
  ['on_system_lost', 'sistema_perdido', 'country_event', ['this', 'fromfrom'], `${actor('This')} ${rival('FromFrom')} lugar='[From.GetName]'`],
  ['on_claim_system', 'reclamacion', 'country_event', ['this', 'from'], `${actor('This')} ${rival('From')}`],
  ['on_first_contact_finished', 'primer_contacto', 'first_contact_event', ['owner', 'from'], `${actor('This.Owner')} ${rival('From')}`],
  ['on_war_beginning', 'guerra_iniciada', 'country_event', ['this'], `${actor('This')} atacante=[From.attacker.ia_asiento] defensor=[From.defender.ia_asiento]`],
  ['on_war_ended', 'guerra_terminada', 'country_event', ['this', 'from'], `${actor('This')} ${rival('From')}`],
  ['on_war_won', 'guerra_ganada', 'country_event', ['this', 'from'], `${actor('This')} ${rival('From')}`],
  ['on_war_lost', 'guerra_perdida', 'country_event', ['this', 'from'], `${actor('This')} ${rival('From')}`],
  ['on_space_battle_over', 'batalla_espacial', 'country_event', ['this', 'from'], `${actor('This')} ${rival('From')} lugar='[FromFrom.System.GetName]' ganador='[This.GetName]'`],
  ['on_planet_occupied', 'planeta_ocupado', 'carrier_event', ['from', 'fromfrom'], `${actor('FromFrom')} ${rival('From')} lugar='[This.GetName]'`],
  ['on_colony_conquer', 'colonia_conquistada', 'carrier_event', ['from', 'fromfrom'], `${actor('From')} ${rival('FromFrom')} lugar='[This.GetName]'`],
  ['on_starbase_destroyed', 'estacion_destruida', 'starbase_event', ['owner', 'from.owner'], `${actor('This.Owner')} ${rival('From.Owner')} lugar='[This.Fleet.System.GetName]'`],
  ['on_starbase_occupied', 'estacion_ocupada', 'country_event', ['this', 'from.owner'], `${actor('This')} ${rival('From.Owner')} lugar='[From.Fleet.System.GetName]'`],
  ['on_tech_increased', 'tecnologia', 'country_event', ['this'], ''],
  ['on_tradition_picked', 'tradicion', 'country_event', ['this'], ''],
  ['on_ascension_perk_picked', 'ascension', 'country_event', ['this'], ''],
  ['on_megastructure_built', 'megaestructura', 'country_event', ['this'], `${actor('This')} lugar='[FromFrom.GetName]' objeto='[From.GetName]'`],
  ['on_leader_death', 'lider_muerto', 'country_event', ['this'], `${actor('This')} nombre='[From.GetName]'`],
  ['on_country_destroyed', 'imperio_eliminado', 'country_event', ['this', 'from'], `${actor('This')}`],
];

// Claves de primer nivel, respetando comentarios, cadenas y bloques. No inferirlas de nombres de archivos.
export function clavesSuperiores(texto) {
  const limpio = texto.replace(/"(?:\\.|[^"\\])*"|#[^\n]*/g, s => s.startsWith('#') ? '' : '""');
  const tokens = limpio.match(/[^\s{}=]+|[{}=]/g) ?? [];
  let nivel = 0;
  const claves = [];
  for (let i = 0; i < tokens.length; i++) {
    if (nivel === 0 && tokens[i + 1] === '=' && tokens[i + 2] === '{') claves.push(tokens[i]);
    if (tokens[i] === '{') nivel++;
    if (tokens[i] === '}') nivel--;
  }
  return claves.filter(k => /^[a-z][a-z0-9_]*$/.test(k));
}
async function clavesCarpeta(carpeta) {
  const claves = new Set();
  for (const e of await readdir(carpeta, { withFileTypes: true })) {
    if (e.isFile() && e.name.endsWith('.txt')) for (const k of clavesSuperiores(await readFile(path.join(carpeta, e.name), 'utf8'))) claves.add(k);
  }
  return [...claves].sort();
}
export async function generarSucesos(juego = JUEGO) {
  const on = await readFile(path.join(juego, 'common/on_actions/00_on_actions.txt'), 'utf8');
  const tecnologias = (await clavesCarpeta(path.join(juego, 'common/technology'))).filter(k => k.startsWith('tech_'));
  const tradiciones = (await clavesCarpeta(path.join(juego, 'common/traditions'))).filter(k => k.startsWith('tr_'));
  const ventajas = (await clavesCarpeta(path.join(juego, 'common/ascension_perks'))).filter(k => k.startsWith('ap_'));
  let acciones = '# S3: se suman a los on_actions del juego; no reemplazar los archivos existentes.\n';
  let eventos = 'namespace = ia_sucesos\n# Generado desde el juego instalado con src/stellaris/narracion/generar-sucesos.mjs.\n# Contador común en un sistema persistente: logs únicos aun con planetas homónimos. Sin scripted_effect.\n';
  for (const [i, [accion, tipo, clase, scopes, campos]] of SUCESOS.entries()) {
    if (!new RegExp(`^${accion}\\s*=`, 'm').test(on)) throw new Error('On_action no encontrado: ' + accion);
    const id = `ia_sucesos.${i + 1}`;
    acciones += `${accion} = { events = { ${id} } }\n`;
    let cuerpo = linea(tipo, campos);
    // Probado en vivo 24-11: on_leader_death dispara por decenas de candidatos de la reserva; solo se narra la muerte del
    // gobernante o de un miembro del consejo (is_councilor, docs-juego/triggers.log).
    if (tipo === 'lider_muerto') cuerpo = `if = { limit = { From = { is_councilor = yes } } ${cuerpo} }`;
    if (tipo === 'tecnologia') cuerpo = tecnologias.map(k => `if = { limit = { last_increased_tech = ${k} } ${linea(tipo, `${actor('This')} clave=${k}`)} }`).join('\n');
    if (tipo === 'tradicion' || tipo === 'ascension') {
      const lista = tipo === 'tradicion' ? tradiciones : ventajas;
      const trigger = tipo === 'tradicion' ? 'has_tradition' : 'has_ascension_perk';
      cuerpo = lista.map(k => `if = { limit = { ${trigger} = ${k} NOT = { has_country_flag = ia_s3_${k} } } set_country_flag = ia_s3_${k} ${linea(tipo, `${actor('This')} clave=${k}`)} }`).join('\n');
    }
    eventos += `\n# ${accion}: ver comentario del juego; solo participantes 1-3.\n${clase} = {\n id = ${id}\n hide_window = yes\n is_triggered_only = yes\n trigger = { has_global_flag = ia_arena_lista OR = { ${scopes.map(asiento).join(' ')} } }\n immediate = {\n${cuerpo}\n }\n}\n`;
  }
  acciones += 'on_monthly_pulse = { events = { ia_sucesos.100 } }\n';
  const cifras = { colonias: 'num_owned_colonies', sistemas: 'controlled_systems', naval: 'used_naval_capacity_integer', capacidad: 'max_naval_capacity', flota: 'fleet_power' };
  eventos += `\nevent = {\n id = ia_sucesos.100\n hide_window = yes\n is_triggered_only = yes\n trigger = { has_global_flag = ia_arena_lista }\n immediate = { every_playable_country = { limit = { ${asiento('this')} }\n${Object.entries(cifras).map(([k, v]) => `export_trigger_value_to_variable = { trigger = ${v} variable = ia_s3_${k} }`).join('\n')}
${contador}
set_variable = { which = ia_s3_parcial value = ia_s3_colonias }
multiply_variable = { which = ia_s3_parcial value = 50 }
set_variable = { which = ia_s3_sistemas_puntos value = ia_s3_sistemas }
multiply_variable = { which = ia_s3_sistemas_puntos value = 10 }
change_variable = { which = ia_s3_parcial value = ia_s3_sistemas_puntos }
log = "IA_MARCADOR fecha=[GetDate] n=[event_target:ia_s3_contador.ia_sucesos_n] asiento=[This.ia_asiento] pais='[This.GetName]' ${Object.keys(cifras).map(k => `${k}=[This.ia_s3_${k}]`).join(' ')} puntos_territorio=[This.ia_s3_parcial]"
 } }\n}\n`;
  return { acciones, eventos, claves: { tecnologias, tradiciones, ventajas } };
}
export async function principal() {
  const r = await generarSucesos();
  // Bitácora antes/después de CADA archivo escrito por este generador.
  for (const [archivo, texto] of [
    ['common/on_actions/ia_sucesos_on_actions.txt', r.acciones],
    ['events/ia_sucesos_eventos.txt', r.eventos],
  ]) {
    const { appendFile } = await import('node:fs/promises');
    const bitacora = path.join(repo, 'privado/stellaris-spike/BITACORA.md');
    await appendFile(bitacora, `\n## ${new Date().toISOString()} · Codex · paso S3-2 · empiezo\n${archivo}\n`);
    await writeFile(path.join(repo, 'stellaris-puente/mod/iapuente', archivo), texto);
    await appendFile(bitacora, `\n## ${new Date().toISOString()} · Codex · paso S3-2 · hecho\n${archivo}; claves extraídas del juego, sin ejecución en vivo.\n`);
  }
  console.log(JSON.stringify(Object.fromEntries(Object.entries(r.claves).map(([k,v]) => [k, v.length]))));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) principal().catch(e => { console.error(e.message); process.exitCode = 1; });
