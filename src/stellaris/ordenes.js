import { describirDecreto } from './reglas-decretos.js';

// Triggers y efectos: docs-juego/{effects,triggers}.log; is_at_war_with, has_truce,
// exists, check_variable, set_variable, change_variable y objetivos globales.
// Ningún texto recibido del modelo llega al script: solo constantes y enteros.
// Volcado por run: el mismo texto que el evento ia_puente.1 del mod, en una línea (probado en vivo en F0).
export const EFECTO_VOLCADO = "every_playable_country = { limit = { is_country_type = default OR = { has_country_flag = ia_asiento_1 has_country_flag = ia_asiento_2 has_country_flag = ia_asiento_3 } } change_variable = { which = ia_volcado_n value = 1 } } random_playable_country = { limit = { is_country_type = default OR = { has_country_flag = ia_asiento_1 has_country_flag = ia_asiento_2 has_country_flag = ia_asiento_3 } } log = \"IA_VOLCADO_INICIO fecha=[GetDate] n=[This.ia_volcado_n]\" } clear_global_event_target = ia_s1 clear_global_event_target = ia_s2 clear_global_event_target = ia_s3 every_playable_country = { limit = { is_country_type = default } if = { limit = { has_country_flag = ia_asiento_1 } save_global_event_target_as = ia_s1 } if = { limit = { has_country_flag = ia_asiento_2 } save_global_event_target_as = ia_s2 } if = { limit = { has_country_flag = ia_asiento_3 } save_global_event_target_as = ia_s3 } } every_playable_country = { limit = { is_country_type = default OR = { has_country_flag = ia_asiento_1 has_country_flag = ia_asiento_2 has_country_flag = ia_asiento_3 } } export_trigger_value_to_variable = { trigger = num_owned_planets variable = ia_planetas } export_trigger_value_to_variable = { trigger = empire_size variable = ia_tamano } export_trigger_value_to_variable = { trigger = used_naval_capacity_integer variable = ia_naval } export_resource_stockpile_to_variable = { resource = energy variable = ia_energia } export_resource_stockpile_to_variable = { resource = minerals variable = ia_minerales } export_resource_stockpile_to_variable = { resource = alloys variable = ia_aleaciones } export_resource_income_to_variable = { resource = energy variable = ia_energia_mes } set_variable = { which = ia_guerra value = 0 } if = { limit = { exists = event_target:ia_s1 is_at_war_with = event_target:ia_s1 } change_variable = { which = ia_guerra value = 1 } } if = { limit = { exists = event_target:ia_s2 is_at_war_with = event_target:ia_s2 } change_variable = { which = ia_guerra value = 2 } } if = { limit = { exists = event_target:ia_s3 is_at_war_with = event_target:ia_s3 } change_variable = { which = ia_guerra value = 4 } } set_variable = { which = ia_tregua value = 0 } if = { limit = { exists = event_target:ia_s1 has_truce = event_target:ia_s1 } change_variable = { which = ia_tregua value = 1 } } if = { limit = { exists = event_target:ia_s2 has_truce = event_target:ia_s2 } change_variable = { which = ia_tregua value = 2 } } if = { limit = { exists = event_target:ia_s3 has_truce = event_target:ia_s3 } change_variable = { which = ia_tregua value = 4 } } log = \"IA_ESTADO asiento=[This.ia_asiento] planetas=[This.ia_planetas] tamano=[This.ia_tamano] naval=[This.ia_naval] energia=[This.ia_energia] minerales=[This.ia_minerales] aleaciones=[This.ia_aleaciones] energia_mes=[This.ia_energia_mes] guerra=m[This.ia_guerra] tregua=m[This.ia_tregua] n=[This.ia_volcado_n]\" } clear_global_event_target = ia_s1 clear_global_event_target = ia_s2 clear_global_event_target = ia_s3 random_playable_country = { limit = { is_country_type = default OR = { has_country_flag = ia_asiento_1 has_country_flag = ia_asiento_2 has_country_flag = ia_asiento_3 } } log = \"IA_VOLCADO_FIN n=[This.ia_volcado_n]\" } every_playable_country = { limit = { is_country_type = default NOT = { OR = { has_country_flag = ia_asiento_1 has_country_flag = ia_asiento_2 has_country_flag = ia_asiento_3 } } } log = \"IA_EXTRA pais=[This.GetName]\" }";
// Opciones de política sin policy_flags propios (common/policies/00_policies.txt): se confirman como «ya no militar».
const SIN_BANDERA = new Set(['economic_policy_civilian', 'economic_policy_balanced']);
const PARAMETROS = Object.freeze({
  pausar: [], reanudar: [], velocidad: ['n'], volcar: [], declarar_guerra: ['atacante', 'objetivo'],
  postura: ['asiento', 'tipo'], politica: ['asiento', 'grupo', 'opcion'], edicto: ['asiento', 'clave'],
  firmar_paz: ['asiento', 'objetivo'],
});
function objeto(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
function claves(x, permitidas) { return Object.keys(x).every(k => permitidas.includes(k)); }
const entero = (x, min, max) => Number.isInteger(x) && x >= min && x <= max;

export function validarOrden(orden) {
  if (!objeto(orden) || !claves(orden, ['accion', 'parametros']) ||
      !Object.hasOwn(PARAMETROS, orden.accion)) throw new Error('Orden fuera de la lista blanca');
  const p = orden.parametros ?? {};
  const campos = PARAMETROS[orden.accion];
  if (!objeto(p) || !claves(p, campos) || campos.some(k => !Object.hasOwn(p, k))) throw new Error('Parámetros inválidos');
  if (orden.accion === 'velocidad' && !entero(p.n, 1, 5)) throw new Error('Velocidad inválida: entero de 1 a 5');
  if (orden.accion === 'declarar_guerra' && (!entero(p.atacante, 1, 3) || !entero(p.objetivo, 1, 3) || p.atacante === p.objetivo)) {
    throw new Error('Asientos inválidos: enteros distintos de 1 a 3');
  }
  if (['postura', 'politica', 'edicto', 'firmar_paz'].includes(orden.accion)) {
    if (!entero(p.asiento, 1, 3)) throw new Error('Asiento inválido: entero de 1 a 3');
    const { asiento, ...resto } = p;
    describirDecreto({ accion: orden.accion, ...resto });
    if (orden.accion === 'firmar_paz' && p.objetivo === asiento) throw new Error('Asientos inválidos: enteros distintos de 1 a 3');
  }
  return { accion: orden.accion, parametros: Object.fromEntries(campos.map(k => [k, p[k]])) };
}

export function crearArchivoOrdenes(ordenes) {
  if (!Array.isArray(ordenes) || !ordenes.length || ordenes.length > 100) throw new Error('Se requieren de 1 a 100 órdenes');
  // Primero se valida TODO el lote; un error no deja un archivo parcialmente válido.
  return ordenes.map(validarOrden).map(({ accion, parametros: p }) => {
    if (accion === 'pausar') return 'game_paused true';
    if (accion === 'reanudar') return 'game_paused false';
    if (accion === 'velocidad') return 'game_speed ' + p.n;
    if (accion === 'volcar') return 'effect = { ' + EFECTO_VOLCADO + ' }';
    if (['postura', 'politica', 'edicto'].includes(accion)) {
      const { asiento, ...resto } = p;
      const { valor, grupo } = describirDecreto({ accion, ...resto });
      const efecto = accion === 'postura' ? 'set_ai_personality = ' + valor.clave
        : accion === 'edicto' ? 'add_edict = ' + valor.clave
        : 'set_policy = { policy = ' + grupo.clave + ' option = ' + valor.clave + ' cooldown = no }';
      // Confirmación en la misma línea (verificación en vivo 23-11: set_policy puede no aplicarse).
      const comprobacion = accion === 'postura' ? 'has_ai_personality = ' + valor.clave
        : accion === 'edicto' ? 'has_edict = ' + valor.clave
        : SIN_BANDERA.has(valor.clave) ? 'NOT = { has_policy_flag = economic_policy_military }'
        : 'has_policy_flag = ' + valor.clave;
      const linea = estado => 'log = "IA_DEC accion=' + accion + ' asiento=' + asiento + ' valor=' + valor.clave + ' estado=' + estado + '"';
      return 'effect = { every_playable_country = { limit = { has_country_flag = ia_asiento_' + asiento +
        ' } ' + efecto + ' if = { limit = { ' + comprobacion + ' } ' + linea('aplicada') + ' } else = { ' + linea('no_aplicada') + ' } } }';
    }
    if (accion === 'firmar_paz') {
      // Guardar el propio país fuera del ámbito war; sin root/prev ambiguos.
      return 'effect = { clear_global_event_target = ia_objetivo clear_global_event_target = ia_propio every_playable_country = { limit = { has_country_flag = ia_asiento_' +
        p.objetivo + ' } save_global_event_target_as = ia_objetivo every_playable_country = { limit = { has_country_flag = ia_asiento_' +
        p.asiento + ' } save_global_event_target_as = ia_propio every_war = { limit = { any_war_participant = { is_same_value = event_target:ia_objetivo } } remove_war_participant = event_target:ia_propio } set_truce = { target = event_target:ia_objetivo type = war } if = { limit = { NOT = { is_at_war_with = event_target:ia_objetivo } has_truce = event_target:ia_objetivo } log = "IA_DEC accion=firmar_paz asiento=' +
        p.asiento + ' objetivo=' + p.objetivo + ' estado=aplicada" } else = { log = "IA_DEC accion=firmar_paz asiento=' +
        p.asiento + ' objetivo=' + p.objetivo + ' estado=no_aplicada" } } } clear_global_event_target = ia_objetivo clear_global_event_target = ia_propio }';
    }
    // Se limpia el objetivo para que un asiento ausente nunca reutilice uno anterior.
    return 'effect = { clear_global_event_target = ia_objetivo every_playable_country = { limit = { has_country_flag = ia_asiento_' + p.objetivo +
      ' } save_global_event_target_as = ia_objetivo every_playable_country = { limit = { has_country_flag = ia_asiento_' + p.atacante +
      ' } declare_war = { target = event_target:ia_objetivo attacker_war_goal = wg_conquest } if = { limit = { is_at_war_with = event_target:ia_objetivo } log = "IA_DEC accion=declarar_guerra atacante=' +
      p.atacante + ' objetivo=' + p.objetivo + ' estado=aplicada" } else = { log = "IA_DEC accion=declarar_guerra atacante=' +
      p.atacante + ' objetivo=' + p.objetivo + ' estado=no_aplicada" } } } clear_global_event_target = ia_objetivo }';
  }).join('\n');
}
