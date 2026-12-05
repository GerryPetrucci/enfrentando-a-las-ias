#!/usr/bin/env node
// «Solo mirar el mapa» del formato llanura: crea el mundo llano (una region por civilizacion, su bioma, muro y minerales) con las elecciones que pidas, SIN jugar
// la partida, y lo deja pausado para explorarlo. Sin modelos, sin API. Para el juego real necesita las variables del puente (las pone worldbox-puente/grabar-llanura.ps1 -Modo mundo).
//
//   node herramientas/worldbox-llanura-mundo.mjs --adaptador=http --tamano=small --raza-a=human --bioma-a=biome_grass --raza-b=civ_dog --bioma-b=biome_savanna
//   Opciones: --tamano=tiny|small|standard|large|huge (o --mapa=N, multiplo de 16)  --raza-a --raza-b --mineral-a --mineral-b --bioma-a --bioma-b (sin bioma = pasto)
//             --cantidad-minerales=1..24  --velocidad-desarrollo=xN  --anios=N  --zoom=N  --sin-esperar  --espera-ms=N  --semilla=N
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';
import { crearAdaptadorHttp } from '../src/worldbox/adaptador-http.js';
import { crearAdaptadorLlanuraSimulado } from '../src/worldbox/llanura/adaptador-llanura-simulado.js';
import { partidaLlanuraDesdeCli } from '../src/worldbox/llanura/correr-llanura.js';
import { evaluarInicio, validarPartidaLlanura } from '../src/worldbox/llanura/reglas-llanura.js';
import { idJuegoRaza, opcionesControlEra } from '../src/worldbox/era/reglas-era.js';
import { leerArgumentos } from './worldbox-era-verificar.mjs';

const mediana = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const BIOMA_NINGUNO = 'biome_grass';

export async function main(args = process.argv.slice(2), { salida = t => console.log(t), env = process.env, entrada = process.stdin, adaptador: inyectado = null } = {}) {
  const o = leerArgumentos(args);
  const partida = partidaLlanuraDesdeCli({ ...o, anios: undefined, 'sin-esperar': undefined, 'espera-ms': undefined, zoom: undefined });
  validarPartidaLlanura(partida);
  const eleccion = { f1: { raza: o['raza-a'] ?? 'human', mineral: o['mineral-a'] ?? 'mineral_stone', bioma: o['bioma-a'] ?? null }, f2: { raza: o['raza-b'] ?? 'human', mineral: o['mineral-b'] ?? 'mineral_stone', bioma: o['bioma-b'] ?? null } };
  const ids = ['f1', 'f2'];
  for (const id of ids) {
    const v = evaluarInicio({ raza: eleccion[id].raza, mineral: eleccion[id].mineral, bioma: eleccion[id].bioma ?? 'ninguno' });
    if (!v.ok) { salida(`La elección de ${id === 'f1' ? 'a' : 'b'} no es válida: ${v.errores.map(e => `${e.codigo} (${e.detalle})`).join('; ')}`); return 1; }
  }
  const adaptador = inyectado ?? (o.adaptador === 'http' ? crearAdaptadorHttp({ url: env.WORLDBOX_PUENTE_URL, token: env.WORLDBOX_PUENTE_TOKEN, timeoutMs: 120000 }) : crearAdaptadorLlanuraSimulado());
  const info = await adaptador.info();
  const llanura = { regiones: partida.regiones, biomas: Object.fromEntries(ids.map(id => [id, eleccion[id].bioma ?? BIOMA_NINGUNO])), muro: { ancho: partida.muroAncho }, ...opcionesControlEra(partida), leyes: partida.leyes, edad: partida.edad, pausar_edades: true,
    minerales: ids.map(id => ({ faccion: id, mineral: eleccion[id].mineral, cantidad: partida.cantidadMinerales, radio: partida.radioMinerales })) };
  const opciones = { velocidad: partida.velocidadDesarrollo, plantilla: 'boring_plains', unidades_iniciales: partida.unidadesIniciales, llanura };
  salida(`Creando el mundo llano: tamaño ${partida.tamanoMapa}, muro ${partida.muroAncho} casillas, minerales ${partida.cantidadMinerales} por región, velocidad ${partida.velocidadDesarrollo}...`);
  const t0 = Date.now();
  let r, intentos = 0, ultimo;
  while (!r && intentos < partida.intentosMundo) { intentos++; try { r = await adaptador.reiniciarEscenario({ semilla: Number(o.semilla ?? 1), tamano_mapa: partida.tamanoMapa, facciones: ids.map(id => ({ id, especie: o.adaptador === 'http' ? idJuegoRaza(eleccion[id].raza) : eleccion[id].raza })), opciones }); } catch (e) { ultimo = e; if (e.codigo !== 'error_interno') throw e; } }
  if (!r) throw ultimo;
  const generacionMs = Date.now() - t0;
  salida(`Mundo creado en ${(generacionMs / 1000).toFixed(1)} s (${intentos} intento(s)).`);
  salida(JSON.stringify({ generacion_ms: generacionMs, intentos, mundo: r.mundo ?? null, hash_mundo: r.hash_mundo, era: r.era ?? null, calidad_sitio: Object.fromEntries((r.facciones ?? []).filter(f => f.calidad_sitio !== undefined).map(f => [f.id, f.calidad_sitio])) }, null, 2));
  if (info.capacidades?.interfaz && typeof adaptador.interfaz === 'function') { try { await adaptador.interfaz({ visible: true }); } catch { /* sin interfaz */ } }
  if (o.zoom !== undefined && typeof adaptador.camara === 'function') { try { await adaptador.camara({ faccion: 'f1', zoom: Number(o.zoom) }); salida(`Cámara en zoom ${o.zoom} sobre la civilización A.`); } catch (e) { salida(`La cámara no respondió (${e.codigo ?? e.message}).`); } }
  let estado = await adaptador.era.estado(0);
  salida(`Año ${estado.anio}: ${estado.civilizaciones.map(c => `${c.id} ${c.especie} población ${c.poblacion}, ciudades ${c.ciudades}`).join(' | ')}; muro ${estado.muro.puesto ? 'puesto' : 'no hay'}.`);
  const anios = Number(o.anios ?? 0);
  if (anios > 0) {
    const tiempos = [], ini = Date.now();
    for (let i = 0; i < anios; i++) { const t = Date.now(); await adaptador.avanzar({ segundos_juego: partida.segundosAvance }); tiempos.push(Date.now() - t); }
    estado = await adaptador.era.estado(0);
    salida(`Avanzados ${anios} años a ${partida.velocidadDesarrollo} en ${((Date.now() - ini) / 1000).toFixed(1)} s (mediana ${mediana(tiempos)} ms por año, máx ${Math.max(...tiempos)} ms). Año ${estado.anio}: ${estado.civilizaciones.map(c => `${c.id} población ${c.poblacion}, ciudades ${c.ciudades}, territorio ${c.territorio}`).join(' | ')}.`);
  }
  if (o['espera-ms'] !== undefined) {
    salida(`El mundo queda pausado ${Number(o['espera-ms']) / 1000} s (para capturas o pruebas)...`);
    await new Promise(res => setTimeout(res, Number(o['espera-ms'])));
  } else if (o['sin-esperar'] !== true) {
    salida('El mundo está PAUSADO y es tuyo: explóralo en el juego (cámara, ventanas, mapa político...). Pulsa Enter aquí para soltar el juego.');
    await new Promise(res => { const rl = createInterface({ input: entrada, terminal: false }); rl.once('line', () => { rl.close(); res(); }); rl.once('close', res); });
  }
  try { await adaptador.cerrar(); } catch { /* ya estaba cerrado */ }
  return 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then(c => { process.exitCode = c; }).catch(e => { console.error(`worldbox-llanura-mundo: ${e.codigo ?? e.message}`); process.exitCode = 1; });
}
