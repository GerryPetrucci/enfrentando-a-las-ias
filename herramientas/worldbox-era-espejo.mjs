#!/usr/bin/env node
// Partidas ESPEJO del formato «era»: la misma raza y los mismos bots en los dos lados, para ver si un lado gana de forma sistematica.
// Sin modelos ni API (bots). Necesita WorldBox abierto con el puente (WORLDBOX_PUENTE_TOKEN y, si no es el de omision, WORLDBOX_PUENTE_URL).
//   node herramientas/worldbox-era-espejo.mjs [--raza=human] [--partidas=4] [--semilla=13000] [--salida=privado/worldbox/espejo-lado.json]
// Misma configuracion que la matriz de 7 razas (192, continente, muro 16, x40/x40, calendario 150/300/450) para poder compararlas.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { crearAdaptadorHttp } from '../src/worldbox/adaptador-http.js';
import { crearBotEra } from '../src/worldbox/era/bots-era.js';
import { correrEra } from '../src/worldbox/era/orquestador-era.js';
import { NINGUNO, resolverPartida } from '../src/worldbox/era/reglas-era.js';

const o = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? true]));
const raza = String(o.raza ?? 'human'), total = Number(o.partidas ?? 4), semillaBase = Number(o.semilla ?? 13000);
const salida = resolve(String(o.salida ?? 'privado/worldbox/espejo-lado-2026-11-14.json'));
const token = process.env.WORLDBOX_PUENTE_TOKEN;
const url = process.env.WORLDBOX_PUENTE_URL ?? 'http://127.0.0.1:47600';
if (!token) throw new Error('Falta WORLDBOX_PUENTE_TOKEN');

let datos = { version: 1, tipo: 'espejo-lado', raza, velocidad_desarrollo: 'x40', velocidad_guerra: 'x40', calendario: [150, 300, 450], total, partidas: [] };
try { datos = JSON.parse(await readFile(salida, 'utf8')); } catch { /* primera ejecucion */ }
const hechas = new Set(datos.partidas.filter(x => x.completo).map(x => x.indice));
await mkdir(dirname(salida), { recursive: true });

const participante = (id) => {
  const bot = crearBotEra('bot-era-militar', 7000);
  return { id, modelo: 'bot-era-militar', decidir: async ctx => {
    if (ctx.llamada.tipo !== 'etapa1') return bot(ctx);
    return JSON.stringify({ actions: [{ action: 'elegir_inicio', parameters: { raza, mineral: 'mineral_mythril', bioma: NINGUNO } }], reasoning_summary: `Partida espejo de ${raza}.` });
  } };
};

for (let i = 1; i <= total; i++) {
  if (hechas.has(i)) continue;
  const semilla = semillaBase + i;
  process.stdout.write(`[${i}/${total}] espejo ${raza} semilla ${semilla}\n`);
  const telemetria = { eventos: [], async registrar(e) { this.eventos.push(e); } };
  const adaptador = crearAdaptadorHttp({ url, token, timeoutMs: 210000, reintentos: 1, avisoLentoMs: 15000 });
  const partida = resolverPartida({ velocidadDesarrollo: 'x40', velocidadGuerra: 'x40', intervencionesDesarrollo: [150, 300, 450] });
  const inicio = Date.now();
  datos.partidas = datos.partidas.filter(x => x.indice !== i);
  try {
    const r = await correrEra({ adaptador, participantes: [participante('f1'), participante('f2')], semilla, partida, telemetria, timeoutAvanceMs: 210000 });
    const fin = r.eventos.findLast(e => e.tipo === 'fin');
    datos.partidas.push({ indice: i, semilla, completo: fin?.completo === true, razon: fin?.razon ?? r.razon, anio: fin?.anio ?? null, ganador: fin?.ganador ?? null,
      duracion_real_s: Math.round((Date.now() - inicio) / 1000), puntos: fin?.puntos ?? {}, resultados: fin?.snapshot ?? [], infracciones: fin?.infracciones ?? {} });
  } catch (e) {
    datos.partidas.push({ indice: i, semilla, completo: false, error: e.codigo ?? e.message, detalle: String(e.detalle ?? e.message ?? '').slice(0, 400), duracion_real_s: Math.round((Date.now() - inicio) / 1000) });
  }
  await writeFile(salida, JSON.stringify(datos, null, 2) + '\n', 'utf8');
}
const ok = datos.partidas.filter(x => x.completo);
process.stdout.write(`Terminadas ${ok.length}/${total}. f1 gana ${ok.filter(x => x.ganador === 'f1').length}, f2 gana ${ok.filter(x => x.ganador === 'f2').length}, sin ganador ${ok.filter(x => !x.ganador).length}. Resultados: ${salida}\n`);
