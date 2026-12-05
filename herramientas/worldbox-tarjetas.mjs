#!/usr/bin/env node
// Tarjetas ESTATICAS de WorldBox «llanura» para el video por tramos (fase F2 de privado/planes/worldbox-video-por-tramos-plan-2026-11-18.md): portada, mapa, razas, terreno, calendario,
// intervenciones y como se gana, en 16:9 y 9:16. Los textos y las cifras salen del reglamento y del catalogo reales (src/worldbox/llanura, src/worldbox/era): si cambian, la tarjeta cambia sola.
// Abre web/worldbox-tarjetas.html con Chrome o Edge sin cabeza y captura un PNG por tarjeta y formato; antes de capturar comprueba que la pagina termino de dibujarse y que NADA sale de la
// zona segura. No llama a ningun modelo, no sube nada y no gasta saldo.
//
//   node herramientas/worldbox-tarjetas.mjs [--salida=CARPETA] [--tarjeta=mapa,razas] [--formato=16x9,9x16] [--captura=PNG] [--chrome=RUTA]
//
// --salida    carpeta de los PNG (por omision grabaciones/listos/worldbox/tarjetas-estaticas)
// --captura   un PNG del mundo real (el cuadrado del mapa) para ilustrar la tarjeta «mapa»; sin el, la tarjeta dibuja un esquema
// Para verlas sin generar nada, abre la pagina con el servidor del proyecto no sirve (necesita los datos): usa esta herramienta.

import { spawnSync } from 'node:child_process';
import { mkdirSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buscarChrome } from './capturar-escena.mjs';
import { servirWeb, ejecutar, medidasDePng } from './gancho-imagen.mjs';
import { PERFIL_LLANURA, CATALOGO_ERA, calendarioLlanura, totalLlamadasLlanura, resolverPartidaLlanura } from '../src/worldbox/llanura/reglas-llanura.js';
import { PRESUPUESTO_PUNTOS, INTERVENCION, PESOS_ERA, razasOfrecidas, accionesIntervencion } from '../src/worldbox/era/reglas-era.js';
import { TARJETAS_ESTATICAS, FORMATOS_TARJETA, medidasDeTarjeta, direccionDeTarjeta, nombreDeTarjeta } from '../web/casino/worldbox-tarjetas.js';

const PESO_NOMBRES = { poblacion: 'Población', territorio: 'Territorio', ciudades: 'Ciudades', edificios: 'Edificios', ejercito: 'Ejército' };

// El modelo de las tarjetas (datos reales del reglamento). `partida` y `catalogo` se pueden cambiar (las pruebas).
export function modeloTarjetasEstaticas({ partida = resolverPartidaLlanura({}), catalogo = CATALOGO_ERA, perfil = PERFIL_LLANURA } = {}) {
  const t = INTERVENCION.topes;
  const TEXTOS = {
    esperar: 'No hacer nada.',
    crear_unidades: `1 a 5 adultos de tu especie junto a tu ciudad. Tope: ${t.unidades} en toda la partida.`,
    donar_recursos: `1 a 10 de madera, piedra, oro o metales comunes al almacén de tu ciudad. Tope: ${t.donado} en la partida.`,
    bendecir: `1 a 3 gotas sobre tus unidades: más salud máxima. Tope: ${t.poderes} poderes en la partida.`,
    maldecir: '1 a 3 gotas de maldición sobre un rival: sus unidades pierden salud. Cuenta como poder.',
    incendiar: '1 a 3 gotas de fuego sobre un rival: sus unidades pierden salud. Cuenta como poder.',
  };
  const NOMBRES = { esperar: 'Esperar', crear_unidades: 'Crear unidades', donar_recursos: 'Donar recursos', bendecir: 'Bendecir', maldecir: 'Maldecir', incendiar: 'Incendiar' };
  const enDesarrollo = new Set(accionesIntervencion('desarrollo').map((a) => a.nombre));
  const acciones = accionesIntervencion('guerra').filter((a) => TEXTOS[a.nombre])
    .map((a) => ({ id: a.nombre, nombre: NOMBRES[a.nombre], puntos: a.puntos, texto: TEXTOS[a.nombre], guerra: !enDesarrollo.has(a.nombre) }));
  const calendario = calendarioLlanura(partida).map((h) => {
    if (h.tipo === 'eleccion') return { anio: h.anio, clase: 'eleccion', titulo: 'Elección', detalle: 'Raza, mineral y bioma' };
    if (h.tipo === 'muro') return { anio: h.anio, clase: 'muro-cae', titulo: 'Cae el muro', detalle: 'Empieza la guerra' };
    if (h.fase === 'guerra') return { anio: h.anio, clase: 'guerra-i', titulo: `Intervención de guerra ${h.indice}`, detalle: 'Hasta con maldiciones y fuego' };
    return { anio: h.anio, clase: 'intervencion', titulo: `Intervención ${h.indice}`, detalle: 'De desarrollo' };
  });
  calendario.push({ anio: partida.anioLimite, clase: 'limite', titulo: 'Límite', detalle: 'Si siguen varias vivas, decide el puntaje' });
  return {
    reglas: { rules_version: perfil.rules_version, prompt_version: perfil.prompt_version, catalogo_version: catalogo.catalogo_version },
    decisiones: totalLlamadasLlanura(partida),
    anioMuro: partida.anioMuro, anioLimite: partida.anioLimite,
    mapa: { tamano: partida.tamanoMapa, regiones: partida.regiones, orientacion: partida.orientacion, muroAncho: partida.muroAncho, habitantes: partida.unidadesIniciales, depositos: partida.cantidadMinerales, captura: null },
    razas: razasOfrecidas(catalogo).map((r) => r.nombre),
    minerales: catalogo.minerales.map((m) => ({ nombre: m.nombre, costo: m.costo, efecto: m.efecto_es })),
    biomas: catalogo.biomas.map((b) => ({ nombre: b.nombre, costo: b.costo })),
    presupuesto: PRESUPUESTO_PUNTOS.etapa1,
    calendario,
    intervencion: { puntos: INTERVENCION.puntosAccion, maxAcciones: INTERVENCION.maxAcciones, acciones },
    puntaje: Object.entries(PESOS_ERA).filter(([k]) => PESO_NOMBRES[k]).map(([k, peso]) => ({ nombre: PESO_NOMBRES[k], peso })),
    penalizacion: PESOS_ERA.penalizacion,
  };
}

// La captura del mundo real viaja dentro del modelo como direccion de datos y reducida a 800x800 en JPEG con ffmpeg: medido el 19-11-2026, con una captura de 1000x1000 en PNG (670 KB) el navegador sin
// cabeza no terminaba de dibujar la tarjeta dentro de su presupuesto de tiempo virtual; con el JPEG de 160 KB si. Sin ffmpeg se usa el archivo tal cual.
export function direccionDeDatosDeCaptura(ruta, ffmpeg = 'ffmpeg') {
  const tmp = mkdtempSync(join(tmpdir(), 'captura-mapa-'));
  try {
    const jpg = join(tmp, 'mapa.jpg');
    const r = spawnSync(ffmpeg, ['-v', 'error', '-y', '-i', resolve(ruta), '-vf', 'scale=800:800:force_original_aspect_ratio=decrease', '-q:v', '3', jpg], { encoding: 'utf8' });
    if (!r.error && r.status === 0 && existsSync(jpg)) return `data:image/jpeg;base64,${readFileSync(jpg).toString('base64')}`;
    return `data:image/${/\.jpe?g$/i.test(ruta) ? 'jpeg' : 'png'};base64,${readFileSync(ruta).toString('base64')}`;
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

const COMO_ROOT =typeof process.getuid === 'function' && process.getuid() === 0;

// Captura una tarjeta. Lanza si no hay navegador, si la pagina no termino de dibujarse, si algo se sale de la zona segura o si el PNG no mide lo que el formato.
export async function renderizarTarjeta({ id, formato, destino, servidor, chrome = buscarChrome() }) {
  const m = medidasDeTarjeta(formato);
  // `id` puede ser una estatica o una dinamica de una partida (elecciones, intervencion-N, resultado): si no existe, la pagina lo dice y no termina de dibujarse.
  if (!chrome) throw new Error('No encontré Chrome ni Edge. Pasa --chrome=RUTA o define CHROME_PATH.');
  const perfil = mkdtempSync(join(tmpdir(), 'tarjeta-chrome-'));
  const base = ['--headless=new', `--user-data-dir=${perfil}`, ...(COMO_ROOT ? ['--no-sandbox'] : []), '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', `--window-size=${m.ancho},${m.alto}`, '--virtual-time-budget=8000'];
  const url = `http://127.0.0.1:${servidor.puerto}/${direccionDeTarjeta({ id, formato })}`;
  try {
    mkdirSync(resolve(destino, '..'), { recursive: true });
    const dom = (await ejecutar(chrome, [...base, '--dump-dom', url], 120000, true)).stdout;
    if (!/data-lista="1"/.test(dom)) throw new Error(`${id} ${formato}: la página no terminó de dibujarse (${(dom.match(/<body[^>]*data-error="1"[^>]*>([^<]*)/) ?? [])[1] ?? `sin detalle; el navegador devolvió ${dom.length} caracteres${/<main/.test(dom) ? '' : ' y ninguna tarjeta'}`}).`);
    const fuera = Number((dom.match(/data-fuera="(\d+)"/) ?? [])[1]);
    if (fuera !== 0) throw new Error(`${id} ${formato}: ${Number.isNaN(fuera) ? 'no pude medir' : fuera} elemento(s) se salen de la zona segura o desbordan su caja.`);
    const r = await ejecutar(chrome, [...base, `--screenshot=${resolve(destino)}`, url]);
    if (!existsSync(destino)) throw new Error(`El navegador no dejó la imagen (${String(r.stderr).trim().slice(-300) || `estado ${r.estado}`}).`);
    const { ancho, alto } = medidasDePng(destino);
    if (ancho !== m.ancho || alto !== m.alto) throw new Error(`La imagen salió de ${ancho}x${alto} y el formato ${formato} es de ${m.ancho}x${m.alto}.`);
    return { id, formato, destino, ancho, alto };
  } finally {
    rmSync(perfil, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

async function principal() {
  const a = Object.fromEntries(process.argv.slice(2).map((x) => { const [k, ...v] = x.replace(/^--/, '').split('='); return [k, v.length ? v.join('=') : 'true']; }));
  const salir = (msg) => { console.error(`\n  ${msg}\n`); process.exit(1); };
  const salida = resolve(a.salida ?? 'grabaciones/listos/worldbox/tarjetas-estaticas');
  if (String(a.salida ?? '').split(/[\\/]/).includes('..')) salir('La salida no puede contener «..».');
  const tarjetas = String(a.tarjeta ?? TARJETAS_ESTATICAS.join(',')).split(','), formatos = String(a.formato ?? FORMATOS_TARJETA.join(',')).split(',');
  const modelo = modeloTarjetasEstaticas(), rutas = {};
  if (a.captura) {
    if (!existsSync(a.captura)) salir(`No existe la captura ${a.captura}.`);
    modelo.mapa.captura = direccionDeDatosDeCaptura(a.captura);
  }
  rutas['/datos-tarjetas.json'] = { tipo: 'application/json; charset=utf-8', contenido: JSON.stringify(modelo) };
  const servidor = await servirWeb(undefined, rutas);
  try {
    const fallos = [];
    for (const id of tarjetas) for (const formato of formatos) {
      try {
        const r = await renderizarTarjeta({ id, formato, destino: join(salida, nombreDeTarjeta({ id, formato })), servidor, chrome: a.chrome ?? buscarChrome() });
        console.log(`  ${id.padEnd(15)} ${formato.padEnd(5)} ${r.ancho}x${r.alto}  ${r.destino}`);
      } catch (err) { fallos.push(err.message); }
    }
    if (fallos.length) salir(`${fallos.length} tarjeta(s) sin generar:\n  - ${fallos.join('\n  - ')}`);
  } finally { await servidor.cerrar(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) principal();
