import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { CATALOGO_DISENO as d } from '../../stellaris/diseno-imperio.js';
import { CATALOGO_DECRETOS as c } from '../../stellaris/reglas-decretos.js';
import { generarEscenario, generarInicializadores } from '../../stellaris/escenario.js';
import { parsearClausewitz } from '../../stellaris/lector-sav.js';
const juego = 'C:/Program Files (x86)/Steam/steamapps/common/Stellaris';
const leer = relativa => readFile(path.join(juego, relativa), 'utf8');
// Los bloques de las bases consultadas cierran en columna cero. Solo se leen
// entradas seleccionadas, no se incorpora contenido propietario al repositorio.
const bloque = (texto, clave) => {
  const inicio = texto.indexOf(clave + ' = {');
  assert.ok(inicio >= 0, 'No existe clave fuente: ' + clave);
  const fin = texto.indexOf('\n}', inicio);
  assert.ok(fin >= 0, 'Bloque fuente sin cierre: ' + clave);
  return parsearClausewitz(texto.slice(inicio, fin + 2))[clave];
};
async function instalado(t) {
  try { await access(juego); return true; } catch { t.skip('Sin instalación local de Stellaris; comprobar fuentes al actualizar el juego'); return false; }
}

test('catálogos contrastados con archivos locales: claves, costes, éticas, retratos y requisitos', async t => {
  if (!await instalado(t)) return;
  const cache = new Map();
  async function fuente(entrada) {
    const ruta = entrada.fuente.archivo;
    if (!cache.has(ruta)) cache.set(ruta, await leer(ruta));
    return bloque(cache.get(ruta), entrada.clave);
  }
  for (const e of Object.values(d.eticas)) {
    const x = await fuente(e);
    assert.equal(x.cost, e.coste); assert.equal(x.category, e.categoria);
  }
  const eticasPorClave = Object.fromEntries(Object.entries(d.eticas).map(([k, v]) => [v.clave, k]));
  for (const a of Object.values(d.autoridades)) {
    const x = await fuente(a);
    const prohibidas = [x.possible.ethics.NOR].flat().flatMap(n => n.value).filter(k => k in eticasPorClave).map(k => eticasPorClave[k]);
    assert.deepEqual(prohibidas, a.prohibe_eticas);
  }
  for (const r of Object.values(d.rasgos)) {
    const x = await fuente(r);
    assert.equal(x.cost, 1); assert.ok(x.allowed_archetypes.includes('BIOLOGICAL'));
    assert.deepEqual(x.opposites, r.excluye_claves);
  }
  const retratos = parsearClausewitz(await leer('common/portrait_sets/00_portrait_sets.txt'));
  for (const cl of Object.values(d.clases)) {
    const x = await fuente(cl);
    assert.equal(x.archetype, 'BIOLOGICAL'); assert.equal(x.trait, 'trait_organic');
    assert.equal(x.graphical_culture, cl.cultura);
    assert.ok(Object.values(retratos).some(r => r.species_class === cl.clave && r.portraits.includes(cl.retrato)));
  }
  const autoridadesPorClave = Object.fromEntries(Object.entries(d.autoridades).map(([k, v]) => [v.clave, k]));
  for (const civ of Object.values(d.civicos)) {
    const x = await fuente(civ);
    assert.equal(x.potential.ethics.NOT.value, 'ethic_gestalt_consciousness');
    assert.equal(x.potential.authority.NOT.value, 'auth_corporate');
    assert.ok(!x.potential.host_has_dlc);
    if (x.possible?.authority?.OR) assert.deepEqual(x.possible.authority.OR.value.map(k => autoridadesPorClave[k]), civ.autoridades);
    if (x.possible?.ethics?.OR) assert.deepEqual(x.possible.ethics.OR.value.filter(k => k in eticasPorClave).map(k => eticasPorClave[k]), civ.requiere_alguna_etica);
    if (x.possible?.ethics?.NOR) assert.deepEqual(x.possible.ethics.NOR.value.filter(k => k in eticasPorClave).map(k => eticasPorClave[k]), civ.prohibe_eticas);
    const exclusiones = [x.possible?.civics?.NOT?.value, x.possible?.civics?.NOR?.value].flat().filter(Boolean);
    assert.deepEqual(exclusiones, civ.excluye_claves ?? []);
    if (x.possible?.is_nomadic !== undefined) assert.equal(x.possible.is_nomadic, 'no');
  }
  for (const v of [...Object.values(c.postura), ...Object.values(c.edicto), c.diplomacia.declarar_guerra]) await fuente(v);
  for (const g of Object.values(c.politica)) {
    const x = await fuente(g);
    for (const v of Object.values(g.opciones)) assert.ok(x.option.some(o => o.name === v.clave));
  }
  for (const a of Object.values(d.autoridades)) bloque(await leer('common/governments/01_authority_governments.txt'), a.gobierno);
  bloque(await leer('common/governments/civics/00_origins.txt'), d.fijos.origen);
  bloque(await leer('common/traits/02_species_traits_basic_characteristics.txt'), 'trait_organic');
  bloque(await leer('common/traits/01_species_traits_habitability.txt'), 'trait_pc_continental_preference');
});

test('sintaxis del escenario/inicializadores y efectos diplomáticos documentada localmente', async t => {
  if (!await instalado(t)) return;
  const estatico = await leer('map/setup_scenarios/static_galaxy_example.txt'), tiny = await leer('map/setup_scenarios/tiny.txt');
  const escenario = parsearClausewitz(generarEscenario()).static_galaxy_scenario;
  assert.ok(estatico.includes('static_galaxy_scenario = {'));
  for (const k of Object.keys(escenario)) assert.match(estatico + tiny, new RegExp('\\b' + k + '\\s*='), k);
  // name y usage = custom_empire: inicializadores de imperios predefinidos (probado en vivo 23-11: empire_init los oculta).
  const originales = await leer('common/solar_system_initializers/empire_initializers.txt') + await leer('common/solar_system_initializers/prescripted_species_systems.txt');
  const init = parsearClausewitz(generarInicializadores()).ia_casa_1_init;
  for (const k of Object.keys(init)) assert.match(originales, new RegExp('\\b' + k + '\\s*='), k);
  for (const p of init.planet) for (const k of Object.keys(p)) assert.match(originales, new RegExp('\\b' + k + '\\s*='), k);
  let efectos, triggers, ambitos;
  try {
    [efectos, triggers, ambitos] = await Promise.all(['effects', 'triggers', 'scopes'].map(k => readFile('privado/stellaris-spike/docs-juego/' + k + '.log', 'utf8')));
  } catch (e) { if (e.code === 'ENOENT') { t.skip('Sin docs-juego local'); return; } throw e; }
  for (const k of ['set_ai_personality', 'set_policy', 'add_edict', 'declare_war', 'every_war', 'remove_war_participant', 'set_truce', 'save_global_event_target_as', 'clear_global_event_target', 'set_variable', 'change_variable', 'set_star_flag', 'remove_country_flag', 'every_playable_country']) assert.ok(efectos.includes(k + ' -'), k);
  for (const k of ['is_at_war_with', 'has_truce', 'is_same_value', 'any_war_participant', 'exists', 'has_star_flag', 'check_variable']) assert.ok(triggers.includes(k + ' -'), k);
  for (const k of ['capital_scope', 'solar_system']) assert.ok(ambitos.includes(k + ' -'), k);
});
