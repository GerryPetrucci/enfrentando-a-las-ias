import { mkdir, open, readFile, copyFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { crearAdaptadorSimulado } from './adaptador-simulado.js';
import { execFile } from 'node:child_process';
import { crearAdaptadorStellaris, documentosPorOmision, buscarSavFinal } from './adaptador-stellaris.js';
import { leerSav } from './lector-sav.js';
import { correrDecretos, exigirPago, asignarAsientos } from './orquestador-decretos.js';

export function leerArgumentos(args) {
  const permitidos = ['adaptador','participantes','respuestas','semilla','partidas','modo','tope-usd','tarifas','salida','documentos','sav-final','sin-espera','operador','esperar'];
  const o = {};
  for (const arg of args) {
    const r = /^--([a-z-]+)=(.+)$/.exec(arg);
    if (!r || !permitidos.includes(r[1]) || Object.hasOwn(o,r[1])) throw new Error('Argumento inválido o repetido: ' + arg);
    o[r[1]] = r[2];
  }
  if (!['simulado','real'].includes(o.adaptador)) throw new Error('Se exige --adaptador=simulado|real');
  if (o.partidas !== '1') throw new Error('Se exige --partidas=1 explícito; solo una partida');
  if (o.modo && o.modo !== 'pago') throw new Error('Solo se admite --modo=pago');
  if (o['sin-espera'] && o['sin-espera'] !== 'true') throw new Error('--sin-espera=true');
  const semilla = Number(o.semilla ?? 1);
  if (!Number.isSafeInteger(semilla) || semilla < 0 || semilla > 0xffffffff) throw new Error('Semilla inválida: entero uint32');
  const participantes = (o.participantes ?? 'bot:cientifico,bot:conquistador,bot:pacifista').split(',');
  const topeUsd = o['tope-usd'] === undefined ? undefined : Number(o['tope-usd']);
  if (o['tope-usd'] !== undefined && (!Number.isFinite(topeUsd) || topeUsd <= 0)) throw new Error('Tope USD inválido');
  exigirPago({ participantes, respuestas: o.respuestas, modo: o.modo, topeUsd });
  if (!o.respuestas && participantes.some(p => p.startsWith('modelo:')) && !o.tarifas) throw new Error('Se exige --tarifas=archivo.json para reservar gasto');
  // --sav-final se detecta solo (carpeta de guardados más reciente): el juego crea una carpeta nueva por partida.
  if (o['sav-final'] && path.basename(o['sav-final']) !== 'autosave_2300.01.01.sav') throw new Error('--sav-final debe terminar en autosave_2300.01.01.sav (o se omite para detectarlo solo)');
  if (o.operador && (o.operador !== 'auto' || o.adaptador !== 'real')) throw new Error('--operador=auto solo con --adaptador=real');
  if (o.esperar && (o.esperar !== 'archivos' || !o.respuestas || o['sin-espera'])) throw new Error('--esperar=archivos requiere --respuestas y no se combina con --sin-espera');
  return { ...o, semilla, participantes, topeUsd, partidas: 1 };
}

export async function principal(args) {
  // Todos los seguros se evalúan antes de crear adaptador, directorios o proveedor.
  const o = leerArgumentos(args);
  if (o.respuestas) {
    // S4-I9: qué chat va con qué asiento y reglas de equidad del procedimiento, siempre a la vista.
    process.stdout.write('Asientos (cada asiento es SIEMPRE el mismo chat): ' + asignarAsientos(o.participantes, o.semilla).map(p => `asiento ${p.asiento} = ${p.modelo}`).join('; ') + '\n');
    process.stdout.write('Procedimiento: un chat NUEVO por cada mensaje (sin memoria), sin busqueda web ni herramientas, mismo modo de razonamiento en todos los modelos, y guarda la respuesta tal cual.\n');
  }
  const salida = path.resolve(o.salida ?? `privado/stellaris-spike/corrida-${Date.now()}`);
  await mkdir(salida, { recursive: true });
  const log = await open(path.join(salida,'eventos.jsonl'), 'wx');
  let colaLog = Promise.resolve(), colaPreguntas = Promise.resolve(), interfaz;
  const registrar = evento => {
    colaLog = colaLog.then(() => log.write(JSON.stringify(evento)+'\n')).then(() => log.sync());
    return colaLog;
  };
  // Operador automático: reinicia el juego con el mod generado y prepara la arena (stellaris-puente/preparar-arena.ps1).
  const prepararArena = () => new Promise((ok, mal) => execFile('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-File', fileURLToPath(new URL('../../stellaris-puente/preparar-arena.ps1', import.meta.url))],
    { timeout: 300000, windowsHide: true }, (e, salidaPs, errPs) => e ? mal(new Error(errPs || e.message)) : ok(salidaPs)));
  // --esperar=archivos: no hace falta volver a la terminal. Basta guardar la respuesta; se lee cuando el archivo existe,
  // no está vacío y lleva 3 s sin cambiar (por si el editor aún está escribiendo).
  const esperarArchivo = async ruta => {
    process.stdout.write(`Esperando la respuesta: guárdala tal cual en ${ruta}\n`);
    for (;;) {
      try {
        const s = await stat(ruta);
        if (s.size > 0 && Date.now() - s.mtimeMs > 3000) return;
      } catch (e) { if (e.code !== 'ENOENT') throw e; }
      await new Promise(r => setTimeout(r, 1000));
    }
  };
  const esperarOperador = o['sin-espera'] ? undefined : texto => {
    const siguiente = colaPreguntas.then(async () => {
      const guardar = /^Guardar respuesta literal en (.+\.txt) y pulsar Enter/.exec(texto);
      if (o.esperar === 'archivos' && guardar) { await esperarArchivo(guardar[1]); return; }
      if (o.operador === 'auto' && texto.startsWith('Mod generado')) {
        process.stdout.write('Preparando la arena (reinicia Stellaris; no uses el teclado ni el ratón hasta que termine)...\n');
        process.stdout.write((await prepararArena()).trim() + '\n');
        return;
      }
      if (!process.stdin.isTTY) throw new Error('Se requiere una terminal interactiva o --sin-espera=true');
      interfaz ??= createInterface({ input: process.stdin, output: process.stdout });
      await interfaz.question(texto + '\n');
    });
    colaPreguntas = siguiente.catch(() => {}); return siguiente;
  };
  try {
    const tarifas = o.tarifas ? JSON.parse(await readFile(o.tarifas,'utf8')) : undefined;
    const documentos = o.documentos ?? documentosPorOmision();
    let savHallado = o['sav-final'];
    const leerSavFinal = async () => { savHallado ??= await buscarSavFinal(documentos); return leerSav(savHallado); };
    const adaptador = o.adaptador === 'simulado' ? crearAdaptadorSimulado({ semilla: o.semilla }) : crearAdaptadorStellaris({ documentos, leerSav: leerSavFinal });
    const r = await correrDecretos({ adaptador, participantes: o.participantes, semilla: o.semilla, partidas: 1,
      modo: o.modo, topeUsd: o.topeUsd, tarifas, respuestas: o.respuestas ? path.resolve(o.respuestas) : undefined,
      registrar, esperarOperador, archivoSav: o['sav-final'] });
    if (o.adaptador === 'real') {
      // Conservar el guardado original: no se edita ni se publica.
      await copyFile(savHallado, path.join(salida, 'autosave_2300.01.01.sav'));
    }
    process.stdout.write(JSON.stringify({ origen: r.origen, clasificacion: r.clasificacion, salida },null,2)+'\n');
    return r;
  } finally { interfaz?.close(); await colaLog; await log.close(); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) principal(process.argv.slice(2)).catch(e => { process.stderr.write(e.message+'\n'); process.exitCode=1; });
