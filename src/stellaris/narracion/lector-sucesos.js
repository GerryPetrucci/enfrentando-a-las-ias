import { readFile } from 'node:fs/promises';

export function segundosReloj(hora) {
  if (!/^\d{2}:\d{2}:\d{2}$/.test(hora ?? '')) throw new Error('Hora inválida: ' + hora);
  const [h,m,s] = hora.split(':').map(Number);
  if (h > 23 || m > 59 || s > 59) throw new Error('Hora inválida: ' + hora);
  return h * 3600 + m * 60 + s;
}

// Los nombres del juego contienen espacios, apóstrofos y signos: separa por claves,
// no por espacios. Acepta campos sin comillas de los logs anteriores.
export function leerCampos(texto) {
  const marcas = [...texto.matchAll(/(?:^|\s)([a-zA-Z_]\w*)=/g)];
  const campos = {};
  marcas.forEach((m,i) => {
    let v = texto.slice(m.index + m[0].length, marcas[i+1]?.index ?? texto.length).trim();
    if ((v.startsWith("'") && v.endsWith("'")) || (v.startsWith('"') && v.endsWith('"'))) v = v.slice(1,-1);
    campos[m[1]] = v;
  });
  return campos;
}

export function parsearSucesos(texto) {
  const sucesos = [];
  let dia = 0, anterior = null, pendiente = null;
  const cerrar = () => {
    if (!pendiente) return;
    const marca = /\b(IA_[A-Z_]+)\b/.exec(pendiente.texto);
    if (!marca) return;
    const campos = leerCampos(pendiente.texto.slice(marca.index + marca[0].length));
    const fecha = campos.fecha ?? /\[(\d{4}\.\d{1,2}\.\d{1,2})\]/.exec(pendiente.texto)?.[1] ?? null;
    sucesos.push({ hora: pendiente.hora, dia: pendiente.dia, segundo_real: pendiente.segundo,
      fecha, registro: marca[1], tipo: campos.tipo ?? marca[1].slice(3).toLowerCase(), campos });
  };
  for (const linea of texto.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const reloj = /^\[(\d{2}:\d{2}:\d{2})\]/.exec(linea);
    if (reloj) {
      cerrar();
      const s = segundosReloj(reloj[1]);
      // También las líneas ajenas a IA_* participan en el cruce de medianoche.
      if (anterior !== null && anterior - s > 43200) dia++;
      anterior = s;
      pendiente = { texto: linea, hora: reloj[1], dia, segundo: dia * 86400 + s };
    } else if (pendiente && linea.trim()) pendiente.texto += ' ' + linea.trim();
  }
  cerrar();
  return sucesos;
}
export async function leerSucesos(archivo) { return parsearSucesos(await readFile(archivo, 'utf8')); }

export function parsearEventos(texto) {
  return texto.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim()).map((l,i) => {
    try { return JSON.parse(l); } catch { throw new Error(`JSONL inválido en línea ${i+1}`); }
  });
}
