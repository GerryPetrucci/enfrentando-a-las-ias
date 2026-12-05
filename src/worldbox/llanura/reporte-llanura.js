import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sanear } from '../telemetria.js';
import { csv } from '../reporte.js';
import { eficiencia } from '../puntuacion.js';
import { hash } from '../util.js';

// Reporte del formato «llanura»: se RECONSTRUYE solo desde el log (eventos.jsonl); el log es la fuente de verdad. Lo publicable (resumen_publico) no lleva
// respuestas crudas ni prompts. Los marcadores son los hitos que la capa de OBS (etapa 4) mostrara: caida del muro, eliminaciones y fin.
const TECNICOS = ['proveedor', '429', 'tiempo_agotado', 'circuito_abierto', 'conexion'];
export function reconstruirReporteLlanura(eventos) {
  const inicio = eventos.find(e => e.tipo === 'inicio'), fin = eventos.find(e => e.tipo === 'fin');
  const decisiones = eventos.filter(e => e.tipo === 'decision'), anios = eventos.filter(e => e.tipo === 'anio');
  const caidas = eventos.filter(e => e.tipo === 'civilizacion_eliminada'), muro = eventos.find(e => e.tipo === 'muro');
  const participantes = inicio?.participantes ?? [...new Set(decisiones.map(d => d.participant_id))].map(id => ({ id, modelo: decisiones.find(d => d.participant_id === id).model_id }));
  const suma = (lista, k) => Math.round(lista.reduce((s, x) => s + (x[k] ?? 0), 0) * 1e9) / 1e9;
  const modeloDe = id => participantes.find(p => p.id === id)?.modelo ?? null;
  const snapshot = fin?.snapshot ?? anios.at(-1)?.civilizaciones ?? inicio?.snapshot ?? [];
  const infracciones = fin?.infracciones ?? {}, filas = fin?.clasificacion ?? [];
  const porId = Object.fromEntries(filas.map(c => [c.id, c]));
  const cifras = id => snapshot.find(c => c.id === id) ?? {};
  const clasificacion = filas.map(c => ({ puesto: c.puesto, participant_id: c.id, model_id: modeloDe(c.id), puntos: c.puntos, estado: c.estado, ...(c.anio_eliminacion !== undefined ? { anio_eliminacion: c.anio_eliminacion } : {}),
    poblacion: cifras(c.id).poblacion ?? null, ciudades: cifras(c.id).ciudades ?? null, territorio: cifras(c.id).territorio ?? null, edificios: cifras(c.id).edificios ?? null, ejercito: cifras(c.id).ejercito ?? null }));
  const modelos = participantes.map(p => {
    const d = decisiones.filter(x => x.participant_id === p.id), costo = suma(d, 'cost'), puntos = porId[p.id]?.puntos ?? null;
    return { participant_id: p.id, model_id: p.modelo, raza: fin?.elecciones?.[p.id]?.raza ?? p.raza ?? null, mineral: fin?.elecciones?.[p.id]?.mineral ?? null, bioma: fin?.elecciones?.[p.id]?.bioma ?? null,
      llamadas: new Set(d.map(x => x.turn_number)).size, intentos: d.length, correcciones: d.filter(x => x.correccion).length, fallos_tecnicos: d.filter(x => TECNICOS.includes(x.error_type)).length,
      infracciones: infracciones[p.id] ?? 0, input_tokens: suma(d, 'input_tokens'), output_tokens: suma(d, 'output_tokens'), costo, puntos, puesto: porId[p.id]?.puesto ?? null, estado: porId[p.id]?.estado ?? null,
      puntos_por_dolar: puntos === null ? null : eficiencia(puntos, costo) };
  });
  return {
    version: 1, formato: 'llanura', rules_version: inicio?.config?.rules_version ?? null, prompt_version: inicio?.config?.prompt_version ?? null, competition_id: inicio?.competition_id ?? null, run_id: inicio?.run_id ?? null,
    origen: inicio?.origen ?? null, determinista: inicio?.determinista ?? null, completo: fin?.completo ?? false, razon: fin?.razon ?? 'registro_interrumpido', anio_final: fin?.anio ?? anios.at(-1)?.anio ?? 0, ganador: fin?.ganador ?? null,
    config: inicio?.config ? { partida: inicio.config.partida, calendario: inicio.config.calendario, catalogo_version: inicio.config.catalogo_version, catalogo_hash: inicio.config.catalogo_hash, sistema_hash: inicio.config.sistema_hash, presupuesto_puntos: inicio.config.presupuesto_puntos, acciones_reales: inicio.config.acciones_reales } : null,
    escenario: inicio?.escenario ?? null, clasificacion,
    eliminaciones: caidas.map(e => ({ id: e.id, modelo: modeloDe(e.id), anio: e.anio, puesto: e.puesto, causa: e.causa, puntos_previos: e.puntos_previos })),
    modelos, serie_anual: anios.map(a => ({ anio: a.anio, ...Object.fromEntries((a.civilizaciones ?? []).flatMap(c => [[`${c.id}_poblacion`, c.poblacion], [`${c.id}_ciudades`, c.ciudades], [`${c.id}_ejercito`, c.ejercito]])), muro: a.muro, velocidad: a.velocidad })),
    llamadas: decisiones.map(d => ({ llamada: d.turn_number, participant_id: d.participant_id, model_id: d.model_id, tipo: d.llamada?.tipo ?? null, fase: d.llamada?.fase ?? null, anio: d.anio, intento: d.intento, correccion: d.correccion === true, error_type: d.error_type, errores: (d.errores ?? []).map(e => e.codigo).join('|'), latency_ms: d.latency_ms, input_tokens: d.input_tokens, output_tokens: d.output_tokens, cost: d.cost })),
    consumo: fin?.consumo ?? { costo: suma(decisiones, 'cost'), tokens: suma(decisiones, 'input_tokens') + suma(decisiones, 'output_tokens') }, anomalias: fin?.anomalias ?? [],
    anio_caida_muro: muro?.anio ?? fin?.anio_caida_muro ?? null, hash_final: hash(snapshot),
  };
}
// { resumen_publico, marcadores } a partir del log. `clasificacion` opcional: la del fin (por omision, la del log).
export function reporteLlanura({ eventos, clasificacion } = {}) {
  const r = reconstruirReporteLlanura(eventos);
  const filas = clasificacion ?? r.clasificacion;
  const resumen_publico = { formato: 'llanura', rules_version: r.rules_version, prompt_version: r.prompt_version, completo: r.completo, razon: r.razon, anio_final: r.anio_final, ganador: r.ganador, anio_caida_muro: r.anio_caida_muro,
    clasificacion: filas.map(c => ({ puesto: c.puesto, participante: c.participant_id ?? c.id, modelo: c.model_id ?? r.modelos.find(m => m.participant_id === (c.participant_id ?? c.id))?.model_id ?? null, puntos: c.puntos, estado: c.estado, ...(c.anio_eliminacion !== undefined ? { anio_eliminacion: c.anio_eliminacion } : {}) })),
    eliminaciones: r.eliminaciones, elecciones: r.modelos.map(m => ({ participante: m.participant_id, modelo: m.model_id, raza: m.raza, mineral: m.mineral, bioma: m.bioma })), infracciones: Object.fromEntries(r.modelos.map(m => [m.participant_id, m.infracciones])), consumo: r.consumo };
  const marcadores = [
    ...(r.anio_caida_muro !== null ? [{ tipo: 'muro_cae', anio: r.anio_caida_muro }] : []),
    ...r.eliminaciones.map(e => ({ tipo: 'civilizacion_eliminada', anio: e.anio, id: e.id, modelo: e.modelo, puesto: e.puesto, causa: e.causa })),
    ...(r.razon !== 'registro_interrumpido' ? [{ tipo: 'fin', anio: r.anio_final, razon: r.razon, ganador: r.ganador }] : []),
  ].sort((a, b) => a.anio - b.anio);
  return { resumen_publico, marcadores };
}
export const COLUMNAS_LLANURA = {
  clasificacion: ['puesto', 'participant_id', 'model_id', 'puntos', 'estado', 'anio_eliminacion', 'poblacion', 'ciudades', 'territorio', 'edificios', 'ejercito'],
  llamadas: ['llamada', 'participant_id', 'model_id', 'tipo', 'fase', 'anio', 'intento', 'correccion', 'error_type', 'errores', 'latency_ms', 'input_tokens', 'output_tokens', 'cost'],
  modelos: ['participant_id', 'model_id', 'raza', 'mineral', 'bioma', 'llamadas', 'intentos', 'correcciones', 'fallos_tecnicos', 'infracciones', 'input_tokens', 'output_tokens', 'costo', 'puntos', 'puesto', 'estado', 'puntos_por_dolar'],
};
export async function escribirReporteLlanura(reporte, carpeta, resumenPublico) {
  await mkdir(carpeta, { recursive: true });
  await writeFile(join(carpeta, 'reporte.json'), JSON.stringify(sanear(reporte), null, 2) + '\n');
  if (resumenPublico) await writeFile(join(carpeta, 'resumen-publico.json'), JSON.stringify(sanear(resumenPublico), null, 2) + '\n');
  await writeFile(join(carpeta, 'clasificacion.csv'), csv(reporte.clasificacion, COLUMNAS_LLANURA.clasificacion));
  await writeFile(join(carpeta, 'modelos.csv'), csv(reporte.modelos, COLUMNAS_LLANURA.modelos));
  await writeFile(join(carpeta, 'llamadas.csv'), csv(reporte.llamadas, COLUMNAS_LLANURA.llamadas));
  const columnas = reporte.serie_anual.length ? Object.keys(reporte.serie_anual[0]) : ['anio'];
  await writeFile(join(carpeta, 'serie-anual.csv'), csv(reporte.serie_anual, columnas));
}
