import { readFile } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';

const MAX_TEXTO = 128 * 1024 * 1024;
const CIFRAS = ['victory_score', 'victory_rank', 'military_power', 'economy_power', 'tech_power', 'fleet_size', 'empire_size'];

// Directorio central, como F0. Solo se descomprime gamestate; no se extraen rutas.
export function extraerGamestate(zip) {
  const exigir = (ok, mensaje) => { if (!ok) throw new Error('SAV inválido: ' + mensaje); };
  exigir(Buffer.isBuffer(zip) && zip.length >= 22, 'no es ZIP');
  let fin = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50 && i + 22 + zip.readUInt16LE(i + 20) === zip.length) { fin = i; break; }
  }
  exigir(fin >= 0, 'sin directorio ZIP');
  exigir(zip.readUInt16LE(fin + 4) === 0 && zip.readUInt16LE(fin + 6) === 0 &&
    zip.readUInt16LE(fin + 8) === zip.readUInt16LE(fin + 10), 'ZIP multidisco no admitido');
  const n = zip.readUInt16LE(fin + 10), longitud = zip.readUInt32LE(fin + 12);
  let p = zip.readUInt32LE(fin + 16);
  exigir(n !== 65535 && p !== 0xffffffff && p + longitud === fin, 'directorio fuera de rango o ZIP64');
  let salida;
  for (let k = 0; k < n; k++) {
    exigir(p + 46 <= fin && zip.readUInt32LE(p) === 0x02014b50, 'entrada central truncada');
    const metodo = zip.readUInt16LE(p + 10), banderas = zip.readUInt16LE(p + 8);
    const comprimido = zip.readUInt32LE(p + 20), tamano = zip.readUInt32LE(p + 24);
    const ln = zip.readUInt16LE(p + 28), le = zip.readUInt16LE(p + 30), lc = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    exigir(p + 46 + ln + le + lc <= fin, 'nombre truncado');
    const nombre = zip.toString('utf8', p + 46, p + 46 + ln);
    if (nombre === 'gamestate') {
      exigir(!salida, 'gamestate duplicado');
      exigir(!(banderas & 1) && [0, 8].includes(metodo), 'cifrado o compresión no admitida');
      exigir(tamano <= MAX_TEXTO && comprimido <= zip.length, 'gamestate demasiado grande');
      exigir(local + 30 <= p && zip.readUInt32LE(local) === 0x04034b50, 'cabecera local inválida');
      const inicio = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      exigir(inicio + comprimido <= p, 'datos truncados');
      const datos = zip.subarray(inicio, inicio + comprimido);
      const descomprimido = metodo === 8 ? inflateRawSync(datos, { maxOutputLength: MAX_TEXTO }) : datos;
      exigir(descomprimido.length === tamano, 'tamaño descomprimido incorrecto');
      exigir(crc32(descomprimido) === zip.readUInt32LE(p + 16), 'CRC incorrecto');
      salida = descomprimido.toString('utf8');
    }
    p += 46 + ln + le + lc;
  }
  exigir(p === fin && salida !== undefined, 'falta gamestate o directorio inválido');
  return salida;
}

const TABLA_CRC = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLA_CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Tokenizador por demanda: no construye millones de tokens ni el árbol de las naves.
function lector(texto) {
  let i = 0, actual;
  function siguiente() {
    while (i < texto.length) {
      if (/\s/.test(texto[i]) || texto[i] === '\uFEFF') { i++; continue; }
      if (texto[i] === '#') { while (i < texto.length && texto[i] !== '\n') i++; continue; }
      break;
    }
    if (i === texto.length) return null;
    const c = texto[i++];
    if ('{}='.includes(c)) return { tipo: c, valor: c };
    if (c === '"') {
      let valor = '', cerrado = false;
      while (i < texto.length) {
        const ch = texto[i++];
        if (ch === '"') { cerrado = true; break; }
        if (ch === '\\' && i < texto.length) {
          const e = texto[i++];
          valor += e === 'n' ? '\n' : e === 't' ? '\t' : e;
        } else valor += ch;
      }
      if (!cerrado) throw new Error('Clausewitz: comillas sin cerrar');
      return { tipo: 'texto', valor };
    }
    const inicio = i - 1;
    while (i < texto.length && !/[\s{}=#"]/.test(texto[i])) i++;
    return { tipo: 'atomo', valor: texto.slice(inicio, i) };
  }
  const ver = () => actual === undefined ? (actual = siguiente()) : actual;
  const tomar = () => { const t = ver(); actual = undefined; return t; };
  const esperar = tipo => { if (tomar()?.tipo !== tipo) throw new Error('Clausewitz: se esperaba ' + tipo); };
  function escalar(t) {
    if (!t || !['texto', 'atomo'].includes(t.tipo)) throw new Error('Clausewitz: valor inválido');
    return t.tipo === 'atomo' && /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(t.valor) ? Number(t.valor) : t.valor;
  }
  function agregar(obj, k, v) {
    if (!Object.hasOwn(obj, k)) obj[k] = v;
    else obj[k] = Array.isArray(obj[k]) ? [...obj[k], v] : [obj[k], v];
  }
  function bloque(cierre, seleccion, profundidad = 0) {
    if (profundidad > 128) throw new Error('Clausewitz: anidación excesiva');
    const obj = Object.create(null), lista = [];
    let claves = 0;
    while (ver() && ver().tipo !== '}') {
      if (ver().tipo === '{') { lista.push(valor(profundidad + 1)); continue; }
      const t = tomar();
      if (ver()?.tipo === '=') {
        tomar(); claves++;
        if (!seleccion || seleccion.has(t.valor)) agregar(obj, t.valor, valor(profundidad + 1));
        else saltar();
      } else lista.push(escalar(t));
    }
    if (cierre) esperar('}');
    else if (ver()) throw new Error('Clausewitz: cierre inesperado');
    if (!claves) return lista;
    if (lista.length) obj.$lista = lista;
    return obj;
  }
  function valor(profundidad = 0) {
    if (ver()?.tipo === '{') { tomar(); return bloque(true, null, profundidad); }
    return escalar(tomar());
  }
  function saltar() {
    if (ver()?.tipo !== '{') { escalar(tomar()); return; }
    tomar();
    let profundidad = 1;
    while (profundidad) {
      const t = tomar();
      if (!t) throw new Error('Clausewitz: bloque sin cerrar');
      if (t.tipo === '{') profundidad++;
      if (t.tipo === '}') profundidad--;
      if (profundidad > 128) throw new Error('Clausewitz: anidación excesiva');
    }
  }
  return { ver, tomar, esperar, escalar, bloque, valor, saltar };
}

export function parsearClausewitz(texto) { return lector(texto).bloque(false); }

function asientoVariable(variables) {
  if (!variables || typeof variables !== 'object') return null;
  if (Number.isSafeInteger(variables.ia_asiento) && variables.ia_asiento >= 1) return variables.ia_asiento;
  if (['ia_asiento'].includes(variables.key ?? variables.name ?? variables.flag) &&
      Number.isSafeInteger(variables.value) && variables.value >= 1) return variables.value;
  for (const v of Object.values(variables)) {
    const n = asientoVariable(v);
    if (n !== null) return n;
  }
  return null;
}

// Solo conserva fecha, galaxy y cifras/variables de cada país; el resto se salta.
export function extraerEstado(texto) {
  const l = lector(texto), imperios = [];
  let fecha = null, galaxy = null;
  while (l.ver()) {
    const clave = l.tomar();
    if (!['texto', 'atomo'].includes(clave.tipo)) throw new Error('Clausewitz: clave inválida');
    l.esperar('=');
    if (clave.valor === 'date') fecha = l.escalar(l.tomar());
    else if (clave.valor === 'galaxy') galaxy = l.valor();
    else if (clave.valor === 'country') {
      l.esperar('{');
      while (l.ver() && l.ver().tipo !== '}') {
        const id = l.tomar().valor;
        l.esperar('=');
        if (l.ver()?.tipo !== '{') { l.saltar(); continue; }
        l.tomar();
        const datos = l.bloque(true, new Set([...CIFRAS, 'variables']));
        const cifras = Object.fromEntries(CIFRAS.map(k => [k, typeof datos[k] === 'number' && Number.isFinite(datos[k]) ? datos[k] : null]));
        imperios.push({ id, ...cifras, ia_asiento: asientoVariable(datos.variables) });
      }
      l.esperar('}');
    } else l.saltar();
  }
  return { fecha, galaxy, imperios };
}

export async function leerSav(archivo) {
  return extraerEstado(extraerGamestate(Buffer.isBuffer(archivo) ? archivo : await readFile(archivo)));
}
