import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokensDeTexto, SOBRECARGA_TOKENS, BYTES_POR_TOKEN } from '../worldbox/estimar-costo.js';

// Mismo supuesto que WorldBox; nunca se presenta como medición de un tokenizador.
// Salida supuesta por llamada = el tope del proyecto (16 000): es la cota que reserva el gasto real (S4-B2).
export function estimarCosto(eventos, modelos, { salidaPorLlamada = 16000 } = {}) {
  if (!Array.isArray(modelos) || modelos.length !== 3 || modelos.some(m => typeof m.modelo !== 'string' || !['entrada','salida'].every(k => Number.isFinite(m[k]) && m[k] >= 0))) throw new Error('Se requieren tres modelos con tarifas entrada/salida en USD por millón');
  if (!Number.isInteger(salidaPorLlamada) || salidaPorLlamada < 0) throw new Error('Salida por llamada inválida');
  const inicio = eventos.find(e => e.tipo === 'inicio');
  if (!inicio) throw new Error('Log sin inicio');
  const prompts = eventos.filter(e => e.tipo === 'prompt');
  if (!prompts.length) throw new Error('Log sin prompts');
  const llamadas = prompts.map(p => {
    const respuesta = eventos.find(e => e.tipo === 'respuesta' && e.ventana === p.ventana && e.asiento === p.asiento && e.intento === p.intento);
    return { ventana: p.ventana, asiento: p.asiento, intento: p.intento,
      sistema: tokensDeTexto(p.sistema), usuario: tokensDeTexto(p.usuario), sobrecarga: SOBRECARGA_TOKENS,
      entrada: tokensDeTexto(p.sistema) + tokensDeTexto(p.usuario) + SOBRECARGA_TOKENS,
      salida_observada_estimada: respuesta ? tokensDeTexto(respuesta.cruda) : null };
  });
  const porModelo = modelos.map((m,i) => {
    const asiento = i + 1, ls = llamadas.filter(p => p.asiento === asiento);
    const entrada = ls.reduce((s,p) => s+p.entrada,0), salida = ls.length * salidaPorLlamada;
    return { ...m, asiento, llamadas: ls.length, entrada, salida, costo_usd: (entrada*m.entrada+salida*m.salida)/1e6 };
  });
  return { metodo: `${BYTES_POR_TOKEN} bytes UTF-8/token + ${SOBRECARGA_TOKENS} tokens de chat; sin caché; no tokenizador`,
    hash_sistema: inicio.hash_sistema, salida_por_llamada: salidaPorLlamada, llamadas, modelos: porModelo,
    total_usd: porModelo.reduce((s,m) => s+m.costo_usd,0) };
}
export async function principal(args) {
  let archivo, salidaPorLlamada = 16000;
  const modelos = [];
  for (const a of args) {
    if (a.startsWith('--archivo=') && !archivo) archivo = a.slice(10);
    else if (a.startsWith('--modelo=')) {
      const [modelo, entrada, salida, ...resto] = a.slice(9).split(',');
      if (!modelo || entrada === undefined || salida === undefined || resto.length) throw new Error('Usar --modelo=id,entrada,salida');
      modelos.push({ modelo, entrada: Number(entrada), salida: Number(salida) });
    } else if (a.startsWith('--salida-tokens=')) salidaPorLlamada = Number(a.slice(16));
    else throw new Error('Argumento desconocido: ' + a);
  }
  if (!archivo) throw new Error('Falta --archivo=eventos.jsonl');
  const eventos = (await readFile(archivo, 'utf8')).trim().split('\n').map(l => JSON.parse(l));
  process.stdout.write(JSON.stringify(estimarCosto(eventos, modelos, { salidaPorLlamada }), null, 2) + '\n');
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) principal(process.argv.slice(2)).catch(e => { process.stderr.write(e.message+'\n'); process.exitCode=1; });
