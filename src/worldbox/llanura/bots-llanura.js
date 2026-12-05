import { crearRng, seedDesdeTexto } from '../../rng.js';
import { exigir } from '../util.js';
import { CATALOGO_ERA, NINGUNO, biomasValidosPara, razasOfrecidas } from '../era/reglas-era.js';
import { evaluarInicio } from './reglas-llanura.js';

// Participantes sin API del formato «llanura» (pruebas, ensayos y bots). No llaman modelos, no leen .env y no usan la red.
//   bot-llanura-militar   : enanos con mythril sobre pasto; bendice en el desarrollo y en la guerra maldice, incendia y crea unidades.
//   bot-llanura-economico : enanos con oro sobre pasto; dona recursos y crea unidades (en la guerra tambien maldice).
//   bot-llanura-aleatorio : elecciones al azar (RNG con semilla) que cumplen el reglamento.
//   bot-llanura-roto      : siempre responde texto que no es JSON (prueba la correccion, la jugada por defecto y las infracciones).
// Los dos bots juegan con la MISMA raza para que el duelo sea parejo (19-11-2026, partidas cortas con el juego real: orcos contra humanos ganaban los orcos 7 de 8; enanos contra humanos, 5 de 5;
// humanos contra humanos ganaba el segundo participante 12 de 15; ENANOS contra ENANOS salio 3 a 3). El humano es de las razas mas debiles. Se cambia con --raza-a / --raza-b.
export const RAZA_DE_LOS_BOTS = 'dwarf';
// Bots de DIAGNOSTICO (20-11-2026, busqueda del sesgo de asiento): juegan como el militar (eleccion y desarrollo), pero en la guerra gastan sus 4 puntos SOLO en una accion
// (dos veces: maldecir, incendiar o crear unidades) o no hacen nada (pasivo). Sirven para saber cual de las acciones de guerra inclina el resultado. Ver herramientas/worldbox-sesgo.mjs.
const SOLO_GUERRA = { 'bot-llanura-guerra-maldecir': 'maldecir', 'bot-llanura-guerra-incendiar': 'incendiar', 'bot-llanura-guerra-unidades': 'crear_unidades', 'bot-llanura-guerra-pasivo': 'esperar' };
export const BOTS_LLANURA = ['bot-llanura-militar', 'bot-llanura-economico', 'bot-llanura-aleatorio', 'bot-llanura-roto', ...Object.keys(SOLO_GUERRA)];
const respuesta = (actions, frase) => JSON.stringify({ actions, reasoning_summary: frase });

// `opciones.raza`, `opciones.bioma` y `opciones.mineral` cambian la eleccion de los bots militar y economico (y de los de diagnostico) para probar emparejamientos
// (21-11-2026: prueba de biomas); lo que no se pasa queda como el bot lo elige. Una combinacion fuera del reglamento (presupuesto, compatibilidad) se rechaza al crear el bot.
export function crearBotLlanura(nombreBot, semilla = 1, opciones = {}) {
  exigir(BOTS_LLANURA.includes(nombreBot), 'bot_desconocido');
  const rng = crearRng(seedDesdeTexto(`${semilla}:${nombreBot}`));
  const soloGuerra = SOLO_GUERRA[nombreBot], nombre = soloGuerra ? 'bot-llanura-militar' : nombreBot;
  const fija = base => ({ raza: opciones.raza ?? RAZA_DE_LOS_BOTS, mineral: opciones.mineral ?? base, bioma: opciones.bioma ?? 'biome_grass' });
  const eleccionFija = nombre === 'bot-llanura-militar' ? fija('mineral_mythril') : nombre === 'bot-llanura-economico' ? fija('mineral_gold') : null;
  if (eleccionFija && (opciones.bioma !== undefined || opciones.mineral !== undefined)) exigir(evaluarInicio(eleccionFija).ok, 'argumento_invalido');
  return async ctx => {
    const { llamada, presupuesto: pr } = ctx;
    if (soloGuerra && llamada.tipo !== 'eleccion' && llamada.fase === 'guerra') {
      const orden = [];
      const veces = soloGuerra === 'esperar' ? 0 : soloGuerra === 'crear_unidades' ? Math.min(2, Math.floor(pr.unidades_restantes / 5)) : Math.min(2, pr.poderes_restantes);
      for (let i = 0; i < Math.min(veces, 2); i++) orden.push(soloGuerra === 'crear_unidades' ? { action: 'crear_unidades', parameters: { cantidad: 5 } } : { action: soloGuerra, parameters: { objetivo: ctx.rival_id, gotas: 3 } });
      return orden.length ? respuesta(orden, `Intervención de guerra de ${nombreBot}.`) : respuesta([{ action: 'esperar', parameters: {} }], `${nombreBot} espera.`);
    }
    if (nombre === 'bot-llanura-roto') return '{invalido';
    if (llamada.tipo === 'eleccion') {
      let parametros;
      if (eleccionFija) parametros = eleccionFija;
      else {
        const razas = razasOfrecidas();
        for (let i = 0; i < 200; i++) {
          const raza = razas[Math.floor(rng() * razas.length)].id, validos = biomasValidosPara(raza);
          parametros = { raza, mineral: CATALOGO_ERA.minerales[Math.floor(rng() * CATALOGO_ERA.minerales.length)].id, bioma: rng() < 0.5 ? validos[Math.floor(rng() * validos.length)] : NINGUNO };
          if (evaluarInicio(parametros).ok) break;
        }
      }
      return respuesta([{ action: 'elegir_inicio', parameters: parametros }], `Elección de ${nombre}.`);
    }
    const guerra = llamada.fase === 'guerra', rival = ctx.rival_id;
    const orden = [];
    let puntos = pr.puntos_accion, acciones = pr.max_acciones;
    const poner = (a, costo) => { if (acciones > 0 && costo <= puntos) { orden.push(a); puntos -= costo; acciones--; return true; } return false; };
    if (nombre === 'bot-llanura-aleatorio') {
      const candidatas = [{ action: 'crear_unidades', parameters: { cantidad: 1 + Math.floor(rng() * 5) } }, { action: 'donar_recursos', parameters: { recurso: ['wood', 'stone', 'gold', 'common_metals'][Math.floor(rng() * 4)], cantidad: 1 + Math.floor(rng() * 10) } },
        { action: 'bendecir', parameters: { gotas: 1 + Math.floor(rng() * 3) } }, ...(guerra ? [{ action: 'maldecir', parameters: { objetivo: rival, gotas: 1 + Math.floor(rng() * 3) } }] : [])];
      const costos = { crear_unidades: 2, donar_recursos: 1, bendecir: 1, maldecir: 2 };
      for (const c of candidatas.sort(() => rng() - 0.5)) { if (rng() < 0.6) poner(c, costos[c.action]); }
    } else if (nombre === 'bot-llanura-militar') {
      if (guerra) { if (pr.poderes_restantes > 0) poner({ action: 'maldecir', parameters: { objetivo: rival, gotas: 3 } }, 2); if (pr.poderes_restantes > 1) poner({ action: 'incendiar', parameters: { objetivo: rival, gotas: 3 } }, 2); }
      if (pr.unidades_restantes > 0) poner({ action: 'crear_unidades', parameters: { cantidad: Math.min(5, pr.unidades_restantes) } }, 2);
      if (!guerra && pr.poderes_restantes > 0) poner({ action: 'bendecir', parameters: { gotas: 3 } }, 1);
    } else {
      // Economico: dona y crea unidades en el desarrollo; en la guerra tambien maldice (los mismos 4 puntos que el militar, repartidos en maldicion + unidades) para que el duelo sea parejo (19-11-2026: el militar ganaba 7 de 8).
      if (guerra) { if (pr.poderes_restantes > 0) poner({ action: 'maldecir', parameters: { objetivo: rival, gotas: 3 } }, 2); }
      else if (pr.donado_restante > 0) poner({ action: 'donar_recursos', parameters: { recurso: 'wood', cantidad: Math.min(10, pr.donado_restante) } }, 1);
      if (pr.unidades_restantes > 0) poner({ action: 'crear_unidades', parameters: { cantidad: Math.min(5, pr.unidades_restantes) } }, 2);
    }
    return orden.length ? respuesta(orden, `Intervención ${llamada.fase} de ${nombre}.`) : respuesta([{ action: 'esperar', parameters: {} }], `${nombre} espera.`);
  };
}
