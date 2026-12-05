#!/usr/bin/env node
// Tarjetas PNG del video de «Stellaris · Los Decretos» (video por tramos: tramos grabados con OBS + tarjetas entre ellos; el usuario narra con su voz en el editor). Mismo
// mecanismo que las de WorldBox (herramientas/worldbox-tarjetas.mjs): un servidor local sirve web/ y los datos, Chrome o Edge sin cabeza dibuja web/stellaris-tarjetas.html y
// se captura un PNG por tarjeta y formato (16:9 de 1920x1080 y 9:16 de 1080x1920), comprobando antes que la pagina termino de dibujarse y que NADA sale de la zona segura.
// Todo sale de los datos: el eventos.jsonl de la partida (diseños, decisiones, ordenes aplicadas, volcados, resultado), el grafo de la arena (src/stellaris/escenario.js), los
// catalogos de decretos y diseño y los nombres OFICIALES en español del juego (herramientas/stellaris-oficiales.json, sacado del juego instalado con --actualizar-oficiales).
// No llama a ningun modelo, no toca el juego, no sube nada y no gasta saldo.
//
//   node herramientas/stellaris-tarjetas.mjs --eventos=RUTA/eventos.jsonl --salida=CARPETA [--modelos=Claude,GPT,Gemini] [--formato=16x9|9x16|ambos] [--tarjeta=portada,ventana-2] [--chrome=RUTA]
//   node herramientas/stellaris-tarjetas.mjs --eventos=... --salida=... --solo-datos      (escribe datos-tarjetas.json y no abre el navegador)
//   node herramientas/stellaris-tarjetas.mjs --actualizar-oficiales [--juego=CARPETA_DE_STELLARIS]  (relee nombres y puntuacion del juego; solo lectura del juego)
//
// --modelos   etiqueta del modelo de cada asiento, en orden 1,2,3 (por omision la del eventos.jsonl: «modelo:chat-a» se lee «chat-a»)
// --faltantes solo captura las que faltan o quedaron viejas (mas antiguas que la pagina, su estilo, su modulo o los datos)   --paralelo=N cuantas a la vez (3)
// --datos     en vez de --eventos, un datos-tarjetas.json ya armado (el que deja cada corrida en la salida; sirve para retocar textos de prueba o el peor caso de las pruebas)
// Mientras stellaris.exe este abierto se niega a capturar (el navegador sin cabeza compite por la GPU y la partida se esta grabando): --aunque-stellaris lo fuerza.
// Destino de una partida oficial: grabaciones/listos/stellaris/<fecha>_seed-<semilla>/tarjetas/

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buscarChrome } from './capturar-escena.mjs';
import { servirWeb, ejecutar, medidasDePng } from './gancho-imagen.mjs';
import { crearEscenario } from '../src/stellaris/escenario.js';
import { CALENDARIO, CATALOGO_DECRETOS, RULES_VERSION } from '../src/stellaris/reglas-decretos.js';
import { CATALOGO_DISENO } from '../src/stellaris/diseno-imperio.js';
import { parsearLocalizacion } from '../src/stellaris/narracion/hoja-narracion.js';
import { PALETA, STELLARIS_ASIENTOS } from '../web/paleta.js';
import { FORMATOS_TARJETA, medidasDeTarjeta, direccionDeTarjeta, nombreDeTarjeta, tarjetasDe } from '../web/casino/stellaris-tarjetas.js';

const AQUI = dirname(fileURLToPath(import.meta.url));
export const RUTA_OFICIALES = join(AQUI, 'stellaris-oficiales.json');
export const CARPETA_JUEGO = 'C:/Program Files (x86)/Steam/steamapps/common/Stellaris';
const ASIENTOS = [1, 2, 3];

// ---------------------------------------------------------------- nombres oficiales y puntuacion del juego

// Las claves del juego que las tarjetas nombran (todas salen de los catalogos: si se agrega un civico o un edicto, se pide su nombre).
export function clavesOficiales() {
  const d = CATALOGO_DISENO, c = CATALOGO_DECRETOS, k = new Set();
  for (const g of ['eticas', 'autoridades', 'civicos', 'rasgos', 'clases']) for (const v of Object.values(d[g])) k.add(v.clave);
  for (const v of Object.values(c.postura)) k.add(`personality_${v.clave}`);
  for (const v of Object.values(c.edicto)) k.add(`edict_${v.clave}`);
  for (const g of Object.values(c.politica)) { k.add(`policy_${g.clave}`); for (const o of Object.values(g.opciones)) k.add(o.clave); }
  for (const x of ['ACTION_DECLARE_WAR_TITLE', 'war_goal_wg_conquest', 'TRUCE', 'EDICTS', 'POLICIES']) k.add(x);
  return [...k].sort();
}
export const CLAVES_PUNTUACION = ['SCORE_ECONOMIC_POWER', 'SCORE_TECH_POWER', 'SCORE_MILITARY_POWER', 'SCORE_POPS', 'SCORE_PLANETS', 'SCORE_SYSTEMS', 'SCORE_SUBJECTS', 'SCORE_FEDERATION_MEMBERS'];

function archivosYml(carpeta) {
  const lista = [];
  for (const e of readdirSync(carpeta, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.isDirectory()) lista.push(...archivosYml(join(carpeta, e.name)));
    else if (e.name.endsWith('.yml')) lista.push(join(carpeta, e.name));
  }
  return lista;
}

// Lee del juego instalado (SOLO LECTURA) los nombres en español de las claves y los pesos de la puntuacion (common/defines). Las referencias $CLAVE$ se resuelven.
export function leerOficialesDelJuego(carpeta = CARPETA_JUEGO) {
  const loc = join(carpeta, 'localisation', 'spanish');
  if (!existsSync(loc)) throw new Error(`No encuentro la traducción oficial en ${loc}. Pasa --juego=CARPETA_DE_STELLARIS.`);
  const todo = new Map();
  for (const ruta of archivosYml(loc)) for (const [k, v] of parsearLocalizacion(readFileSync(ruta, 'utf8'))) todo.set(k, { texto: v, archivo: ruta.slice(loc.length + 1).replace(/\\/g, '/') });
  const resolver = (t, vistos = new Set()) => t.replace(/\$([\w.\-]+)\$/g, (x, k) => (todo.has(k) && !vistos.has(k) ? resolver(todo.get(k).texto, new Set([...vistos, k])) : x));
  const nombres = {};
  for (const k of clavesOficiales()) if (todo.has(k)) nombres[k] = { texto: resolver(todo.get(k).texto), archivo: todo.get(k).archivo };
  const defines = readFileSync(join(carpeta, 'common', 'defines', '00_defines.txt'), 'utf8');
  const puntuacion = {};
  for (const k of CLAVES_PUNTUACION) { const m = new RegExp(`^\\s*${k}\\s*=\\s*(-?[\\d.]+)`, 'm').exec(defines); if (m) puntuacion[k] = Number(m[1]); }
  let version = null;
  try { version = JSON.parse(readFileSync(join(carpeta, 'launcher-settings.json'), 'utf8')).rawVersion?.replace(/^v/, '') ?? null; } catch { /* sin version */ }
  return { juego: 'Stellaris', version, fuente: 'localisation/spanish y common/defines/00_defines.txt del juego instalado (solo lectura)', nombres, puntuacion };
}

// Es texto del juego: git no lo versiona (el repo es publico). Se genera en cada equipo desde la instalacion propia.
export function cargarOficiales(ruta = RUTA_OFICIALES) {
  if (!existsSync(ruta)) throw new Error(`Faltan los nombres oficiales del juego (${ruta}). No se versionan: genéralos con node herramientas/stellaris-tarjetas.mjs --actualizar-oficiales`);
  return JSON.parse(readFileSync(ruta, 'utf8'));
}
// Nombre oficial de una clave; si el juego no la traduce, se dice (nunca se inventa).
const oficial = (of, clave) => of.nombres?.[clave]?.texto ?? `(sin traducción: ${clave})`;

// ---------------------------------------------------------------- lectura de la partida

// Las lineas que no se pueden leer se saltan: una partida en curso puede tener la ultima a medio escribir.
export function leerEventos(ruta) {
  return readFileSync(ruta, 'utf8').split(/\r?\n/).flatMap((l) => { if (!l.trim()) return []; try { return [JSON.parse(l)]; } catch { return []; } });
}

export const fechaCanonica = (f) => {
  const m = /^(\d{4})\.(\d{1,2})\.(\d{1,2})$/.exec(String(f ?? ''));
  return m ? `${m[1]}.${m[2].padStart(2, '0')}.${m[3].padStart(2, '0')}` : null;
};

// Etiqueta del modelo: la de --modelos o la del eventos.jsonl («modelo:chat-a» -> «chat-a»; un id de web/paleta.js -> su nombre; «bot:x» -> «Bot x»).
export function etiquetaDeModelo(id) {
  const s = String(id ?? '').trim();
  const bot = /^bot:(.+)$/.exec(s);
  if (bot) return `Bot ${bot[1]}`;
  const limpio = s.replace(/^modelo:/, '');
  return PALETA[limpio]?.nombre ?? (limpio || '(sin modelo)');
}

const VENTANAS_TITULO = { V2: 'primeros decretos', V3: 'segundos decretos', V4: 'terceros decretos', V5: 'últimos decretos' };
const anioDe = (fecha) => Number(String(fecha).slice(0, 4));

function nombreDeDecreto(d, of) {
  const c = CATALOGO_DECRETOS;
  if (d.accion === 'postura') return c.postura[d.tipo] ? oficial(of, `personality_${c.postura[d.tipo].clave}`) : `(sin traducción: ${d.tipo})`;
  if (d.accion === 'politica') { const o = c.politica[d.grupo]?.opciones?.[d.opcion]; return o ? oficial(of, o.clave) : `(sin traducción: ${d.grupo}/${d.opcion})`; }
  if (d.accion === 'edicto') return c.edicto[d.clave] ? oficial(of, `edict_${c.edicto[d.clave].clave}`) : `(sin traducción: ${d.clave})`;
  if (d.accion === 'declarar_guerra') return oficial(of, 'ACTION_DECLARE_WAR_TITLE');
  if (d.accion === 'firmar_paz') return NOMBRE_FIRMAR_PAZ;
  return `(sin traducción: ${d.accion})`;
}
// «Firmar la paz» es un decreto PROPIO de la arena (sale de la guerra y deja tregua), no una accion del juego con nombre traducido: se nombra como en la guia de narracion (§8).
const NOMBRE_FIRMAR_PAZ = 'Firmar la paz';

const mismoDecreto = (d, orden) => orden?.accion === d.accion && ['tipo', 'clave', 'grupo', 'opcion', 'objetivo'].every((k) => d[k] === undefined || orden.parametros?.[k] === d[k]);
function estadoDe(resultado) {
  if (resultado?.resultado === 'aplicada' && resultado.confirmada !== false) return 'aplicada';
  if (resultado?.resultado === 'no_aplicada') return 'no_aplicada';
  return 'sin_confirmar';
}

// El MODELO de las tarjetas: todo lo que se dibuja, ya traducido y con las cifras de la partida. `modelos` = etiquetas por asiento (opcional).
export function modeloTarjetasStellaris({ eventos, modelos = null, oficiales = cargarOficiales(), escenario = crearEscenario(), apagados = ['Vasallos', 'federaciones'] } = {}) {
  if (!Array.isArray(eventos) || !eventos.length) throw new Error('El eventos.jsonl está vacío.');
  const inicio = eventos.find((e) => e.tipo === 'inicio');
  if (!inicio) throw new Error('El eventos.jsonl no tiene el evento «inicio».');
  if (modelos && modelos.length !== 3) throw new Error(`--modelos necesita 3 etiquetas (asientos 1, 2 y 3); llegaron ${modelos.length}.`);
  const of = oficiales, d = CATALOGO_DISENO, c = CATALOGO_DECRETOS;
  const disenos = {};
  for (const e of eventos) if (e.tipo === 'diseno' && e.diseno) disenos[e.asiento] = e;
  const volcados = eventos.filter((e) => e.tipo === 'volcado' && e.volcado?.filas);
  const eliminaciones = eventos.filter((e) => e.tipo === 'eliminacion');
  const fila = (v, asiento) => v?.volcado.filas.find((f) => f.asiento === asiento);

  const asientos = ASIENTOS.map((asiento) => {
    const p = inicio.participantes?.find((x) => x.asiento === asiento);
    const ev = disenos[asiento], x = ev?.diseno;
    const nombre = (lista, grupo) => (lista ?? []).map((k) => (d[grupo][k] ? oficial(of, d[grupo][k].clave) : `(sin traducción: ${k})`));
    const pal = STELLARIS_ASIENTOS[asiento];
    return {
      asiento, color: pal.color, texto: pal.texto, colorNombre: pal.nombre,
      modelo: modelos?.[asiento - 1]?.trim() || etiquetaDeModelo(p?.modelo),
      imperio: x ? {
        nombre: x.nombre, lema: x.lema ?? '', omision: ev.omision === true,
        eticas: nombre(x.etica, 'eticas'), autoridad: nombre([x.autoridad], 'autoridades')[0], civicos: nombre(x.civicos, 'civicos'),
        clase: nombre([x.especie?.clase], 'clases')[0], especie: x.especie?.nombre ?? null, rasgos: nombre(x.especie?.rasgos, 'rasgos'),
      } : { nombre: `Imperio ${asiento}`, lema: '', omision: false, eticas: [], autoridad: '—', civicos: [], clase: '—', especie: null, rasgos: [] },
    };
  });

  const ventanas = [];
  for (const cal of CALENDARIO.filter((x) => x.tipo === 'decretos')) {
    const decisiones = eventos.filter((e) => e.tipo === 'decision' && e.ventana === cal.ventana);
    if (!decisiones.length) continue;
    const primera = Math.min(...decisiones.map((e) => e.secuencia ?? Infinity));
    const antes = (e) => (e.secuencia ?? -Infinity) < primera;
    const foto = volcados.filter((v) => antes(v) && fechaCanonica(v.volcado.fecha) === cal.fecha).at(-1) ?? volcados.filter(antes).at(-1) ?? null;
    const lados = ASIENTOS.map((asiento) => {
      const dec = decisiones.find((e) => e.asiento === asiento);
      const elim = eliminaciones.find((e) => e.asiento === asiento && antes(e));
      if (!dec && elim) return { asiento, eliminado: true, fecha_eliminacion: fechaCanonica(elim.fecha) };
      const aplicadas = eventos.filter((e) => e.tipo === 'orden_aplicada' && e.ventana === cal.ventana && e.asiento === asiento);
      const usadas = new Set();
      const decretos = (dec?.aceptados ?? []).map((x) => {
        const i = aplicadas.findIndex((e, j) => !usadas.has(j) && mismoDecreto(x, e.orden));
        if (i >= 0) usadas.add(i);
        return { accion: x.accion, familia: ['declarar_guerra', 'firmar_paz'].includes(x.accion) ? 'diplomacia' : x.accion, nombre: nombreDeDecreto(x, of), objetivo: x.objetivo ?? null, estado: i >= 0 ? estadoDe(aplicadas[i].resultado) : 'sin_confirmar' };
      });
      const f = fila(foto, asiento);
      return {
        asiento, eliminado: false, decretos,
        errores: dec ? (dec.errores ?? []).map((e) => String(e?.error ?? e)) : ['Sin respuesta registrada'],
        discurso: typeof dec?.discurso === 'string' ? dec.discurso.trim() : '',
        marcador: f ? { colonias: f.planetas, flota: f.naval, energia: f.energia, guerra: f.guerra ?? [], tregua: f.tregua ?? [] } : null,
      };
    });
    ventanas.push({ id: cal.ventana, numero: Number(cal.ventana.slice(1)), fecha: cal.fecha, anio: anioDe(cal.fecha), titulo: `${anioDe(cal.fecha)}: ${VENTANAS_TITULO[cal.ventana] ?? 'decretos'}`, fechaFoto: foto ? fechaCanonica(foto.volcado.fecha) : null, lados });
  }

  const fin = anioDe(CALENDARIO.find((x) => x.tipo === 'puntuacion').fecha);
  const res = eventos.filter((e) => e.tipo === 'resultado').at(-1);
  const ultimo = volcados.at(-1);
  const resultado = res ? {
    fecha: fechaCanonica(res.fecha),
    filas: [...res.clasificacion].sort((a, b) => a.puesto - b.puesto).map((r) => ({
      asiento: r.asiento, puesto: r.puesto, modelo: asientos.find((a) => a.asiento === r.asiento)?.modelo ?? etiquetaDeModelo(r.modelo),
      nombre: asientos.find((a) => a.asiento === r.asiento)?.imperio.nombre ?? r.nombre, puntos: r.victory_score, militar: r.military_power, economico: r.economy_power,
      eliminado: r.eliminado === true, fecha_eliminacion: fechaCanonica(r.fecha_eliminacion), colonias: fila(ultimo, r.asiento)?.planetas ?? null,
    })),
  } : null;

  const p = of.puntuacion ?? {};
  const puntuacion = [
    ['SCORE_ECONOMIC_POWER', 'Poder económico', 'por cada punto'], ['SCORE_TECH_POWER', 'Poder tecnológico', 'por cada punto'],
    ['SCORE_MILITARY_POWER', 'Poder militar', 'la flota no suma por sí misma'], ['SCORE_POPS', 'Población', 'por cada unidad'],
    ['SCORE_PLANETS', 'Colonia', 'por cada una'], ['SCORE_SYSTEMS', 'Sistema controlado', 'por cada uno'],
  ].filter(([k]) => Number.isFinite(p[k])).map(([k, nombre, unidad]) => ({ clave: k, nombre, valor: p[k], unidad }));

  const verif = (o) => Object.entries(o).filter(([, v]) => v.verificada === true);
  const ventanaGuerra = anioDe(CALENDARIO.find((x) => x.ventana === 'V3').fecha);
  const familias = [
    { id: 'postura', titulo: 'Postura', nota: 'Cambia la personalidad de la IA que gobierna el imperio', opciones: verif(c.postura).map(([, v]) => oficial(of, `personality_${v.clave}`)) },
    { id: 'politica', titulo: oficial(of, 'POLICIES'), nota: Object.values(c.politica).map((g) => oficial(of, `policy_${g.clave}`)).join(' o '), opciones: Object.values(c.politica).flatMap((g) => verif(g.opciones).map(([, o]) => oficial(of, o.clave))) },
    { id: 'edicto', titulo: oficial(of, 'EDICTS'), nota: 'Impulsan un área; gastan unidad', opciones: verif(c.edicto).map(([, v]) => oficial(of, `edict_${v.clave}`)) },
    { id: 'diplomacia', titulo: 'Diplomacia', nota: `Guerra de ${oficial(of, 'war_goal_wg_conquest')}, desde ${ventanaGuerra}; la paz deja ${oficial(of, 'TRUCE').toLowerCase()}`, opciones: [oficial(of, 'ACTION_DECLARE_WAR_TITLE'), NOMBRE_FIRMAR_PAZ] },
  ];
  const calendario = CALENDARIO.map((x) => (x.tipo === 'diseno' ? { anio: Number(String(inicio?.fecha ?? '2200').slice(0, 4)) || 2200, titulo: 'Ventana 1 · diseño', corto: 'Diseño', clase: 'diseno' }
    : x.tipo === 'puntuacion' ? { anio: anioDe(x.fecha), titulo: 'Fin y puntos', corto: 'Fin', clase: 'fin' } : { anio: anioDe(x.fecha), titulo: `Ventana ${x.ventana.slice(1)}`, corto: x.ventana, clase: 'decretos' }));

  return {
    juego: { nombre: 'Stellaris', version: of.version ?? '4.6' },
    reglas: { rules_version: inicio.rules_version ?? RULES_VERSION, prompt_version: inicio.prompt_version ?? null, semilla: inicio.semilla ?? null },
    inicio: calendario[0].anio, fin, momentos: CALENDARIO.filter((x) => x.tipo === 'decretos').length,
    mapa: { sistemas: escenario.sistemas.map((s) => ({ x: s.x, y: s.y, natal: s.natal })), hiperlineas: escenario.hiperlaneas },
    asientos, puntuacion, desempate: ['más poder militar', 'más poder económico'], apagados,
    decretos: { maximo: 3, discurso: 200, familias, calendario },
    ventanas, resultado,
  };
}

// ---------------------------------------------------------------- captura

// ¿Esta abierto Stellaris? (el navegador sin cabeza compite por la GPU con el juego y puede no terminar de dibujar).
export function stellarisAbierto() {
  try {
    if (process.platform === 'win32') return /stellaris\.exe/i.test(spawnSync('tasklist', ['/FI', 'IMAGENAME eq stellaris.exe', '/NH'], { encoding: 'utf8', windowsHide: true }).stdout ?? '');
    return spawnSync('pgrep', ['-xi', 'stellaris'], { encoding: 'utf8' }).status === 0;
  } catch { return false; }
}

const COMO_ROOT = typeof process.getuid === 'function' && process.getuid() === 0;

// Captura una tarjeta. Lanza si no hay navegador, si la pagina no termino de dibujarse, si algo se sale de la zona segura o si el PNG no mide lo que el formato.
export async function renderizarTarjeta({ id, formato, destino, servidor, chrome = buscarChrome() }) {
  const m = medidasDeTarjeta(formato);
  if (!chrome) throw new Error('No encontré Chrome ni Edge. Pasa --chrome=RUTA o define CHROME_PATH.');
  const perfil = mkdtempSync(join(tmpdir(), 'tarjeta-stellaris-'));
  const base = ['--headless=new', `--user-data-dir=${perfil}`, ...(COMO_ROOT ? ['--no-sandbox'] : []), '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', `--window-size=${m.ancho},${m.alto}`, '--virtual-time-budget=8000'];
  const url = `http://127.0.0.1:${servidor.puerto}/${direccionDeTarjeta({ id, formato })}`;
  try {
    mkdirSync(dirname(resolve(destino)), { recursive: true });
    // La comprobacion del DOM y la captura van a la vez (cada una con su perfil): la mitad de tiempo. Si la comprobacion falla, la imagen se borra.
    const perfil2 = mkdtempSync(join(tmpdir(), 'tarjeta-stellaris-'));
    const conPerfil = (p) => base.map((x) => (x.startsWith('--user-data-dir=') ? `--user-data-dir=${p}` : x));
    const tmpPng = `${resolve(destino)}.tmp.png`;
    const [rdom, r] = await Promise.all([ejecutar(chrome, [...base, '--dump-dom', url], 120000, true), ejecutar(chrome, [...conPerfil(perfil2), `--screenshot=${tmpPng}`, url])]);
    rmSync(perfil2, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    const dom = rdom.stdout ?? '';
    const descartar = () => rmSync(tmpPng, { force: true });
    if (!/data-lista="1"/.test(dom)) descartar();
    if (!/data-lista="1"/.test(dom)) throw new Error(`${id} ${formato}: la página no terminó de dibujarse (${(dom.match(/<body[^>]*data-error="1"[^>]*>([^<]*)/) ?? [])[1] ?? `sin detalle; el navegador devolvió ${dom.length} caracteres`}).`);
    const fuera = Number((dom.match(/data-fuera="(\d+)"/) ?? [])[1]);
    if (fuera !== 0) { descartar(); throw new Error(`${id} ${formato}: ${Number.isNaN(fuera) ? 'no pude medir' : fuera} elemento(s) se salen de la zona segura o desbordan su caja (${(dom.match(/data-detalle="([^"]*)"/) ?? [])[1] ?? ''}).`); }
    if (!existsSync(tmpPng)) throw new Error(`El navegador no dejó la imagen (${String(r.stderr).trim().slice(-300) || `estado ${r.estado}`}).`);
    rmSync(resolve(destino), { force: true });
    renameSync(tmpPng, resolve(destino));
    const { ancho, alto } = medidasDePng(destino);
    if (ancho !== m.ancho || alto !== m.alto) throw new Error(`La imagen salió de ${ancho}x${alto} y el formato ${formato} es de ${m.ancho}x${m.alto}.`);
    return { id, formato, destino, ancho, alto };
  } finally {
    rmSync(perfil, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

// Sirve web/ + datos-tarjetas.json y captura las tarjetas pedidas. Devuelve { hechas, fallos }.
// `cuidarJuego`: antes de CADA captura se comprueba que Stellaris no se haya abierto (una bateria de pruebas lo relanza entre partidas); si aparece, se detiene.
// `paralelo`: cuantas tarjetas se capturan a la vez (cada una abre su navegador).
export async function generarTarjetas({ modelo, salida, formatos = FORMATOS_TARJETA, tarjetas = tarjetasDe(modelo), pares = null, chrome = buscarChrome(), alAvanzar = () => {}, cuidarJuego = false, paralelo = 3 }) {
  const orden = tarjetasDe(modelo);
  const desconocidas = tarjetas.filter((t) => !orden.includes(t));
  if (desconocidas.length) throw new Error(`Tarjeta(s) desconocida(s): ${desconocidas.join(', ')}. Las de esta partida son ${orden.join(', ')}.`);
  const servidor = await servirWeb(undefined, { '/datos-tarjetas.json': { tipo: 'application/json; charset=utf-8', contenido: JSON.stringify(modelo) } });
  const cola = pares ? [...pares] : tarjetas.flatMap((id) => formatos.map((formato) => ({ id, formato })));
  const hechas = [], fallos = [];
  let detenido = false;
  const trabajador = async () => {
    for (let t = cola.shift(); t && !detenido; t = cola.shift()) {
      if (cuidarJuego && stellarisAbierto()) { detenido = true; fallos.push(`${t.id} ${t.formato} y las que faltaban: Stellaris se abrió; detengo las capturas para no interferir.`); return; }
      try {
        const r = await renderizarTarjeta({ ...t, destino: join(salida, nombreDeTarjeta({ ...t, orden: orden.indexOf(t.id) + 1 })), servidor, chrome });
        hechas.push(r); alAvanzar(r);
      } catch (err) { fallos.push(err.message); }
    }
  };
  try { await Promise.all(Array.from({ length: Math.max(1, Math.min(paralelo, cola.length)) }, trabajador)); } finally { await servidor.cerrar(); }
  return { hechas, fallos };
}

// ---------------------------------------------------------------- linea de comandos

async function principal() {
  const a = Object.fromEntries(process.argv.slice(2).map((x) => { const [k, ...v] = x.replace(/^--/, '').split('='); return [k, v.length ? v.join('=') : 'true']; }));
  const salir = (msg) => { console.error(`\n  ${msg}\n`); process.exit(1); };
  if (a['actualizar-oficiales']) {
    const of = leerOficialesDelJuego(a.juego ?? CARPETA_JUEGO);
    const faltan = clavesOficiales().filter((k) => !of.nombres[k]);
    writeFileSync(RUTA_OFICIALES, `${JSON.stringify(of, null, 2)}\n`);
    console.log(`  ${Object.keys(of.nombres).length} nombres y ${Object.keys(of.puntuacion).length} pesos de puntuación de Stellaris ${of.version ?? '?'} en ${RUTA_OFICIALES}`);
    if (faltan.length) console.log(`  Sin traducción en el juego (se mostrarán como «(sin traducción: clave)»): ${faltan.join(', ')}`);
    return;
  }
  const fuente = a.eventos ?? a.datos;
  if (!fuente) salir('Falta --eventos=RUTA/eventos.jsonl (el registro de una partida de Stellaris).');
  if (!existsSync(fuente) || !statSync(fuente).isFile()) salir(`No existe el archivo ${fuente}.`);
  if (!a.salida) salir('Falta --salida=CARPETA (para una partida oficial: grabaciones/listos/stellaris/<fecha>_seed-<semilla>/tarjetas).');
  if (String(a.salida).split(/[\\/]/).includes('..')) salir('La salida no puede contener «..».');
  const formato = a.formato ?? 'ambos';
  const formatos = formato === 'ambos' ? FORMATOS_TARJETA : String(formato).split(',');
  for (const f of formatos) if (!FORMATOS_TARJETA.includes(f)) salir(`Formato desconocido: ${f}. Usa 16x9, 9x16 o ambos.`);
  const modelos = a.modelos ? String(a.modelos).split(',') : null;
  let modelo;
  try { modelo = a.eventos ? modeloTarjetasStellaris({ eventos: leerEventos(a.eventos), modelos }) : JSON.parse(readFileSync(a.datos, 'utf8')); } catch (err) { salir(err.message); }
  const salida = resolve(a.salida);
  mkdirSync(salida, { recursive: true });
  const rutaDatos = join(salida, 'datos-tarjetas.json'), textoDatos = `${JSON.stringify(modelo, null, 2)}\n`;
  if (!existsSync(rutaDatos) || readFileSync(rutaDatos, 'utf8') !== textoDatos) writeFileSync(rutaDatos, textoDatos); // sin cambios no se toca (--faltantes compara fechas)
  if (a['solo-datos']) { console.log(`  Datos de las tarjetas en ${rutaDatos} (sin capturas).`); return; }
  if (stellarisAbierto() && !a['aunque-stellaris']) salir('Stellaris está abierto: no capturo mientras corre (el navegador sin cabeza compite por la GPU y la partida se puede estar grabando). Ciérralo o pasa --aunque-stellaris.');
  let tarjetas = a.tarjeta ? String(a.tarjeta).split(',') : tarjetasDe(modelo);
  let pares = null;
  if (a.faltantes) { // solo las que no existen o son mas viejas que la pagina, su estilo, su modulo o los datos
    const base = Math.max(...['web/stellaris-tarjetas.html', 'web/stellaris-tarjetas.css', 'web/casino/stellaris-tarjetas.js'].map((p) => statSync(join(AQUI, '..', p)).mtimeMs), statSync(rutaDatos).mtimeMs);
    const orden = tarjetasDe(modelo);
    pares = tarjetas.flatMap((id) => formatos.map((formato) => ({ id, formato }))).filter((t) => { const p = join(salida, nombreDeTarjeta({ ...t, orden: orden.indexOf(t.id) + 1 })); return !existsSync(p) || statSync(p).mtimeMs < base; });
    if (!pares.length) { console.log('  Todas las tarjetas están al día.'); return; }
  }
  let r;
  try {
    r = await generarTarjetas({ modelo, salida, formatos, tarjetas, pares, paralelo: Number(a.paralelo ?? 3), chrome: a.chrome ?? buscarChrome(), cuidarJuego: !a['aunque-stellaris'], alAvanzar: (x) => console.log(`  ${x.id.padEnd(11)} ${x.formato.padEnd(5)} ${x.ancho}x${x.alto}  ${x.destino}`) });
  } catch (err) { salir(err.message); }
  if (r.fallos.length) salir(`${r.fallos.length} tarjeta(s) sin generar:\n  - ${r.fallos.join('\n  - ')}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) principal();
