import { writeFile, rename, readdir, stat, access } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crearLectorLog } from './lector-log.js';
import { leerSav as leerSavArchivo } from './lector-sav.js';
import { crearArchivoOrdenes } from './ordenes.js';

// Carpeta de usuario del juego (dentro de OneDrive en esta máquina: ver docs/stellaris.md).
export const documentosPorOmision = () => path.join(process.env.USERPROFILE ?? '', 'OneDrive', 'Documents', 'Paradox Interactive', 'Stellaris');

// El juego crea una carpeta de guardados NUEVA por partida (p. ej. `coronaestelar7_-1499212437`): el autoguardado final
// es el de la carpeta tocada más recientemente. Espera unos segundos a que el archivo aparezca.
export async function buscarSavFinal(documentos, { intentos = 30, ms = 1000 } = {}) {
  const raiz = path.join(documentos, 'save games');
  const carpetas = [];
  for (const d of await readdir(raiz, { withFileTypes: true })) {
    if (d.isDirectory()) carpetas.push({ nombre: d.name, mtime: (await stat(path.join(raiz, d.name))).mtimeMs });
  }
  if (!carpetas.length) throw new Error('No hay carpetas de guardados en ' + raiz);
  carpetas.sort((a, b) => b.mtime - a.mtime);
  const archivo = path.join(raiz, carpetas[0].nombre, 'autosave_2300.01.01.sav');
  for (let i = 0; i < intentos; i++) {
    try { await access(archivo); return archivo; } catch { await new Promise(r => setTimeout(r, ms)); }
  }
  throw new Error('No aparece autosave_2300.01.01.sav en la carpeta de guardados más reciente: ' + archivo);
}

export const METODOS = ['info', 'reiniciarEscenario', 'observar', 'ejecutar', 'avanzar', 'estadoTerminal', 'cerrar'];
const ejecutarArchivo = promisify(execFile);

// Las dependencias de E/S permiten probar el ciclo sin juego ni entrada simulada real.
export function crearAdaptadorStellaris(opciones = {}) {
  const documentos = opciones.documentos ?? documentosPorOmision();
  const archivoOrdenes = path.join(documentos, 'ia_ordenes.txt');
  const escribirOrdenes = opciones.escribirOrdenes ?? (async texto => {
    await writeFile(archivoOrdenes + '.tmp', texto, 'utf8');
    await rename(archivoOrdenes + '.tmp', archivoOrdenes);
  });
  const invocarInyector = opciones.invocarInyector ?? (async ({ accion, texto }) => {
    return ejecutarArchivo('powershell.exe', ['-NoProfile', '-NonInteractive', '-File',
      fileURLToPath(new URL('../../stellaris-puente/inyector.ps1', import.meta.url)), '-Accion', accion, '-Texto', texto],
    { windowsHide: true, timeout: accion === 'avanzar' ? Math.ceil(Number(texto) * 1000) + 15000 : 15000 });
  });
  const leerLog = opciones.leerLog ?? crearLectorLog(path.join(documentos, 'logs', 'game.log'));
  const leerSav = opciones.leerSav ?? (async () => {
    if (!opciones.archivoSav) throw new Error('Debe indicar archivoSav: el guardado final sigue siendo manual');
    return leerSavArchivo(opciones.archivoSav);
  });
  const reloj = opciones.reloj ?? { ahora: () => Date.now(), dormir: ms => new Promise(r => setTimeout(r, ms)) };
  const esperaMs = opciones.esperaMs ?? 5000;
  if (!Number.isFinite(esperaMs) || esperaMs <= 0 || esperaMs > 60000) throw new Error('esperaMs inválido');
  let cerrado = false, cola = Promise.resolve(), ultimo = null;
  let volcadosPendientes = [];
  let sesionObservada = false;
  const exclusivo = trabajo => {
    const siguiente = cola.then(() => {
      if (cerrado) throw new Error('Adaptador cerrado');
      return trabajo();
    });
    cola = siguiente.catch(() => {});
    return siguiente;
  };
  async function enviar(ordenes) {
    const texto = crearArchivoOrdenes(ordenes);
    await escribirOrdenes(texto);
    await invocarInyector({ accion: 'consola', texto: 'run ia_ordenes.txt' });
    return { resultado: 'enviada', confirmada: false };
  }
  async function drenar() {
    // El lector entrega hasta 4 MiB por llamada. Vaciar el archivo antes del pedido
    // impide confundir un volcado anterior con la respuesta al nuevo.
    let r;
    do {
      r = await leerLog();
      if (sesionObservada) volcadosPendientes.push(...(r.volcados ?? []));
      if (r.volcados?.length) ultimo = r.volcados.at(-1);
    } while (r.hayMas);
  }
  async function observarInterno() {
    await drenar();
    await enviar([{ accion: 'pausar' }, { accion: 'volcar' }]);
    const limite = reloj.ahora() + esperaMs;
    do {
      const r = await leerLog();
      volcadosPendientes.push(...(r.volcados ?? []));
      if (r.volcados?.length) { sesionObservada = true; ultimo = r.volcados.at(-1); return structuredClone(ultimo); }
      await reloj.dormir(50);
    } while (reloj.ahora() < limite);
    throw new Error('Sin volcado nuevo completo: revisar mod, consola y log; la pausa no está confirmada');
  }
  return {
    // S2b conserva también los volcados anuales drenados antes del pedido manual.
    consumirVolcados() { const r = volcadosPendientes; volcadosPendientes = []; return r; },
    async info() {
      return { protocolo: 'stellaris-1', origen: 'puente', determinista: false,
        puente: { nombre: 'iapuente', version: '0.1.0' }, juego: { nombre: 'Stellaris', version: '4.6.*' },
        estado: cerrado ? 'cerrado' : 'listo',
        capacidades: { reiniciar: false, semilla: false, avanzar: true, terminal: false, multi_faccion: true },
        acciones: [{ nombre: 'declarar_guerra', verificada: true,
          descripcion: 'Declarar guerra de conquista; forma probada dos veces en F0.',
          parametros: { atacante: { tipo: 'entero', minimo: 1, maximo: 3 }, objetivo: { tipo: 'entero', minimo: 1, maximo: 3 } } }],
        limites: { asientos: 3, max_segundos_avance: 60 }, ultimo: ultimo ? structuredClone(ultimo) : null };
    },
    async reiniciarEscenario() { throw new Error('Reinicio manual: crear la partida y entrar en modo observador antes de usar el puente'); },
    observar() { return exclusivo(observarInterno); },
    ejecutar(orden) {
      return exclusivo(async () => {
        const ordenes = Array.isArray(orden) ? orden : [orden];
        const esperadas = ordenes.filter(o => !['pausar', 'reanudar', 'velocidad', 'volcar'].includes(o?.accion)).length;
        await drenar();
        const envio = await enviar(ordenes);
        if (!esperadas) return envio;
        // Cada decreto escribe IA_DEC … estado=aplicada|no_aplicada en la misma línea effect (confirmación del juego).
        const decisiones = [], limite = reloj.ahora() + esperaMs;
        do {
          const r = await leerLog();
          volcadosPendientes.push(...(r.volcados ?? []));
          decisiones.push(...(r.decisiones ?? []).filter(d => ['aplicada', 'no_aplicada'].includes(d.campos?.estado)));
          if (decisiones.length >= esperadas) {
            const resultado = decisiones.every(d => d.campos.estado === 'aplicada') ? 'aplicada' : 'no_aplicada';
            return { resultado, confirmada: true, decisiones: structuredClone(decisiones) };
          }
          await reloj.dormir(50);
        } while (reloj.ahora() < limite);
        return { ...envio, decisiones: structuredClone(decisiones) };
      });
    },
    avanzar({ segundos_reales, velocidad = 5 } = {}) {
      return exclusivo(async () => {
        if (!Number.isFinite(segundos_reales) || segundos_reales <= 0 || segundos_reales > 60) throw new Error('Avance inválido: segundos_reales en (0, 60]');
        try {
          // Velocidad con el juego en pausa; luego avance cronometrado en un solo proceso del inyector (ESPACIO, espera
          // exacta, ESPACIO). Probado en vivo 24-11: 1 s pedido = 1,05 s real; la consola añadía 1-2 s de latencia.
          await enviar([{ accion: 'pausar' }, { accion: 'velocidad', parametros: { n: velocidad } }]);
          await invocarInyector({ accion: 'avanzar', texto: String(segundos_reales) });
        } finally {
          // Incluso un fallo intenta dejar el juego en pausa (game_paused true es idempotente).
          await enviar([{ accion: 'pausar' }]);
        }
        return { segundos_reales, observacion: await observarInterno() };
      });
    },
    estadoTerminal() {
      return exclusivo(async () => ({
        terminal: null, razon: 'manual', soportado: false,
        // Las cifras se extraen; F1 no inventa una regla de victoria ni de eliminación.
        arbitro: await leerSav(),
      }));
    },
    cerrar() { return exclusivo(async () => { await enviar([{ accion: 'pausar' }]); cerrado = true; return { cerrado: true }; }); },
  };
}
