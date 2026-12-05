import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolverPartidaLlanura, validarPartidaLlanura } from '../../worldbox/llanura/reglas-llanura.js';
import { main, partidaLlanuraDesdeCli, OPCIONES_LLANURA } from '../../worldbox/llanura/correr-llanura.js';
import { reporteLlanura, reconstruirReporteLlanura } from '../../worldbox/llanura/reporte-llanura.js';

async function ejecutar(args, io = {}) {
  const salida = await mkdtemp(join(tmpdir(), 'llanura-cli-'));
  const texto = [];
  const codigo = await main([...args, `--salida=${salida}`], { salida: t => texto.push(t), env: {}, ...io });
  return { codigo, texto: texto.join('\n'), salida, limpiar: () => rm(salida, { recursive: true, force: true }) };
}
const llamarQueFalla = async () => { throw new Error('no debe llamarse a ningún modelo'); };

test('partidaLlanuraDesdeCli({}) iguala la partida por omisión y acepta calendarios propios', () => {
  assert.deepEqual(partidaLlanuraDesdeCli({}), resolverPartidaLlanura());
  const p = partidaLlanuraDesdeCli({ intervenciones: '30,150,250', 'intervenciones-guerra': '1,2', tamano: 'standard', 'anio-muro': '400', 'velocidad-guerra': 'x10' });
  validarPartidaLlanura(p);
  assert.deepEqual(p.intervencionesDesarrollo, [30, 150, 250]); assert.deepEqual(p.intervencionesGuerra, [1, 2]); assert.equal(p.tamanoMapa, 256); assert.equal(p.anioMuro, 400); assert.equal(p.anioLimite, 550); assert.equal(p.velocidadGuerra, 'x10');
  for (const k of ['regiones', 'tamano', 'intervenciones', 'intervenciones-guerra', 'anio-muro', 'anio-limite', 'velocidad-desarrollo', 'velocidad-guerra', 'modo', 'semilla', 'modelo-a', 'modelo-b']) assert.ok(OPCIONES_LLANURA.includes(k), k);
});

test('--regiones=3 se rechaza con un mensaje claro y sin jugar', async () => {
  const r = await ejecutar(['--regiones=3'], { llamar: llamarQueFalla });
  assert.notEqual(r.codigo, 0); assert.match(r.texto, /regiones/i); assert.match(r.texto, /2/);
  assert.deepEqual(await readdir(r.salida), []);
  await r.limpiar();
});

test('opciones desconocidas, repetidas o mal formadas se rechazan sin jugar', async () => {
  for (const args of [['--formato=era'], ['--semilla=1', '--semilla=2'], ['--semilla=abc'], ['--intervenciones=a,b'], ['semilla']]) {
    const r = await ejecutar(args, { llamar: llamarQueFalla });
    assert.notEqual(r.codigo, 0, args.join(' ')); assert.deepEqual(await readdir(r.salida), []);
    await r.limpiar();
  }
});

test('partida con bots: escribe evento, reporte y resumen público con versiones, clasificación y año de cada eliminación; jamás llama a un modelo', async () => {
  const r = await ejecutar(['--adaptador=simulado', '--partidas=1', '--semilla=3'], { llamar: llamarQueFalla, sim: { eliminaciones: [{ id: 'f2', anio: 15 }] } });
  assert.equal(r.codigo, 0);
  const resumen = JSON.parse(r.texto);
  assert.equal(resumen.rules_version, 'llanura-1.0'); assert.equal(resumen.prompt_version, 'llanura-1.1'); assert.equal(resumen.completo, true); assert.equal(resumen.razon, 'eliminacion');
  assert.deepEqual(resumen.clasificacion.map(c => [c.puesto, c.participante, c.estado]), [[1, 'f1', 'ganadora'], [2, 'f2', 'eliminada']]);
  assert.deepEqual(resumen.eliminaciones.map(e => [e.id, e.anio, e.puesto]), [['f2', 15, 2]]);
  assert.deepEqual(resumen.modelos.map(m => [m.participant_id, m.llamadas, m.infracciones, m.fallos_tecnicos]), [['f1', 1, 0, 0], ['f2', 1, 0, 0]]);
  const [carpeta] = await readdir(r.salida);
  const archivos = await readdir(join(r.salida, carpeta));
  for (const a of ['eventos.jsonl', 'reporte.json', 'resumen-publico.json', 'clasificacion.csv', 'llamadas.csv', 'linea-de-tiempo.json']) assert.ok(archivos.includes(a), a);
  const publico = JSON.parse(await readFile(join(r.salida, carpeta, 'resumen-publico.json'), 'utf8'));
  assert.equal(publico.rules_version, 'llanura-1.0'); assert.equal(publico.eliminaciones[0].anio, 15);
  await r.limpiar();
});

test('--muestreo-anios=1 llega al orquestador (registro de cada año); un valor fuera de rango se rechaza sin jugar', async () => {
  const r = await ejecutar(['--adaptador=simulado', '--partidas=1', '--semilla=3', '--anio-muro=40', '--anio-limite=50', '--intervenciones=10,20,30', '--muestreo-anios=1'], { llamar: llamarQueFalla });
  assert.equal(r.codigo, 0, r.texto);
  const [carpeta] = await readdir(r.salida);
  const eventos = (await readFile(join(r.salida, carpeta, 'eventos.jsonl'), 'utf8')).split('\n').filter(Boolean).map(l => JSON.parse(l));
  assert.equal(eventos.find(e => e.tipo === 'inicio').config.muestreo_anios, 1);
  assert.ok(eventos.filter(e => e.tipo === 'anio').length >= 20);
  await r.limpiar();
  const mal = await ejecutar(['--adaptador=simulado', '--partidas=1', '--muestreo-anios=0'], { llamar: llamarQueFalla });
  assert.notEqual(mal.codigo, 0); assert.deepEqual(await readdir(mal.salida), []);
  await mal.limpiar();
});

test('--primero=f2 llega al orquestador (queda en el inicio); un asiento inexistente se rechaza sin jugar', async () => {
  const r = await ejecutar(['--adaptador=simulado', '--partidas=1', '--semilla=3', '--anio-muro=40', '--anio-limite=50', '--intervenciones=10,20,30', '--primero=f2'], { llamar: llamarQueFalla });
  assert.equal(r.codigo, 0, r.texto);
  const [carpeta] = await readdir(r.salida);
  const eventos = (await readFile(join(r.salida, carpeta, 'eventos.jsonl'), 'utf8')).split('\n').filter(Boolean).map(l => JSON.parse(l));
  assert.equal(eventos.find(e => e.tipo === 'inicio').config.primero, 'f2');
  await r.limpiar();
  const mal = await ejecutar(['--adaptador=simulado', '--partidas=1', '--primero=f9'], { llamar: llamarQueFalla });
  assert.notEqual(mal.codigo, 0); assert.deepEqual(await readdir(mal.salida), []);
  await mal.limpiar();
});

test('--bioma-a/-b y --mineral-a/-b fijan la eleccion de los bots; una combinacion fuera del reglamento se rechaza sin jugar', async () => {
  const r = await ejecutar(['--adaptador=simulado', '--partidas=1', '--semilla=3', '--anio-muro=40', '--anio-limite=50', '--intervenciones=10,20,30', '--modelo-b=bot-llanura-militar', '--raza-a=orc', '--raza-b=orc', '--bioma-a=biome_grass', '--mineral-a=mineral_gold', '--bioma-b=biome_celestial', '--mineral-b=mineral_gold'], { llamar: llamarQueFalla });
  assert.equal(r.codigo, 0, r.texto);
  const [carpeta] = await readdir(r.salida);
  const eventos = (await readFile(join(r.salida, carpeta, 'eventos.jsonl'), 'utf8')).split('\n').filter(Boolean).map(l => JSON.parse(l));
  const fin = eventos.find(e => e.tipo === 'fin');
  assert.deepEqual(fin.elecciones.f1, { raza: 'orc', mineral: 'mineral_gold', bioma: 'biome_grass' });
  assert.deepEqual(fin.elecciones.f2, { raza: 'orc', mineral: 'mineral_gold', bioma: 'biome_celestial' });
  await r.limpiar();
  const mal = await ejecutar(['--adaptador=simulado', '--partidas=1', '--bioma-a=biome_celestial', '--mineral-a=mineral_adamantine'], { llamar: llamarQueFalla });
  assert.notEqual(mal.codigo, 0); assert.deepEqual(await readdir(mal.salida), []);
  await mal.limpiar();
});

test('reporteLlanura: se reconstruye solo desde el log y trae marcadores de muro, eliminación y fin', async () => {
  const r = await ejecutar(['--adaptador=simulado', '--anio-muro=40', '--anio-limite=60', '--intervenciones=10,20,30'], { llamar: llamarQueFalla, sim: { eliminaciones: [{ id: 'f1', anio: 50 }] } });
  const [carpeta] = await readdir(r.salida);
  const eventos = (await readFile(join(r.salida, carpeta, 'eventos.jsonl'), 'utf8')).split('\n').filter(Boolean).map(l => JSON.parse(l));
  const { resumen_publico, marcadores } = reporteLlanura({ eventos });
  assert.deepEqual(reconstruirReporteLlanura(eventos), reconstruirReporteLlanura(eventos));
  assert.equal(resumen_publico.rules_version, 'llanura-1.0'); assert.equal(resumen_publico.ganador, 'f2');
  assert.deepEqual(marcadores.map(m => [m.tipo, m.anio]), [['muro_cae', 40], ['civilizacion_eliminada', 50], ['fin', 50]]);
  assert.ok(!JSON.stringify(resumen_publico).includes('action_raw'), 'el resumen público no lleva respuestas crudas');
  await r.limpiar();
});

test('un modelo que no es bot sin --modo=pago se rechaza antes de crear la pasarela', async () => {
  const r = await ejecutar(['--modelo-a=openai/gpt-x', '--presupuesto=1', '--tarifa-entrada=1', '--tarifa-salida=1'], { llamar: llamarQueFalla });
  assert.notEqual(r.codigo, 0); assert.match(r.texto, /pago/i); assert.deepEqual(await readdir(r.salida), []);
  await r.limpiar();
});

test('con --modo=pago explícito, presupuesto y tarifas, usa la pasarela con el modelo inyectado y registra el costo', async () => {
  const eleccion = JSON.stringify({ actions: [{ action: 'elegir_inicio', parameters: { raza: 'dwarf', mineral: 'mineral_stone', bioma: 'biome_grass' } }], reasoning_summary: 'Prueba.' });
  const esperar = JSON.stringify({ actions: [{ action: 'esperar', parameters: {} }], reasoning_summary: 'x' });
  const modelos = [];
  const llamar = async o => { modelos.push(o.modelo); return { texto: o.usuario.includes('"eleccion"') && !o.usuario.includes('"tu":null') ? esperar : eleccion, uso: { prompt_tokens: 100, completion_tokens: 20, cost: 0.001 }, finishReason: 'stop' }; };
  const r = await ejecutar(['--modo=pago', '--modelo-a=modelo/uno', '--modelo-b=modelo/dos', '--presupuesto=1', '--tarifa-entrada=1', '--tarifa-salida=1', '--semilla=2'], { llamar, sim: { eliminaciones: [{ id: 'f2', anio: 10 }] } });
  assert.equal(r.codigo, 0, r.texto);
  assert.ok(modelos.includes('modelo/uno') && modelos.includes('modelo/dos'));
  const resumen = JSON.parse(r.texto);
  assert.ok(resumen.consumo.costo > 0); assert.equal(resumen.ganador, 'f1');
  await r.limpiar();
});

test('--modo=pago sin presupuesto o sin tarifas se rechaza', async () => {
  const r = await ejecutar(['--modo=pago', '--modelo-a=modelo/uno', '--modelo-b=modelo/dos'], { llamar: llamarQueFalla });
  assert.notEqual(r.codigo, 0); assert.match(r.texto, /presupuesto/i);
  await r.limpiar();
});

test('herramienta del mundo: crea el mundo llano con las elecciones pedidas, informa y lo cierra sin jugar', async () => {
  const { main: mundo } = await import('../../../herramientas/worldbox-llanura-mundo.mjs');
  const { crearAdaptadorLlanuraSimulado } = await import('../../worldbox/llanura/adaptador-llanura-simulado.js');
  const adaptador = crearAdaptadorLlanuraSimulado(), texto = []; let pedido = null;
  const original = adaptador.reiniciarEscenario.bind(adaptador);
  adaptador.reiniciarEscenario = async x => { pedido = x; return original(x); };
  const codigo = await mundo(['--sin-esperar', '--raza-a=orc', '--bioma-a=biome_savanna', '--raza-b=civ_penguin', '--bioma-b=biome_permafrost', '--mineral-b=mineral_gold', '--anios=3', '--tamano=standard'], { salida: t => texto.push(t), adaptador });
  assert.equal(codigo, 0);
  assert.deepEqual(pedido.facciones.map(f => f.especie), ['orc', 'civ_penguin']);
  assert.deepEqual(pedido.opciones.llanura.biomas, { f1: 'biome_savanna', f2: 'biome_permafrost' });
  assert.equal(pedido.tamano_mapa, 256); assert.equal(pedido.opciones.llanura.muro.ancho, 2);
  assert.match(texto.join('\n'), /Mundo creado/); assert.match(texto.join('\n'), /Avanzados 3 años/);
  const incompatible = [];
  assert.equal(await mundo(['--sin-esperar', '--raza-a=civ_penguin', '--bioma-a=biome_desert'], { salida: t => incompatible.push(t), adaptador: crearAdaptadorLlanuraSimulado() }), 1);
  assert.match(incompatible.join('\n'), /bioma_incompatible/);
});

// ---- --grabacion (F1 del plan de video por tramos) ----
test('--grabacion: cuenta atrás y esperas por io, nombres de reino distintos y línea de tiempo con segundos reales desde «Listo para grabar»', async () => {
  const avisos = [], esperas = [], presentacion = [];
  const r = await ejecutar(['--adaptador=simulado', '--partidas=1', '--semilla=3', '--anio-muro=60', '--anio-limite=90', '--intervenciones=20,35,50', '--grabacion', '--cuenta=2', '--aviso-ms=11', '--fin-ms=22'],
    { llamar: llamarQueFalla, avisar: t => avisos.push(t), dormir: async ms => { esperas.push(ms); }, sim: { presentacion } });
  assert.equal(r.codigo, 0, r.texto);
  assert.ok(avisos.some(a => /Listo para grabar/.test(a)), avisos.join(' | '));
  assert.ok(esperas.includes(11) && esperas.includes(22), `esperas: ${esperas}`);
  const camaras = presentacion.filter(x => x[0] === 'camara').map(x => x[1]);
  assert.ok(presentacion.some(x => x[0] === 'interfaz' && x[1].visible === false), 'la interfaz del juego se oculta');
  assert.ok(camaras.length >= 1 && camaras.every(c => c.modo === 'mapa' || c.liberar === true), JSON.stringify(camaras));
  assert.equal(camaras.find(c => c.modo === 'mapa').zoom, 105, 'zoom por omision para el mapa de 192');
  const carpeta = join(r.salida, (await readdir(r.salida))[0]);
  const linea = JSON.parse(await readFile(join(carpeta, 'linea-de-tiempo.json'), 'utf8'));
  assert.ok(linea.eventos.filter(e => e.tipo === 'llamada').every(e => Number.isFinite(e.t_real_s)));
  await r.limpiar();
});

test('las opciones de grabación sin --grabacion se rechazan sin jugar', async () => {
  for (const a of ['--cuenta=3', '--fin-ms=5', '--sin-camara', '--interfaz-visible', '--aviso-ms=1', '--zoom-lejos=100']) {
    const r = await ejecutar([a], { llamar: llamarQueFalla });
    assert.notEqual(r.codigo, 0, a); assert.deepEqual(await readdir(r.salida), [], a);
    await r.limpiar();
  }
});

// ---- una partida GRABADA nunca arranca en x40 (regla del usuario, 19-11-2026) ----
test('--grabacion arranca en x1 (desarrollo y guerra, el orquestador no cambia la velocidad) y sube el limite de tiempo; sin --grabacion siguen x40 y x5', () => {
  const g = partidaLlanuraDesdeCli({ grabacion: true });
  assert.equal(g.velocidadDesarrollo, 'x1');
  assert.equal(g.velocidadGuerra, 'x1');
  assert.equal(g.maxTiempoMs, 36_000_000);
  const normal = partidaLlanuraDesdeCli({});
  assert.deepEqual([normal.velocidadDesarrollo, normal.velocidadGuerra], ['x40', 'x5']);
  assert.equal(normal.maxTiempoMs, 14_400_000);
});

test('--grabacion respeta lo que se pida a mano (velocidades y tiempo)', () => {
  const g = partidaLlanuraDesdeCli({ grabacion: true, 'velocidad-desarrollo': 'x5', 'velocidad-guerra': 'x2', 'tiempo-ms': '7200000' });
  assert.deepEqual([g.velocidadDesarrollo, g.velocidadGuerra, g.maxTiempoMs], ['x5', 'x2', 7_200_000]);
});
