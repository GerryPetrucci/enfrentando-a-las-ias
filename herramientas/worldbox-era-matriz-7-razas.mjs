#!/usr/bin/env node
// Una partida real por pareja unica de las siete razas constructoras.
// Sin modelos ni API: ambos lados usan el mismo bot y las mismas decisiones salvo la raza.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { crearAdaptadorHttp } from '../src/worldbox/adaptador-http.js';
import { crearBotEra } from '../src/worldbox/era/bots-era.js';
import { correrEra } from '../src/worldbox/era/orquestador-era.js';
import { NINGUNO, resolverPartida } from '../src/worldbox/era/reglas-era.js';

const RAZAS = ['human', 'orc', 'dwarf', 'elf', 'goblin', 'lizard', 'hive'];
const parejas = RAZAS.flatMap((a, i) => RAZAS.slice(i + 1).map(b => [a, b]));
const salida = resolve('privado/worldbox/matriz-7-razas-2026-11-12.json');
const token = process.env.WORLDBOX_PUENTE_TOKEN;
const url = process.env.WORLDBOX_PUENTE_URL ?? 'http://127.0.0.1:47600';
if (!token) throw new Error('Falta WORLDBOX_PUENTE_TOKEN');

let datos = { version: 1, formato: 'era-1.2', prompt: 'era-1.3', velocidad_desarrollo: 'x40', velocidad_guerra: 'x40', razas: RAZAS, total: parejas.length, partidas: [] };
try { datos = JSON.parse(await readFile(salida, 'utf8')); } catch { /* primera ejecucion */ }
const hechas = new Set(datos.partidas.filter(x => x.completo).map(x => x.clave));
await mkdir(resolve('privado/worldbox'), { recursive: true });

const participante = (id, raza, semilla) => {
  const bot = crearBotEra('bot-era-militar', semilla);
  return { id, modelo: 'bot-era-militar', decidir: async ctx => {
    if (ctx.llamada.tipo !== 'etapa1') return bot(ctx);
    return JSON.stringify({ actions: [{ action: 'elegir_inicio', parameters: { raza, mineral: 'mineral_mythril', bioma: NINGUNO } }], reasoning_summary: `Prueba controlada de ${raza}.` });
  } };
};

for (let i = 0; i < parejas.length; i++) {
  const base = parejas[i], clave = base.join('__');
  if (hechas.has(clave)) continue;
  // Alterna lados entre parejas para no favorecer siempre al primer nombre de la lista.
  const [a, b] = i % 2 === 0 ? base : [base[1], base[0]];
  const semilla = 12000 + i;
  process.stdout.write(`[${i + 1}/${parejas.length}] ${a} vs ${b}\n`);
  const telemetria = { eventos: [], async registrar(e) { this.eventos.push(e); } };
  const adaptador = crearAdaptadorHttp({ url, token, timeoutMs: 210000, reintentos: 1, avisoLentoMs: 15000 });
  const partida = resolverPartida({ velocidadDesarrollo: 'x40', velocidadGuerra: 'x40' });
  const inicio = Date.now();
  try {
    const r = await correrEra({ adaptador, participantes: [participante('f1', a, 7000), participante('f2', b, 7000)], semilla, partida, telemetria, timeoutAvanceMs: 210000 });
    const fin = r.eventos.findLast(e => e.tipo === 'fin');
    const inicioEvento = r.eventos.find(e => e.tipo === 'inicio');
    datos.partidas.push({ clave, indice: i + 1, semilla, lado_a: a, lado_b: b, completo: fin?.completo === true, razon: fin?.razon ?? r.razon,
      anio: fin?.anio ?? null, ganador: fin?.ganador === 'f1' ? a : fin?.ganador === 'f2' ? b : null,
      duracion_real_s: Math.round((Date.now() - inicio) / 1000), hash_mundo: inicioEvento?.config?.hash_mundo ?? inicioEvento?.hash_mundo ?? null,
      resultados: Object.fromEntries((fin?.snapshot ?? []).map(x => [x.participant_id === 'f1' ? a : b, x])), puntos: fin?.puntos ?? {}, infracciones: fin?.infracciones ?? {} });
  } catch (e) {
    datos.partidas.push({ clave, indice: i + 1, semilla, lado_a: a, lado_b: b, completo: false, error: e.codigo ?? e.message, duracion_real_s: Math.round((Date.now() - inicio) / 1000) });
  }
  await writeFile(salida, JSON.stringify(datos, null, 2) + '\n', 'utf8');
}
process.stdout.write(`Terminadas ${datos.partidas.filter(x => x.completo).length}/${parejas.length}. Resultados: ${salida}\n`);
