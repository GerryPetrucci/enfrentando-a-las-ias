// Fuentes: map/setup_scenarios/static_galaxy_example.txt (incluido spawn_design),
// tiny.txt (parámetros), common/solar_system_initializers/empire_initializers.txt.
// sc_g y planetas: common/{star_classes/00_star_classes,planet_classes/00_planet_classes}.txt.
// Plantillas natales iguales; los efectos base de generación conservan el azar interno del juego.
export function crearEscenario() {
  const sistemas = [], hiperlaneas = [];
  for (let sector = 0; sector < 3; sector++) {
    for (let anillo = 0; anillo < 4; anillo++) {
      for (let columna = 0; columna < 4; columna++) {
        const local = anillo * 4 + columna, id = sector * 16 + local;
        const angulo = (-36 + columna * 24 + sector * 120) * Math.PI / 180;
        const radio = 50 * (anillo + 1);
        sistemas.push({ id, sector, local, x: Number((radio * Math.cos(angulo)).toFixed(9)), y: Number((radio * Math.sin(angulo)).toFixed(9)), natal: local === 14 ? sector + 1 : null });
        if (columna < 3) hiperlaneas.push([id, id + 1]);
        if (anillo < 3) hiperlaneas.push([id, id + 4]);
      }
    }
    hiperlaneas.push([sector * 16 + 3, ((sector + 1) % 3) * 16]);
  }
  return { nombre: 'ia_arena', sistemas, hiperlaneas };
}

export function generarEscenario() {
  const { sistemas, hiperlaneas } = crearEscenario();
  return `# Generado por src/stellaris/escenario.js; no editar a mano.
# Sintaxis del ejemplo estático oficial de Stellaris 4.6.0.
# Tormentas y monstruos: sin clave de apagado comprobada; verificar en vivo.
static_galaxy_scenario = {
 name = "ia_arena"
 priority = 5
 supports_shape = elliptical
 core_radius = 0
 num_empires = { min = 2 max = 2 }
 num_empire_default = 2
 humans_replace_ai_slots = no
 fallen_empire_default = 0
 fallen_empire_max = 0
 marauder_empire_default = 0
 marauder_empire_max = 0
 nomad_empire_default = 0
 nomad_empire_max = 0
 advanced_empire_default = 0
 colonizable_planet_odds = 1.0
 primitive_odds = 0.0
 crisis_strength = 0.0
 num_wormhole_pairs = { min = 0 max = 0 }
 num_wormhole_pairs_default = 0
 num_gateways = { min = 0 max = 0 }
 num_gateways_default = 0
 random_hyperlanes = no
 ${sistemas.map(s => 'system = { id = "' + s.id + '" name = "" position = { x = ' + s.x + ' y = ' + s.y + ' } initializer = ' + (s.natal ? 'ia_casa_' + s.natal + '_init spawn_design = ia_modelo_' + s.natal : 'ia_neutro_init') + ' }').join('\n ')}
 ${hiperlaneas.map(([a, b]) => 'add_hyperlane = { from = "' + a + '" to = "' + b + '" }').join('\n ')}
}\n`;
}

export function generarInicializadores() {
  // flags e init_effect existen en los inicializadores base; sin neighbor_system
  // que pudiera añadir sistemas fuera del grafo rotado.
  const natal = n => `ia_casa_${n}_init = {
 class = "sc_g"
 name = "ia_modelo_${n}_sistema"
 usage = custom_empire
 flags = { empire_home_system ia_casa_${n} }
 init_effect = { set_star_flag = ia_casa_${n} generate_home_system_resources = yes }
 planet = { count = 1 class = star orbit_distance = 0 orbit_angle = 1 size = 25 has_ring = no }
 planet = { count = 1 class = pc_barren orbit_distance = 30 orbit_angle = 60 size = 12 }
 planet = {
  count = 1 orbit_distance = 30 home_planet = yes class = ideal_planet_class
  orbit_angle = 120 size = 20 deposit_blockers = none modifiers = none
  init_effect = { generate_empire_home_planet = yes prevent_anomaly = yes }
 }
 planet = { count = 1 class = pc_gas_giant orbit_distance = 40 orbit_angle = 180 size = 25 }
}\n`;
  return '# Generado; fuentes: empire_initializers.txt y efectos base de 01_start_of_game_effects.txt.\n' + [1, 2, 3].map(natal).join('\n') + `
ia_neutro_init = {
 class = "sc_g"
 planet = { count = 1 class = star orbit_distance = 0 orbit_angle = 1 size = 25 has_ring = no }
 planet = {
  count = 1 class = pc_continental orbit_distance = 60 orbit_angle = 120 size = 16
  deposit_blockers = none modifiers = none init_effect = { prevent_anomaly = yes }
 }
}\n`;
}
