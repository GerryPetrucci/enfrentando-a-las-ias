import { open } from 'node:fs/promises';

const CAMPOS = ['planetas', 'tamano', 'naval', 'energia', 'minerales', 'aleaciones', 'energia_mes'];
const campos = texto => Object.fromEntries([...texto.matchAll(/([A-Za-z_]+)=([^\s]+)/g)].map(m => [m[1], m[2]]));
const numero = x => typeof x === 'string' && /^-?\d+(?:\.\d+)?$/.test(x) ? Number(x) : NaN;
const asiento = x => Number.isSafeInteger(x) && x >= 1;

// Ausencia = volcado S1, desconocido; guion = lista vacía confirmada.
function relacion(texto, propio) {
  if (texto === undefined) return null;
  if (texto === '-') return [];
  // Máscara del mod: «m5» = asientos 1 y 3 (bits 1, 2, 4). Sustituye a 64 casos de texto que rebasaban
  // el límite de longitud de un comando de consola (probado en vivo 23-11-2026).
  const m = /^m([0-7])(?:\.0+)?$/.exec(texto);
  if (m) {
    const lista = [1, 2, 3].filter(a => Number(m[1]) & (1 << (a - 1)));
    return lista.includes(propio) ? undefined : lista;
  }
  if (!/^[1-3](?:,[1-3])*$/.test(texto)) return undefined;
  const lista = texto.split(',').map(Number);
  if (new Set(lista).size !== lista.length || lista.includes(propio)) return undefined;
  return lista;
}

// El cursor guarda bytes pendientes: también tolera un carácter UTF-8 partido.
export async function leerLog(archivo, cursor = {}) {
  if (typeof cursor === 'number') cursor = { desplazamiento: cursor };
  const desplazamiento = cursor.desplazamiento ?? 0;
  if (!Number.isSafeInteger(desplazamiento) || desplazamiento < 0) throw new Error('Desplazamiento inválido');
  const fichero = await open(archivo, 'r');
  try {
    const stat = await fichero.stat();
    const identidad = stat.dev + ':' + stat.ino;
    const reiniciado = stat.size < desplazamiento || (cursor.identidad !== undefined && cursor.identidad !== identidad);
    const inicio = reiniciado ? 0 : desplazamiento;
    const bytes = Buffer.alloc(Math.min(stat.size - inicio, 4 * 1024 * 1024));
    const { bytesRead } = await fichero.read(bytes, 0, bytes.length, inicio);
    const previo = reiniciado ? Buffer.alloc(0) : (cursor.pendiente ?? Buffer.alloc(0));
    const datos = Buffer.concat([previo, bytes.subarray(0, bytesRead)]);
    const corte = datos.lastIndexOf(10);
    const pendiente = datos.subarray(corte + 1);
    if (pendiente.length > 1024 * 1024) throw new Error('Línea de log demasiado larga');
    const lineas = corte < 0 ? [] : datos.subarray(0, corte).toString('utf8').split('\n');
    let enCurso = reiniciado || !cursor.enCurso ? null : structuredClone(cursor.enCurso);
    const volcados = [], asientos = [], decisiones = [];
    for (const cruda of lineas) {
      const linea = cruda.replace(/\r$/, '');
      const fecha = linea.match(/\[(\d{4}\.\d{1,2}\.\d{1,2})\]/)?.[1] ?? null;
      // Solo mensajes del efecto log; no ecos de consola con IA_* en el comando.
      const mensaje = linea.match(/(?:^|\. )(IA_(?:VOLCADO_INICIO|VOLCADO_FIN|ESTADO|ASIENTO|DEC)\b.*)$/)?.[1];
      if (!mensaje) continue;
      const c = campos(mensaje);
      if (mensaje.startsWith('IA_VOLCADO_INICIO')) {
        enCurso = { fecha: fecha ?? (/^\d{4}\.\d{1,2}\.\d{1,2}$/.test(c.fecha ?? '') ? c.fecha : null), filas: [], invalido: false };
      } else if (mensaje.startsWith('IA_VOLCADO_FIN')) {
        if (enCurso && !enCurso.invalido && enCurso.fecha && enCurso.filas.length) {
          volcados.push({ fecha: enCurso.fecha, filas: enCurso.filas });
        }
        enCurso = null;
      } else if (mensaje.startsWith('IA_ESTADO') && enCurso) {
        const fila = { asiento: numero(c.asiento), ...Object.fromEntries(CAMPOS.map(k => [k, numero(c[k])])) };
        if (c.guerra !== undefined || c.tregua !== undefined) {
          fila.guerra = relacion(c.guerra, fila.asiento);
          fila.tregua = relacion(c.tregua, fila.asiento);
          if (!Array.isArray(fila.guerra) || !Array.isArray(fila.tregua)) enCurso.invalido = true;
        }
        if (!asiento(fila.asiento) || !CAMPOS.every(k => Number.isFinite(fila[k])) ||
            enCurso.filas.some(f => f.asiento === fila.asiento) || (fecha && fecha !== enCurso.fecha)) enCurso.invalido = true;
        else enCurso.filas.push(fila);
      } else if (mensaje.startsWith('IA_ASIENTO')) {
        const n = numero(c.n), pais = mensaje.match(/\bpais=(.*)$/)?.[1];
        if (asiento(n) && pais !== undefined) asientos.push({ asiento: n, pais, fecha });
      } else if (mensaje.startsWith('IA_DEC')) decisiones.push({ fecha, campos: c, linea: mensaje });
    }
    return { desplazamiento: inicio + bytesRead, hayMas: inicio + bytesRead < stat.size, identidad, pendiente: Buffer.from(pendiente), enCurso, reiniciado, volcados, asientos, decisiones };
  } finally { await fichero.close(); }
}

export function crearLectorLog(archivo) {
  let cursor = {};
  return async () => { cursor = await leerLog(archivo, cursor); return cursor; };
}
