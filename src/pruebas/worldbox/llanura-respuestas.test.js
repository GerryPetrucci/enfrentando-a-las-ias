import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hash } from '../../worldbox/util.js';
import { crearTelemetria } from '../../worldbox/telemetria.js';
import { cargarAlmacen } from '../../worldbox/era/respuestas/almacen.js';
import { resolverPartidaLlanura } from '../../worldbox/llanura/reglas-llanura.js';
import { construirSistemaLlanura } from '../../worldbox/llanura/prompt-llanura.js';
import { crearAdaptadorLlanuraSimulado } from '../../worldbox/llanura/adaptador-llanura-simulado.js';
import { correrLlanura } from '../../worldbox/llanura/orquestador-llanura.js';
import { participanteGuardadoLlanura } from '../../worldbox/llanura/participante-guardado.js';
import { generarPromptsLlanura } from '../../../herramientas/worldbox-llanura-prompts.mjs';
import { main as correrCli } from '../../worldbox/llanura/correr-llanura.js';

const P = resolverPartidaLlanura();
const esperar = '{"actions":[{"action":"esperar","parameters":{}}],"reasoning_summary":"Espero."}';
const json = (raza, mineral, bioma) => JSON.stringify({ actions: [{ action: 'elegir_inicio', parameters: { raza, mineral, bioma } }], reasoning_summary: 'Prueba.' });

async function carpeta(a, b) {
  const raiz = await mkdtemp(join(tmpdir(), 'llanura-resp-'));
  for (const [letra, archivos] of [['a', a], ['b', b]]) {
    await mkdir(join(raiz, letra), { recursive: true });
    for (const [nombre, texto] of Object.entries(archivos)) await writeFile(join(raiz, letra, nombre), texto, 'utf8');
  }
  return raiz;
}
async function jugar(raiz, { sim } = {}) {
  const almacen = await cargarAlmacen(raiz);
  const telemetria = await crearTelemetria();
  const r = await correrLlanura({ adaptador: crearAdaptadorLlanuraSimulado({ sim }), participantes: ['f1', 'f2'].map(id => participanteGuardadoLlanura({ id, almacen, modelo: `chat-${id}` })), semilla: 5, partida: P, telemetria });
  return { r, eventos: telemetria.eventos, fin: telemetria.eventos.find(e => e.tipo === 'fin') };
}

test('el manifiesto coincide con la partida: versiones, hash del sistema y texto de sistema idéntico al del motor', () => {
  const { sistema, borradorCompleto, manifiesto } = generarPromptsLlanura(P);
  assert.equal(manifiesto.rules_version, 'llanura-1.0'); assert.equal(manifiesto.prompt_version, 'llanura-1.1');
  assert.equal(sistema, construirSistemaLlanura(P)); assert.equal(manifiesto.sistema_hash, hash(construirSistemaLlanura(P)));
  assert.ok(borradorCompleto.startsWith(sistema)); assert.match(borradorCompleto, /"tipo":"eleccion"/); assert.match(borradorCompleto, /Responde SOLO/);
  assert.equal(manifiesto.tipo, 'manifiesto-prompts-llanura'); assert.equal(manifiesto.escenario.intervenciones_desarrollo.join(','), '50,150,250');
  assert.ok(manifiesto.archivos['sistema.txt'].tokens_estimados > 1000);
  // Otro calendario cambia el sistema y su hash: el manifiesto lo delata.
  assert.notEqual(generarPromptsLlanura(resolverPartidaLlanura({ intervencionesDesarrollo: [30, 150, 250] })).manifiesto.sistema_hash, manifiesto.sistema_hash);
});

test('una respuesta pegada con texto alrededor del JSON se extrae y la elección se juega', async () => {
  const sucia = `¡Claro! Aquí tienes mi elección:\n\`\`\`json\n${json('dwarf', 'mineral_gold', 'biome_grass')}\n\`\`\`\nEspero que te sirva.`;
  const raiz = await carpeta({ 'etapa1.txt': sucia }, { 'etapa1.txt': json('orc', 'mineral_stone', 'ninguno') });
  const { fin, eventos } = await jugar(raiz, { sim: { eliminaciones: [{ id: 'f2', anio: 10 }] } });
  assert.deepEqual(fin.elecciones.f1, { raza: 'dwarf', mineral: 'mineral_gold', bioma: 'biome_grass' }); assert.equal(fin.infracciones.f1, 0);
  assert.deepEqual(fin.elecciones.f2, { raza: 'orc', mineral: 'mineral_stone', bioma: null });
  assert.equal(eventos.filter(e => e.tipo === 'decision' && e.participant_id === 'f1').length, 1);
  await rm(raiz, { recursive: true, force: true });
});

test('una respuesta con bioma incompatible se rechaza con el mensaje de evaluarInicio y cuenta una infracción', async () => {
  const raiz = await carpeta({ 'etapa1.txt': json('civ_penguin', 'mineral_stone', 'biome_desert') }, { 'etapa1.txt': json('human', 'mineral_stone', 'biome_grass') });
  const { fin, eventos } = await jugar(raiz, { sim: { eliminaciones: [{ id: 'f2', anio: 10 }] } });
  const decision = eventos.find(e => e.tipo === 'decision' && e.participant_id === 'f1' && e.intento === 0);
  assert.equal(decision.errores[0].codigo, 'bioma_incompatible'); assert.match(decision.errores[0].detalle, /civ_penguin solo puede fundar en/);
  assert.deepEqual(fin.elecciones.f1, { raza: 'civ_penguin', mineral: 'mineral_stone', bioma: null }); assert.equal(fin.infracciones.f1, 1);
  await rm(raiz, { recursive: true, force: true });
});

test('la corrección guardada (etapa1.correccion.txt) se usa en la segunda llamada y no cuenta infracción', async () => {
  const raiz = await carpeta({ 'etapa1.txt': json('civ_penguin', 'mineral_stone', 'biome_desert'), 'etapa1.correccion.txt': json('civ_penguin', 'mineral_stone', 'biome_permafrost') }, { 'etapa1.txt': json('human', 'mineral_stone', 'biome_grass') });
  const { fin } = await jugar(raiz, { sim: { eliminaciones: [{ id: 'f2', anio: 10 }] } });
  assert.deepEqual(fin.elecciones.f1, { raza: 'civ_penguin', mineral: 'mineral_stone', bioma: 'biome_permafrost' }); assert.equal(fin.infracciones.f1, 0);
  await rm(raiz, { recursive: true, force: true });
});

test('sin archivo de elección: jugada por defecto con infracción; sin archivo de intervención: esperar sin infracción', async () => {
  const raiz = await carpeta({}, { 'etapa1.txt': json('human', 'mineral_stone', 'biome_grass'), 'desarrollo-1.txt': esperar });
  const { fin, eventos } = await jugar(raiz, { sim: { eliminaciones: [{ id: 'f2', anio: 60 }] } });
  assert.deepEqual(fin.elecciones.f1, { raza: 'human', mineral: 'mineral_stone', bioma: null }); assert.equal(fin.infracciones.f1, 1);
  assert.equal(fin.infracciones.f2, 0);
  assert.ok(eventos.some(e => e.tipo === 'intervencion' && e.participant_id === 'f1' && e.acciones[0].action === 'esperar'));
  await rm(raiz, { recursive: true, force: true });
});

test('una partida con respuestas guardadas y el simulado se reproduce de forma determinista dos veces', async () => {
  const raiz = await carpeta({ 'etapa1.txt': json('orc', 'mineral_mythril', 'biome_savanna'), 'desarrollo-1.txt': '{"actions":[{"action":"crear_unidades","parameters":{"cantidad":3}}],"reasoning_summary":"Más gente."}', 'guerra-1.txt': '{"actions":[{"action":"maldecir","parameters":{"objetivo":"f2","gotas":2}}],"reasoning_summary":"Ataque."}' },
    { 'etapa1.txt': json('human', 'mineral_gold', 'biome_grass'), 'desarrollo-2.txt': esperar });
  const resumen = async () => { const { r, fin } = await jugar(raiz); return { ganador: r.ganador, razon: r.razon, clasificacion: r.clasificacion, puntos: r.puntos, snapshot: fin.snapshot, infracciones: fin.infracciones, anio: fin.anio }; };
  assert.deepEqual(await resumen(), await resumen());
  await rm(raiz, { recursive: true, force: true });
});

test('CLI: --respuestas=<carpeta> juega con las respuestas guardadas, sin modelos ni pasarela, y guarda el reporte', async () => {
  const raiz = await carpeta({ 'etapa1.txt': json('dwarf', 'mineral_stone', 'biome_grass') }, { 'etapa1.txt': json('elf', 'mineral_stone', 'biome_grass') });
  const salida = await mkdtemp(join(tmpdir(), 'llanura-cli-resp-')), texto = [];
  const codigo = await correrCli([`--respuestas=${raiz}`, '--modelo-a=chat-uno', '--modelo-b=chat-dos', `--salida=${salida}`, '--anio-muro=40', '--anio-limite=60', '--intervenciones=10,20,30'], { salida: t => texto.push(t), env: {}, llamar: async () => { throw new Error('no debe llamarse a ningún modelo'); } });
  assert.equal(codigo, 0, texto.join('\n'));
  const resumen = JSON.parse(texto.join('\n'));
  assert.deepEqual(resumen.clasificacion.map(c => c.modelo).sort(), ['chat-dos', 'chat-uno']); assert.equal(resumen.consumo.costo, 0);
  assert.equal((await readdir(salida)).length, 1);
  const sinCarpeta = [];
  assert.notEqual(await correrCli(['--respuestas=/no/existe/jamas', `--salida=${salida}`], { salida: t => sinCarpeta.push(t), env: {} }), 0);
  await rm(raiz, { recursive: true, force: true }); await rm(salida, { recursive: true, force: true });
});
