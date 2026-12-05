#!/usr/bin/env node
// Paquete de piloto del video por tramos de WorldBox «llanura» (fase F3 de privado/planes/worldbox-video-por-tramos-plan-2026-11-18.md), a partir de los archivos de UNA partida
// (eventos.jsonl y linea-de-tiempo.json que deja correr-llanura.js):
//   · tarjetas dinamicas en PNG, 16:9 y 9:16 (elecciones, cada intervencion y el resultado), junto con las estaticas (siete) en la misma carpeta;
//   · guia-de-cortes.md: el minuto:segundo del VIDEO de cada hito, con la tarjeta que le toca y si el tramo es seguro para el gancho o revela el resultado;
//   · hoja-de-narracion.md: los hechos y cifras reales de cada pieza de la escaleta, como apoyo para tu voz (no es un guion).
// No llama a ningun modelo, no sube nada y no gasta saldo. Los archivos de la partida se leen, no se modifican.
//
//   node herramientas/worldbox-guia.mjs --auditar=data/pruebas/worldbox/<partida>   (solo la auditoria de aislamiento: leyes aplicadas, fauna y caidas antes de la guerra)
//   node herramientas/worldbox-guia.mjs --carpeta=data/pruebas/worldbox/<partida> [--desfase=SEGUNDOS] [--salida=CARPETA] [--captura=PNG] [--solo-textos] [--chrome=RUTA]
//
// --carpeta       la carpeta de la partida (la que tiene eventos.jsonl y linea-de-tiempo.json)
// --desfase       segundos del VIDEO en que ocurre «Listo para grabar» (0 si pulsaste grabar justo ahi; si pulsaste antes, los segundos de mas al principio). tiempo del video = t_real_s + desfase
// --salida        por omision grabaciones/listos/worldbox/<fecha>_seed-<seed>/ (dentro: tarjetas/, guia-de-cortes.md, hoja-de-narracion.md)
// --captura       PNG del mapa real para la tarjeta estatica «mapa» (ver docs/worldbox-grabacion.md)
// --solo-textos   no abre el navegador: solo la guia y la hoja

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CATALOGO_ERA } from '../src/worldbox/llanura/reglas-llanura.js';
import { resolverPresentacion } from '../src/worldbox/era/presentacion-era.js';
import { modeloTarjetasEstaticas, renderizarTarjeta, direccionDeDatosDeCaptura } from './worldbox-tarjetas.mjs';
import { servirWeb } from './gancho-imagen.mjs';
import { buscarChrome } from './capturar-escena.mjs';
import { TARJETAS_ESTATICAS, FORMATOS_TARJETA, tarjetasDinamicas, nombreDeTarjeta } from '../web/casino/worldbox-tarjetas.js';

const num = (n) => Number(n).toLocaleString('es-MX', { maximumFractionDigits: 1 });
const nombreDe = (lista, id) => lista.find((x) => x.id === id)?.nombre ?? id;
const RECURSOS = { wood: 'madera', stone: 'piedra', gold: 'oro', common_metals: 'metales comunes' };
const CAUSAS = { guerra: 'cayó en la guerra', antes_de_la_guerra: 'se extinguió antes de la guerra' };

// ---- Lo que dicen las acciones --------------------------------------------------------------------------------------------------------------------
export function textoDeAccion(a) {
  const p = a.parameters ?? {};
  switch (a.action) {
    case 'crear_unidades': return `Crea ${p.cantidad} unidades`;
    case 'donar_recursos': return `Dona ${p.cantidad} de ${RECURSOS[p.recurso] ?? p.recurso}`;
    case 'bendecir': return `Bendice a los suyos (${p.gotas} gotas)`;
    case 'maldecir': return `Maldice al rival (${p.gotas} gotas)`;
    case 'incendiar': return `Incendia al rival (${p.gotas} gotas)`;
    case 'esperar': return 'Espera';
    default: return a.action;
  }
}

// Cada accion con lo que paso al ejecutarla (las ejecuciones van en el mismo orden).
export function accionesConResultado(acciones = [], ejecuciones = []) {
  return acciones.map((a, i) => {
    const e = ejecuciones[i];
    const rechazada = e?.resultado === 'rechazada';
    const sinEfecto = e?.resultado === 'sin_efecto' && a.action !== 'esperar';
    return { texto: textoDeAccion(a), rechazada, nota: rechazada ? `El motor la rechazó (${e.codigo})` : sinEfecto ? `Sin efecto (${e.codigo})` : '' };
  });
}

// ---- El modelo de una partida ---------------------------------------------------------------------------------------------------------------------
// eventos: el contenido de eventos.jsonl (arreglo de objetos); linea: el documento de linea-de-tiempo.json.
export function modeloDePartida({ eventos, linea, catalogo = CATALOGO_ERA }) {
  const inicio = eventos.find((e) => e.tipo === 'inicio');
  if (!inicio) throw new Error('La partida no tiene evento «inicio»: no es una partida de llanura completa.');
  const fin = eventos.find((e) => e.tipo === 'fin') ?? null;
  const pres = resolverPresentacion({ participantes: inicio.participantes.map((x) => ({ id: x.id, modelo: x.modelo })) });
  const nom = (id) => pres.porId[id]?.nombre ?? id;
  const color = (id) => pres.porId[id]?.color_marca ?? '#e0b25c';
  const razones = new Map((linea?.eventos ?? []).filter((e) => e.tipo === 'llamada').map((e) => [`${e.modelo}|${e.llamada}`, e.frase ?? '']));
  const eleccionDe = (id) => {
    const e = (eventos.find((x) => x.tipo === 'eleccion')?.elecciones ?? fin?.elecciones ?? {})[id] ?? {};
    return { raza: nombreDe(catalogo.razas, e.raza), mineral: nombreDe(catalogo.minerales, e.mineral), bioma: nombreDe(catalogo.biomas, e.bioma ?? 'biome_grass') };
  };
  const participantes = inicio.participantes.map((x) => ({ id: x.id, modelo: x.modelo, nombre: nom(x.id), color: color(x.id), eleccion: eleccionDe(x.id), razon: razones.get(`${x.id}|1`) ?? '' }));

  // Intervenciones: una tarjeta por llamada (numero >= 2), con el lado de cada participante que decidio.
  const porLlamada = new Map();
  for (const e of eventos.filter((x) => x.tipo === 'intervencion')) {
    if (!porLlamada.has(e.llamada)) porLlamada.set(e.llamada, { llamada: e.llamada, fase: e.fase, anio: e.anio, lados: [] });
    porLlamada.get(e.llamada).lados.push({ id: e.participant_id, nombre: nom(e.participant_id), color: color(e.participant_id), acciones: accionesConResultado(e.acciones, e.ejecuciones), razon: razones.get(`${e.participant_id}|${e.llamada}`) ?? '' });
  }
  const omitidas = eventos.filter((e) => e.tipo === 'intervencion_omitida').map((e) => ({ llamada: e.llamada, fase: e.fase, indice: e.indice, anio: e.anio, motivo: e.motivo }));
  const contador = {};
  const totalFase = { desarrollo: 0, guerra: 0 };
  for (const h of inicio.config?.calendario ?? []) if (h.tipo === 'intervencion') totalFase[h.fase] = h.de;
  const intervenciones = [...porLlamada.values()].sort((a, b) => a.llamada - b.llamada).map((h, i) => {
    contador[h.fase] = (contador[h.fase] ?? 0) + 1;
    h.lados.sort((a, b) => participantes.findIndex((p) => p.id === a.id) - participantes.findIndex((p) => p.id === b.id));
    return { ...h, orden: i + 1, indice: contador[h.fase], de: totalFase[h.fase] || contador[h.fase] };
  });

  const series = eventos.filter((e) => e.tipo === 'anio').map((e) => ({ anio: e.anio, civilizaciones: e.civilizaciones, puntos: e.puntos }));
  const anioMuro = fin?.anio_caida_muro ?? inicio.config?.partida?.anioMuro ?? null;
  const anioLimite = inicio.config?.partida?.anioLimite ?? null;

  let resultado = null;
  if (fin) {
    // La causa de una eliminacion viaja en su evento `civilizacion_eliminada`; la lista del evento `fin` puede no traerla (medido con una partida real del 18-11-2026).
    const elim = new Map((fin.eliminaciones ?? []).map((e) => [e.id, e]));
    for (const e of eventos.filter((x) => x.tipo === 'civilizacion_eliminada')) elim.set(e.id, { ...elim.get(e.id), ...e });
    const snap = new Map((fin.snapshot ?? []).map((s) => [s.id, s]));
    const filas = (fin.clasificacion ?? []).map((c) => {
      const s = snap.get(c.id) ?? {}, e = elim.get(c.id);
      return { id: c.id, nombre: nom(c.id), color: color(c.id), puesto: c.puesto,
        puntos: e ? 'Eliminada' : `${num(c.puntos ?? fin.puntos?.[c.id] ?? 0)} puntos`,
        estado: e ? (CAUSAS[e.causa] ? `Año ${e.anio}: ${CAUSAS[e.causa]}` : `Eliminada en el año ${e.anio}`) : (c.estado === 'ganadora' ? 'Ganadora' : 'Viva al final'),
        detalle: s.poblacion !== undefined ? `Población ${num(s.poblacion)} · Ciudades ${num(s.ciudades)} · Territorio ${num(s.territorio)} · Ejército ${num(s.ejercito)} · Edificios ${num(s.edificios)}` : '' };
    });
    const motivo = fin.razon === 'limite_anios' ? `Llegó el año ${fin.anio}: decidió el puntaje.`
      : fin.razon === 'eliminacion' ? `Solo quedó una civilización viva en el año ${fin.anio}.`
        : `La partida terminó en el año ${fin.anio} por «${String(fin.razon).replaceAll('_', ' ')}».`;
    resultado = { ganador: fin.ganador ? nom(fin.ganador) : null, ganadorId: fin.ganador ?? null, razon: fin.razon, anio: fin.anio, motivo, filas, completo: fin.completo === true };
  }
  const fecha = (eventos.find((e) => e.timestamp)?.timestamp ?? new Date().toISOString()).slice(0, 10);
  return { fecha, semilla: inicio.config?.semilla ?? null, rules_version: inicio.config?.rules_version ?? null, anioMuro, anioLimite, participantes, intervenciones, omitidas, series, resultado };
}

// ---- Guia de cortes -------------------------------------------------------------------------------------------------------------------------------
// ¿Que tan seguro es un hito para el gancho (los primeros ~10 s, que no deben revelar el resultado)?
//   revela: dice quien gana o quien cae; sugiere: durante la guerra deja ver quien va ganando; seguro: el resto.
export function clasificarGancho(e) {
  if (['fin', 'eliminacion'].includes(e.tipo) || /^Gana\b/.test(e.descripcion ?? '')) return 'revela';
  if (['ciudad_conquistada', 'ciudad_destruida', 'reino_cae', 'reino_partido', 'guerra_civil', 'paz'].includes(e.tipo)) return 'sugiere';
  return 'seguro';
}
export const ETIQUETA_GANCHO = { seguro: 'seguro para el gancho', sugiere: 'puede sugerir quién va ganando', revela: 'REVELA el resultado' };

export const mmss = (s) => {
  if (!Number.isFinite(s)) return '—';
  const t = Math.max(0, Math.round(s)), m = Math.floor(t / 60);
  return `${m}:${String(t % 60).padStart(2, '0')}`;
};

// Los textos de la linea de tiempo pueden traer los ids de la partida («f1», «f2») en vez del nombre del modelo: se traducen para que nunca se lea ni se escriba «f1».
export const conNombres = (texto, partida) => partida.participantes.reduce((t, p) => t.replace(new RegExp(`\\b${p.id}\\b`, 'g'), p.nombre), String(texto ?? ''));

// Hitos del video en orden, con el segundo del VIDEO (t_real_s + desfase) y la tarjeta que le toca. Una fila por llamada (no una por modelo).
export function hitosDeVideo(partida, linea, { desfase = 0 } = {}) {
  const v = (e) => (Number.isFinite(e.t_real_s) ? e.t_real_s + desfase : null);
  const filas = [];
  const vistas = new Set();
  for (const e of linea.eventos ?? []) {
    if (e.previo || e.importancia === 'baja' || e.tipo === 'velocidad') continue;
    if (e.tipo === 'llamada') {
      if (vistas.has(e.llamada)) continue;
      vistas.add(e.llamada);
      const it = partida.intervenciones.find((i) => i.llamada === e.llamada);
      filas.push({ t: v(e), anio: e.anio, hito: e.llamada === 1 ? 'Elecciones iniciales' : it ? `Intervención ${it.indice} de ${it.fase}` : `Intervención (llamada ${e.llamada})`,
        tarjeta: e.llamada === 1 ? 'elecciones' : it ? `intervencion-${it.orden}` : null, gancho: 'seguro' });
      continue;
    }
    filas.push({ t: v(e), anio: e.anio, hito: conNombres(e.descripcion ?? e.tipo, partida), tarjeta: e.tipo === 'fin' ? 'resultado' : null, gancho: clasificarGancho(e) });
  }
  // El juego repite un mismo evento varias veces en el mismo instante (p. ej. tres reinos nuevos a la vez): una sola fila con «×N».
  const unidas = [];
  for (const f of filas) {
    const previa = unidas.find((u) => u.t === f.t && u.anio === f.anio && u.baseHito === f.hito && u.gancho === f.gancho && !u.tarjeta && !f.tarjeta);
    if (previa) { previa.veces += 1; previa.hito = `${previa.baseHito} (×${previa.veces})`; } else unidas.push({ ...f, baseHito: f.hito, veces: 1 });
  }
  return unidas.map(({ baseHito, veces, ...resto }) => resto);
}

// Candidatos de gancho: instantes «seguros» de 3,5 s (1 s antes y 2,5 s despues), separados al menos 10 s entre si.
export function candidatosDeGancho(hitos, { max = 6, separacion = 10 } = {}) {
  const out = [];
  for (const h of hitos) {
    if (h.gancho !== 'seguro' || !Number.isFinite(h.t)) continue;
    if (out.some((c) => Math.abs(c.t - h.t) < separacion)) continue;
    out.push({ t: h.t, desde: Math.max(0, h.t - 1), hasta: h.t + 2.5, hito: h.hito, anio: h.anio });
    if (out.length >= max) break;
  }
  return out;
}

export function guiaDeCortes(partida, linea, { desfase = 0, archivos = {} } = {}) {
  const hitos = hitosDeVideo(partida, linea, { desfase });
  const cand = candidatosDeGancho(hitos);
  const n = (p) => p.nombre;
  const L = [];
  L.push('# Guía de cortes', '',
    `Partida: **${partida.participantes.map(n).join(' vs ')}** · semilla ${partida.semilla ?? '?'} · reglas ${partida.rules_version ?? '?'}.`,
    `Tiempos del **video** = segundos desde «Listo para grabar» (\`t_real_s\`) + desfase de ${desfase} s. Si el desfase no es el correcto, cambia \`--desfase\` y vuelve a correr la herramienta.`, '');
  L.push('## Hitos', '', '| Video | Año | Hito | Tarjeta | Gancho |', '|---|---|---|---|---|');
  for (const h of hitos) L.push(`| ${mmss(h.t)} | ${h.anio ?? '—'} | ${h.hito} | ${h.tarjeta ? `\`${archivos[h.tarjeta] ?? h.tarjeta}\`` : '—'} | ${ETIQUETA_GANCHO[h.gancho]} |`);
  L.push('', '## Candidatos para el gancho (primeros ~10 s)', '',
    cand.length ? 'Tramos de unos 3,5 s que no dicen quién gana ni quién cae:' : 'No hay hitos «seguros» con tiempo de video (¿la partida se grabó sin «Listo para grabar»?).', '');
  for (const c of cand) L.push(`- **${mmss(c.desde)}–${mmss(c.hasta)}** · año ${c.anio} · ${c.hito}`);
  L.push('', '> Ojo: aunque el hito sea «seguro», la cifra de población y territorio que se ve en pantalla en una guerra avanzada puede sugerir quién va ganando. Para el gancho conviene usar tramos de antes de la caída del muro.',
    '', '## Tramos con velocidad sugerida', '',
    'La lista de tramos para recortar y acelerar (calma / eventos) y el comando de ffmpeg salen de `herramientas/worldbox-cortes.mjs --linea=RUTA/linea-de-tiempo.json`. Sus tiempos son los de la línea de tiempo: súmales el mismo desfase.', '');
  return L.join('\n');
}

// ---- Hoja de narracion ----------------------------------------------------------------------------------------------------------------------------
// Para cada pieza de la escaleta: los hechos y cifras reales. No es un guion.
export function hojaDeNarracion(partida, estatico) {
  const [A, B] = partida.participantes;
  const serieEn = (anio) => [...partida.series].filter((s) => s.anio <= anio).at(-1) ?? null;
  const cifras = (anio) => {
    const s = serieEn(anio);
    if (!s) return ['(sin datos de ese año)'];
    return partida.participantes.map((p) => {
      const c = s.civilizaciones.find((x) => x.id === p.id);
      return c ? `- ${p.nombre}: población ${num(c.poblacion)}, ciudades ${num(c.ciudades)}, territorio ${num(c.territorio)}, ejército ${num(c.ejercito)}, edificios ${num(c.edificios)}${c.vivo ? '' : ' (eliminada)'}` : `- ${p.nombre}: sin datos`;
    });
  };
  const L = ['# Hoja de narración', '',
    `**${partida.participantes.map((p) => p.nombre).join(' vs ')}** · semilla ${partida.semilla ?? '?'} · reglas ${partida.rules_version ?? '?'}. Hechos y cifras de apoyo por pieza: no es un guion, dices lo que quieras. Los nombres de modelos van con su nombre, nunca «jugador N».`, ''];
  L.push('## 1. Gancho (≈10 s)', '', `- Pregunta posible: «¿Quién ganará entre ${A.nombre} y ${B.nombre} si les damos a elegir raza, mineral y bioma?».`, '- Sin revelar el resultado. Los tramos seguros están en la guía de cortes.', '');
  L.push('## 2. Cómo es el mapa', '', `- ${estatico.mapa.tamano}×${estatico.mapa.tamano} casillas, ${estatico.mapa.regiones} regiones iguales (${estatico.mapa.orientacion === 'horizontal' ? 'una arriba, otra abajo' : 'una a cada lado'}), un solo tipo de suelo por región.`,
    `- Muro de ${estatico.mapa.muroAncho} casillas con un vigilante hasta el año ${partida.anioMuro ?? estatico.anioMuro}. ${estatico.mapa.habitantes} habitantes al empezar; ${estatico.mapa.depositos} depósitos del mineral elegido junto a cada capital.`, '');
  L.push('## 3. Qué puede elegir cada modelo', '', `- ${estatico.razas.length} razas, ${estatico.minerales.length} minerales y ${estatico.biomas.length} biomas. Mineral + bioma cuestan ${estatico.presupuesto} puntos como máximo.`,
    '- Cada raza solo funda ciudad en los biomas que le sirven.', '');
  // El calendario es el de ESTA partida (puede ser un ensayo corto): sale de sus intervenciones, no de los valores por omision del reglamento.
  const anios = (fase) => partida.intervenciones.filter((h) => h.fase === fase).map((h) => h.anio).join(', ');
  const decisiones = partida.intervenciones.length ? 1 + new Set(partida.intervenciones.map((h) => h.llamada)).size : estatico.decisiones;
  L.push('## 4. Cómo se juega', '', `- ${decisiones} decisiones por modelo: elección en el año 1 y ${decisiones - 1} intervenciones (años ${anios('desarrollo') || '—'} y, en guerra, ${anios('guerra') || '—'}).`,
    `- Cada intervención: ${estatico.intervencion.puntos} puntos y hasta ${estatico.intervencion.maxAcciones} acciones. El muro cae en el año ${partida.anioMuro ?? estatico.anioMuro}; el límite es el año ${partida.anioLimite ?? estatico.anioLimite}.`,
    '- Gana quien sobrevive; si siguen varias vivas, decide el puntaje.', '');
  L.push('## 5. Elecciones iniciales', '');
  for (const p of partida.participantes) L.push(`- **${p.nombre}**: ${p.eleccion.raza}, ${p.eleccion.mineral}, bioma ${p.eleccion.bioma}.${p.razon ? ` Razonamiento: «${p.razon}»` : ''}`);
  L.push('');
  let previo = 1, muroPuesto = false;
  const seccionMuro = () => { if (!partida.anioMuro || muroPuesto) return; muroPuesto = true; L.push(`## Cae el muro · año ${partida.anioMuro}`, '', ...cifras(partida.anioMuro), ''); };
  for (const h of partida.intervenciones) {
    if (h.fase === 'guerra') seccionMuro(); // el muro cae antes de la primera intervencion de guerra
    L.push(`## Antes de la intervención ${h.indice} de ${h.fase} (años ${previo}–${h.anio})`, '', ...cifras(h.anio), '');
    L.push(`## Intervención ${h.indice} de ${h.fase} · año ${h.anio}`, '');
    for (const l of h.lados) {
      L.push(`- **${l.nombre}**: ${l.acciones.map((a) => a.texto + (a.nota ? ` [${a.nota}]` : '')).join('; ')}.${l.razon ? ` Razonamiento: «${l.razon}»` : ''}`);
    }
    L.push('');
    previo = h.anio;
  }
  for (const o of partida.omitidas) L.push(`> Se omitió la intervención ${o.indice} de ${o.fase} (año ${o.anio}): ${o.motivo === 'partida_decidida' ? 'la partida ya estaba decidida' : o.motivo}.`, '');
  seccionMuro(); // si no hubo intervenciones de guerra
  if (partida.resultado) {
    const r = partida.resultado;
    L.push(`## Resultado · año ${r.anio}`, '', `- ${r.ganador ? `Gana **${r.ganador}**` : 'Sin ganador único'}. ${r.motivo}`);
    for (const f of r.filas) L.push(`- ${f.puesto}.º ${f.nombre}: ${f.puntos}; ${f.estado}. ${f.detalle}`);
    L.push('');
  }
  L.push('## Cierre', '', '- Redes y página de resultados; la frase la pones tú.', '');
  return L.join('\n');
}

// ---- Entrada --------------------------------------------------------------------------------------------------------------------------------------
export function leerPartida(carpeta) {
  const eventos = readFileSync(join(carpeta, 'eventos.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const linea = JSON.parse(readFileSync(join(carpeta, 'linea-de-tiempo.json'), 'utf8'));
  return { eventos, linea };
}

// ---- Auditoria de aislamiento ---------------------------------------------------------------------------------------------------------------------
// «Practicamente deben ser las razas con sus recursos naturales enfrentandose»: nada ajeno (desastres, rebeliones, fauna silvestre) debe poder eliminar a una civilizacion antes de la guerra.
// Lee del evento `inicio` lo que el puente dijo haber aplicado y de los demas eventos si alguien cayo antes de la guerra.
export const LEYES_DE_AISLAMIENTO = ['world_law_rebellions', 'world_law_disasters_nature', 'world_law_disasters_other', 'world_law_animals_spawn'];
const buscar = (o, fn, salida = []) => { if (Array.isArray(o)) o.forEach((x) => buscar(x, fn, salida)); else if (o && typeof o === 'object') { fn(o, salida); Object.values(o).forEach((x) => buscar(x, fn, salida)); } return salida; };

export function auditoriaDeAislamiento(eventos, linea = null) {
  const inicio = eventos.find((e) => e.tipo === 'inicio');
  if (!inicio) throw new Error('La partida no tiene evento «inicio».');
  const leyes = new Map(buscar(inicio, (o, s) => { if (typeof o.ley === 'string' && 'valor' in o) s.push([o.ley, o]); }));
  const fauna = buscar(inicio, (o, s) => { if (typeof o.fauna_eliminada === 'number') s.push(o.fauna_eliminada); })[0] ?? null;
  const filas = LEYES_DE_AISLAMIENTO.map((id) => {
    const l = leyes.get(id);
    return { ley: id, estado: !l ? 'NO SE APLICO (la partida no la fijó)' : (l.valor === false && l.aplicada === true ? 'apagada y aplicada' : `FALLA: valor=${l.valor}, aplicada=${l.aplicada}`), ok: !!l && l.valor === false && l.aplicada === true };
  });
  const anioMuro = eventos.find((e) => e.tipo === 'fin')?.anio_caida_muro ?? inicio.config?.partida?.anioMuro ?? null;
  const antes = eventos.filter((e) => e.tipo === 'civilizacion_eliminada' && (e.causa === 'antes_de_la_guerra' || (anioMuro != null && e.anio < anioMuro)))
    .map((e) => ({ id: e.id, anio: e.anio }));
  const ok = filas.every((f) => f.ok) && antes.length === 0;
  // Animales silvestres que el puente retiro DURANTE la partida (evento auna_retirada de la linea de tiempo): 0 = no aparecio ninguno; mas de 0 = aparecieron y se quitaron a tiempo.
  const faunaDurante = (linea?.eventos ?? []).filter((e) => e.tipo === 'fauna_retirada').reduce((s, e) => s + (Number(e.cantidad) || 0), 0);
  const porTipo = {};
  for (const e of linea?.eventos ?? []) if (e.tipo === 'fauna_retirada') for (const par of String(e.tipos ?? '').split(';').filter(Boolean)) { const [k, v] = par.split('='); porTipo[k] = (porTipo[k] ?? 0) + (Number(v) || 0); }
  return { filas, fauna_eliminada: fauna, fauna_retirada_durante: linea ? faunaDurante : null, fauna_por_tipo: porTipo, anioMuro, eliminadasAntesDeLaGuerra: antes, ok };
}

export function textoDeAuditoria(a, nombre = '') {
  const L = [`Auditoría de aislamiento${nombre ? ` · ${nombre}` : ''}`];
  for (const f of a.filas) L.push(`  ${f.ok ? 'OK ' : 'MAL'} ${f.ley}: ${f.estado}`);
  L.push(`  Fauna silvestre quitada al arrancar: ${a.fauna_eliminada ?? 'sin dato'}`);
  L.push(`  Animales silvestres retirados durante la partida: ${a.fauna_retirada_durante ?? 'sin dato (mod anterior a la limpieza continua)'}`);
  const tipos = Object.entries(a.fauna_por_tipo ?? {}).sort((x, y) => y[1] - x[1]);
  if (tipos.length) L.push(`      por tipo: ${tipos.slice(0, 8).map(([k, v]) => `${k} ${v}`).join(", ")}${tipos.length > 8 ? ", ..." : ""}`);
  L.push(a.eliminadasAntesDeLaGuerra.length ? `  MAL Eliminadas ANTES de la guerra (muro en el año ${a.anioMuro ?? '?'}): ${a.eliminadasAntesDeLaGuerra.map((x) => `${x.id} en el año ${x.anio}`).join(', ')}` : `  OK  Nadie cayó antes de la guerra (muro en el año ${a.anioMuro ?? '?'})`);
  L.push(a.ok ? '  → Aislamiento correcto.' : '  → REVISAR: hay algo ajeno que pudo intervenir.');
  return L.join('\n');
}

// Las partidas guardadas (carpetas con eventos.jsonl y linea-de-tiempo.json) bajo `raiz`, de la mas reciente a la mas antigua: { carpeta, fecha, participantes, anio_fin, razon }.
export function partidasRecientes(raiz, { max = 8 } = {}) {
  const out = [];
  const recorrer = (d, prof) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const p = join(d, e.name);
      if (existsSync(join(p, 'eventos.jsonl')) && existsSync(join(p, 'linea-de-tiempo.json'))) {
        let resumen = {};
        try {
          const ev = readFileSync(join(p, 'eventos.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
          const ini = ev.find((x) => x.tipo === 'inicio'), fin = ev.find((x) => x.tipo === 'fin');
          resumen = { participantes: ini?.participantes?.map((x) => x.modelo).join(' vs ') ?? '?', anio_fin: fin?.anio ?? null, razon: fin?.razon ?? null, formato: ini?.formato ?? null,
            ganador: fin?.ganador ? (ini?.participantes?.find((x) => x.id === fin.ganador)?.modelo ?? fin.ganador) : (fin ? 'nadie' : null), anio_muro: fin?.anio_caida_muro ?? ini?.config?.partida?.anioMuro ?? null };
        } catch { resumen = { participantes: '(ilegible)' }; }
        out.push({ carpeta: p, fecha: statSync(join(p, 'eventos.jsonl')).mtime, ...resumen });
      } else if (prof < 3) recorrer(p, prof + 1);
    }
  };
  if (existsSync(raiz)) recorrer(raiz, 0);
  return out.sort((x, y) => y.fecha - x.fecha).slice(0, max);
}

async function principal() {
  const a = Object.fromEntries(process.argv.slice(2).map((x) => { const [k, ...v] = x.replace(/^--/, '').split('='); return [k, v.length ? v.join('=') : 'true']; }));
  const salir = (m) => { console.error(`\n  ${m}\n`); process.exit(1); };
  if (a.auditar) { // --auditar=CARPETA: solo la auditoria de aislamiento de esa partida (no escribe nada)
    const dir = resolve(a.auditar);
    if (!existsSync(join(dir, 'eventos.jsonl'))) salir(`En ${dir} no está eventos.jsonl.`);
    const par = leerPartida(dir), au = auditoriaDeAislamiento(par.eventos, par.linea);
    console.log(textoDeAuditoria(au, dir.split(/[\\/]/).at(-1)));
    process.exit(au.ok ? 0 : 3);
  }
  if (a.listar) {
    for (const p of partidasRecientes(resolve(a.listar === 'true' ? 'data/pruebas/worldbox' : a.listar))) console.log(`  ${p.fecha.toLocaleString('es-MX')}  ${String(p.formato ?? '').padEnd(8)} ${p.participantes}  fin: año ${p.anio_fin ?? '—'} (${p.razon ?? '—'}) · gana: ${p.ganador ?? '—'}\n    ${p.carpeta}`);
    return;
  }
  if (!a.carpeta) salir('Falta --carpeta=RUTA (la carpeta de la partida, con eventos.jsonl y linea-de-tiempo.json).');
  const carpeta = resolve(a.carpeta);
  if (!existsSync(join(carpeta, 'eventos.jsonl')) || !existsSync(join(carpeta, 'linea-de-tiempo.json'))) salir(`En ${carpeta} no están eventos.jsonl y linea-de-tiempo.json.`);
  const desfase = Number(a.desfase ?? 0);
  if (!Number.isFinite(desfase)) salir('--desfase debe ser un número de segundos.');
  const { eventos, linea } = leerPartida(carpeta);
  const partida = modeloDePartida({ eventos, linea });
  const estatico = modeloTarjetasEstaticas();
  const salida = resolve(a.salida ?? join('grabaciones/listos/worldbox', `${partida.fecha}_seed-${partida.semilla ?? 'x'}`));
  const dinamicas = tarjetasDinamicas(partida);
  const orden = (id) => TARJETAS_ESTATICAS.length + dinamicas.indexOf(id) + 1;
  const archivos = Object.fromEntries(dinamicas.map((id) => [id, nombreDeTarjeta({ id, formato: '16x9', orden: orden(id) }).replace('_16x9', '_{16x9,9x16}')]));
  mkdirSync(join(salida, 'tarjetas'), { recursive: true });
  writeFileSync(join(salida, 'guia-de-cortes.md'), guiaDeCortes(partida, linea, { desfase, archivos }) + '\n');
  writeFileSync(join(salida, 'hoja-de-narracion.md'), hojaDeNarracion(partida, estatico) + '\n');
  console.log(`  guía y hoja: ${salida}`);
  if (a['solo-textos']) return;
  const chrome = a.chrome ?? buscarChrome();
  if (a.captura) { if (!existsSync(a.captura)) salir(`No existe la captura ${a.captura}.`); estatico.mapa.captura = direccionDeDatosDeCaptura(a.captura); }
  const modelo = { ...estatico, partida };
  const servidor = await servirWeb(undefined, { '/datos-tarjetas.json': { tipo: 'application/json; charset=utf-8', contenido: JSON.stringify(modelo) } });
  const fallos = [];
  try {
    for (const id of [...TARJETAS_ESTATICAS, ...dinamicas]) for (const formato of FORMATOS_TARJETA) {
      try {
        const r = await renderizarTarjeta({ id, formato, servidor, chrome, destino: join(salida, 'tarjetas', nombreDeTarjeta({ id, formato, orden: orden(id) })) });
        console.log(`  ${id.padEnd(15)} ${formato.padEnd(5)} ${r.ancho}x${r.alto}`);
      } catch (err) { fallos.push(err.message); }
    }
  } finally { await servidor.cerrar(); }
  if (fallos.length) salir(`${fallos.length} tarjeta(s) sin generar:\n  - ${fallos.join('\n  - ')}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) principal();
