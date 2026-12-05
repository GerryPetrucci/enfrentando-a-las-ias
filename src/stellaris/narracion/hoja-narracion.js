import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { segundosReloj } from './lector-sucesos.js';

export const COLORES = { 1: 'rojo', 2: 'azul', 3: 'verde' };
const rango = { alta: 0, media: 1, baja: 2 };
// Tres alternativas por tipo. Las frases cortas no dependen del largo de los nombres propios.
export const PLANTILLAS = {
  colonia_fundada: ['Funda una nueva colonia', 'Nueva colonia en marcha', 'Crece su red de colonias'],
  colonia_destruida: ['Pierde una colonia', 'Una colonia queda destruida', 'Desaparece una de sus colonias'],
  sistema_ganado: ['Suma un sistema', 'Su territorio crece', 'Incorpora otro sistema'],
  sistema_perdido: ['Pierde un sistema', 'Su territorio se reduce', 'Cede uno de sus sistemas'],
  reclamacion: ['Presenta reclamaciones', 'Reclama territorio rival', 'Exige sistemas del rival'],
  primer_contacto: ['Termina el primer contacto', 'Ya conoce a su vecino', 'Se completa el contacto diplomático'],
  guerra_iniciada: ['Entra en guerra', 'Comienza la guerra', 'Su imperio está en guerra'],
  guerra_terminada: ['Termina la guerra', 'La guerra llega a su fin', 'Se cierra este conflicto'],
  guerra_ganada: ['Gana la guerra', 'Victoria en la guerra', 'Se impone en el conflicto'],
  guerra_perdida: ['Pierde la guerra', 'Derrota en la guerra', 'Cae derrotado en el conflicto'],
  batalla_espacial: ['Gana una batalla espacial', 'Victoria entre las estrellas', 'Se impone en combate espacial'],
  planeta_ocupado: ['Ocupa un planeta', 'Sus tropas ocupan una colonia', 'Consigue una ocupación planetaria'],
  colonia_conquistada: ['Conquista una colonia', 'La colonia cambia de dueño', 'Incorpora una colonia conquistada'],
  estacion_destruida: ['Pierde una estación estelar', 'Destruyen su estación estelar', 'Una estación estelar queda destruida'],
  estacion_ocupada: ['Ocupa una estación estelar', 'Controla una estación rival', 'La estación queda bajo ocupación'],
  tecnologia: ['Completa una investigación', 'Avanza su tecnología', 'Termina otra tecnología'],
  tradicion: ['Adopta una tradición', 'Avanza en sus tradiciones', 'Incorpora una nueva tradición'],
  ascension: ['Elige una ventaja de ascensión', 'Nueva ventaja de ascensión', 'Incorpora una ventaja de ascensión'],
  megaestructura: ['Construye una megaestructura', 'Termina una gran construcción', 'Su megaestructura queda construida'],
  lider_muerto: ['Muere un líder', 'Pierde a un líder', 'Fallece uno de sus líderes'],
  imperio_eliminado: ['Su imperio queda eliminado', 'Desaparece el imperio', 'Llega el final de su imperio'],
  marcador: ['Revisamos el marcador anual', 'Así marcha el balance anual', 'Momento de comparar el crecimiento'],
  decreto: ['Dicta un decreto', 'Nueva orden de gobierno', 'El modelo cambia el rumbo'],
  discurso: ['El modelo toma la palabra', 'Escuchemos su discurso', 'Su gobierno explica su postura'],
};
const CONTEXTO = {
  colonia_fundada: 'Cada colonia aporta 50 puntos; su economía también puede crecer.',
  colonia_destruida: 'Una colonia menos reduce el componente territorial en 50 puntos.',
  sistema_ganado: 'Cada sistema controlado aporta 10 puntos.',
  sistema_perdido: 'Perder un sistema reduce ese componente en 10 puntos.',
  reclamacion: 'Una reclamación no transfiere propiedad ni da puntos por sí misma.',
  primer_contacto: 'Conocer al vecino abre la diplomacia; el contacto no da puntos directos.',
  guerra_iniciada: 'La flota no da puntos directos. La guerra puede cambiar colonias y sistemas.',
  guerra_terminada: 'El fin de la guerra no demuestra quién conserva cada territorio.',
  guerra_ganada: 'Ganar no fija la puntuación: importan la economía y el territorio conservado.',
  guerra_perdida: 'La derrota no cuantifica por sí sola la pérdida de puntos.',
  batalla_espacial: 'Ganar una batalla no equivale a ganar la guerra ni conquistar una colonia.',
  planeta_ocupado: 'Ocupar cambia el control militar; no demuestra una transferencia de propiedad.',
  colonia_conquistada: 'La colonia cambia de dueño: aporta 50 puntos al componente del nuevo dueño.',
  estacion_destruida: 'Una estación protege un sistema; su destrucción no prueba quién lo recibe.',
  estacion_ocupada: 'Control militar de la estación; no equivale por sí solo a propiedad del sistema.',
  tecnologia: 'Cada punto de poder tecnológico pesa 0,25; una tecnología no tiene un valor fijo aquí.',
  tradicion: 'Las tradiciones cambian capacidades; no se les asignan puntos directos.',
  ascension: 'La ventaja modifica capacidades; no se traduce aquí en una cantidad fija de puntos.',
  megaestructura: 'Una gran obra puede mejorar capacidades; el registro no cuantifica su rendimiento.',
  lider_muerto: 'La pérdida de un líder puede alterar capacidades; no tiene puntos directos asignados.',
  imperio_eliminado: 'Un imperio eliminado deja de decidir y queda detrás de los supervivientes.',
  marcador: 'Balance anual observado. El subtotal territorial no es la puntuación oficial ni permite declarar ganador.',
  decreto: 'El modelo dicta directivas; la IA del juego ejecuta el día a día. Solicitar no confirma aplicar.',
  discurso: 'Es la explicación del modelo, no una certificación de que sus planes se cumplieron.',
};
const altas = new Set(['colonia_destruida','colonia_conquistada','guerra_iniciada','guerra_terminada','guerra_ganada','guerra_perdida','imperio_eliminado','decreto','discurso']);
const bajas = new Set(['tecnologia','tradicion','lider_muerto','reclamacion']);
export const CARPETA_ESPANOL = 'C:/Program Files (x86)/Steam/steamapps/common/Stellaris/localisation/spanish';

export function parsearLocalizacion(texto) {
  const resultado = new Map();
  for (const linea of texto.split(/\r?\n/)) {
    const m = /^\s*([\w.\-]+):\d*\s+"((?:\\.|[^"\\])*)"/.exec(linea.replace(/^\uFEFF/, ''));
    if (m) resultado.set(m[1], m[2].replace(/\\n/g, ' ').replace(/\\"/g, '"').replace(/§./g, ''));
  }
  return resultado;
}
export async function cargarLocalizaciones(carpeta = CARPETA_ESPANOL) {
  const resultado = new Map();
  for (const e of (await readdir(carpeta, { withFileTypes: true })).sort((a,b) => a.name.localeCompare(b.name))) {
    if (e.isDirectory()) for (const [k,v] of await cargarLocalizaciones(path.join(carpeta,e.name))) resultado.set(k,v);
    else if (e.name.endsWith('.yml')) for (const [k,v] of parsearLocalizacion(await readFile(path.join(carpeta,e.name), 'utf8'))) resultado.set(k,v);
  }
  return resultado;
}
export function nombreLocalizado(clave, loc, vistos = new Set()) {
  if (!clave) return null;
  if (!loc.has(clave)) return `Clave sin traducción: ${clave}`;
  if (vistos.has(clave)) return `Referencia circular: ${clave}`;
  const siguientes = new Set([...vistos,clave]);
  return loc.get(clave).replace(/\$([\w.\-]+)\$/g, (_,k) => nombreLocalizado(k,loc,siguientes));
}
const posturas = { ciencia:'Exploradores eruditos', conquista:'Imperialistas hegemónicos', comercio:'Capitalistas despiadados', paz:'Comerciantes pacíficos', honor:'Guerreros honorables', cooperacion:'Constructores de federación' };
const politicas = { economia: { civil:'Economía civil', equilibrada:'Economía mixta', militar:'Economía militarizada' }, guerra: { sin_restriccion:'Guerras sin restricción', liberacion:'Guerras de liberación', ninguna:'Guerras defensivas' } };
const edictos = { investigacion:'Subsidios de investigación', mineria:'Subsidios mineros', industria:'Subsidios industriales', flota:'Supremacía de la flota', frontera:'Fortificar la frontera', exploracion:'Mapa de las estrellas', capacidad:'Subsidios de capacidad', agricultura:'Subsidios agrícolas' };
export function nombreDecreto(orden = {}) {
  const p = orden.parametros ?? orden;
  return ({ postura: posturas[p.tipo], politica: politicas[p.grupo]?.[p.opcion], edicto: edictos[p.clave], declarar_guerra:'Declarar la guerra', firmar_paz:'Firmar la paz' })[orden.accion] ?? `Decreto sin nombre: ${orden.accion ?? 'desconocido'}`;
}
const limpio = v => typeof v === 'string' && v.trim() && !/\[[^\]]+\]/.test(v) ? v.trim() : null;
const numero = v => v !== '' && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : null;
const mmss = s => `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;

export function generarHoja({ sucesos, eventos = [], inicio, localizaciones = new Map(), zona = 'America/Mexico_City' }) {
  const relojInicio = segundosReloj(inicio);
  // Inicio puede caer justo antes/después de medianoche respecto al primer log.
  const referenciaInicio = sucesos[0]?.segundo_real ?? relojInicio;
  const origen = relojInicio + Math.round((referenciaInicio - relojInicio)/86400)*86400;
  const nombres = {}, filas = [], avisos = [];
  for (const e of eventos) {
    if (e.tipo === 'diseno' && limpio(e.diseno?.nombre)) nombres[e.asiento] = e.diseno.nombre;
    for (const p of e.participantes ?? []) if (limpio(p.diseno?.nombre)) nombres[p.asiento] = p.diseno.nombre;
  }
  for (const s of sucesos) if (!nombres[s.campos.asiento] && limpio(s.campos.pais)) nombres[s.campos.asiento] = s.campos.pais;
  const quien = a => nombres[a] ? `${nombres[a]} (${COLORES[a]})` : `Imperio ${COLORES[a] ?? 'sin identificar'}`;
  const variantes = {};
  function agregar(s, tipo, c, detalle, fecha = null) {
    const segundo = Math.floor(s - origen);
    if (segundo < 0) return;
    const asientos = [...new Set([Number(c.asiento),Number(c.otro)].filter(a => COLORES[a]))];
    const base = PLANTILLAS[tipo];
    if (!base) { avisos.push(`Tipo sin plantilla: ${tipo}`); return; }
    const indice = variantes[tipo] ?? 0;
    variantes[tipo] = indice + 1;
    const corta = base[indice % 3];
    filas.push({ segundo, tiempo: mmss(segundo), fecha: fecha ?? 'No registrada', asientos,
      quien: asientos.length ? asientos.map(quien).join(' → ') : 'Participante no identificado',
      suceso: tipo, corta, larga: detalle || `${quien(c.asiento)}: ${corta.toLowerCase()}.`,
      contexto: CONTEXTO[tipo], prioridad: altas.has(tipo) ? 'alta' : bajas.has(tipo) ? 'baja' : 'media' });
  }
  const anuales = new Set();
  for (const s of sucesos) {
    const c = { ...s.campos };
    if (s.tipo === 'guerra_iniciada') c.otro = Number(c.atacante) === Number(c.asiento) ? c.defensor : c.atacante;
    if (s.registro === 'IA_MARCADOR') {
      const anio = s.fecha?.split('.')[0];
      const llave = `${anio}:${c.asiento}`;
      if (!anio || anuales.has(llave) || s.segundo_real < origen) continue;
      anuales.add(llave);
      const cifras = ['colonias','sistemas','naval','capacidad','flota'].filter(k => numero(c[k]) !== null).map(k => `${k}: ${c[k]}`);
      let puntos = numero(c.puntos_territorio);
      if (puntos === null && numero(c.colonias) !== null && numero(c.sistemas) !== null) puntos = Number(c.colonias)*50 + Number(c.sistemas)*10;
      if (puntos !== null) cifras.push(`subtotal territorial aproximado: ${puntos} puntos`);
      agregar(s.segundo_real, 'marcador', c, `${quien(c.asiento)}: ${cifras.length ? cifras.join('; ') : 'sin cifras exportadas'}. Faltan economía, tecnología y población para el total.`, s.fecha);
    } else if (s.registro === 'IA_SUCESO') {
      const partes = [];
      if (limpio(c.lugar)) partes.push(`Lugar: ${c.lugar}`);
      const objeto = c.clave ? nombreLocalizado(c.clave, localizaciones) : limpio(c.objeto) ?? limpio(c.nombre);
      if (objeto) partes.push(`Detalle: ${objeto}`);
      if (COLORES[c.otro]) partes.push(`Otro imperio: ${quien(c.otro)}`);
      const descripcion = PLANTILLAS[s.tipo]?.[0]?.toLowerCase() ?? s.tipo;
      agregar(s.segundo_real, s.tipo, c, `${quien(c.asiento)}: ${descripcion}.${partes.length ? ' ' + partes.join('; ') + '.' : ''}`, s.fecha);
    }
  }
  // La fecha ISO conserva días completos; solo se necesita alinear el primer reloj local con game.log.
  const relojLocal = new Intl.DateTimeFormat('en-GB', { timeZone: zona, hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23' });
  const fechados = eventos.filter(e => typeof e.hora === 'string' && Number.isFinite(Date.parse(e.hora)));
  const primero = fechados[0];
  let ancla = 0, milis = 0;
  if (primero) {
    milis = Math.floor(Date.parse(primero.hora)/1000)*1000;
    const reloj = segundosReloj(relojLocal.format(new Date(milis)));
    const referencia = sucesos[0]?.segundo_real ?? origen;
    ancla = reloj + Math.round((referencia - reloj)/86400)*86400;
  }
  let fecha = null;
  for (const e of eventos) {
    if (e.volcado?.fecha) fecha = e.volcado.fecha;
    if (e.fecha) fecha = e.fecha;
    if (!['decision','orden_solicitada','orden_aplicada'].includes(e.tipo)) continue;
    if (!e.hora || !Number.isFinite(Date.parse(e.hora))) { avisos.push(`Evento ${e.tipo} sin hora ISO; no se coloca en el video.`); continue; }
    const s = ancla + Math.floor((Date.parse(e.hora) - milis)/1000);
    if (e.tipo === 'decision' && limpio(e.discurso)) agregar(s, 'discurso', { asiento:e.asiento }, `${quien(e.asiento)} dice: «${e.discurso}».`, fecha);
    if (e.tipo.startsWith('orden_')) {
      const r = e.resultado;
      const estado = e.tipo === 'orden_solicitada' ? 'solicitada' : r?.resultado === 'no_aplicada' ? 'no aplicada' : r?.confirmada === true && r?.resultado === 'aplicada' ? 'aplicada' : 'enviada, sin confirmación de aplicación';
      agregar(s, 'decreto', { asiento:e.asiento, otro:e.orden?.parametros?.objetivo }, `${quien(e.asiento)}: ${nombreDecreto(e.orden)}; ${estado}.`, fecha);
    }
  }
  filas.sort((a,b) => a.segundo-b.segundo || rango[a.prioridad]-rango[b.prioridad]);
  const agrupadas = [];
  for (const f of filas) {
    let fila = agrupadas.at(-1);
    if (!fila || fila.segundo !== f.segundo) { fila = { ...f, detalles:[] }; agrupadas.push(fila); }
    fila.detalles.push(f);
  }
  return { filas: agrupadas.map(f => ({ ...f,
    fecha: [...new Set(f.detalles.map(d => d.fecha))].join(' / '),
    quien: [...new Set(f.detalles.map(d => d.quien))].join('; '),
    asientos: [...new Set(f.detalles.flatMap(d => d.asientos))].sort(),
    suceso: f.detalles.map(d => d.suceso).join('; '),
    // Las frases pertenecen al suceso principal y conservan 1-2 frases largas.
    // Los demás sucesos siguen íntegros en contexto y detalles para poder elegir.
    contexto: [...new Set(f.detalles.map(d => d.contexto))].join(' ') +
      (f.detalles.length > 1 ? ' Otros sucesos en este segundo: ' + f.detalles.slice(1).map(d => `${d.corta}: ${d.larga}`).join(' ') : ''),
  })), avisos: [...new Set(avisos)] };
}

const html = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const md = s => String(s).replaceAll('|','\\|').replaceAll('\n',' ');
const columnas = ['tiempo','fecha','quien','suceso','corta','larga','contexto','prioridad'];
const titulos = ['Video','Fecha del juego','Quién (color)','Suceso','Frase corta (principal)','Frase larga','Contexto','Prioridad'];
export function hojaMarkdown({ filas, avisos }) {
  return '# Hoja de narración · Stellaris\n\nDatos observados; elige qué narrar. Cada segundo agrupa sus sucesos; la frase corta destaca el principal.\n\n' +
    '| ' + titulos.join(' | ') + ' |\n| ' + columnas.map(()=>'---').join(' | ') + ' |\n' +
    filas.map(f=>'| '+columnas.map(k=>md(f[k])).join(' | ')+' |').join('\n') + '\n\n' + avisos.map(a=>'- '+a).join('\n') + '\n';
}
export function hojaHtml({ filas, avisos }, { css = '../../../../web/sitio.css' } = {}) {
  return `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Hoja de narración · Stellaris</title>
<link rel="stylesheet" href="${html(css)}"><style>
body{padding: max(16px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) max(16px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left))}h1{font-family:var(--titulos);color:var(--oro)}main{max-width:1600px;margin:auto}select{min-height:44px;background:var(--panel);color:var(--hueso);border:1px solid var(--borde);font:inherit;max-width:100%}.filtros{display:flex;gap:16px;flex-wrap:wrap}table{border-collapse:collapse;width:100%;table-layout:fixed}td,th{padding:10px;border:1px solid var(--borde);text-align:left;overflow-wrap:anywhere}th{color:var(--oro);background:var(--panel)}[hidden]{display:none!important}@media(max-width:1000px){thead{display:none}table,tbody,tr,td{display:block;width:100%}tr{margin:20px 0}td:before{content:attr(data-titulo) ': ';font-weight:700;color:var(--oro)}}
</style><main><h1>Hoja de narración · Stellaris</h1><p>Elige qué contar. Cada segundo reúne todos sus sucesos; la frase corta destaca el principal. Los puntos territoriales son un subtotal aproximado.</p><div class="filtros"><label>Prioridad <select id="prioridad"><option value="">Todas</option>${['alta','media','baja'].map(p=>`<option>${p}</option>`).join('')}</select></label><label>Imperio <select id="asiento"><option value="">Todos</option>${[1,2,3].map(a=>`<option value="${a}">${COLORES[a]}</option>`).join('')}</select></label></div>
<p id="cantidad" aria-live="polite"></p><table><thead><tr>${titulos.map(t=>`<th scope="col">${t}</th>`).join('')}</tr></thead><tbody>${filas.map(f=>`<tr data-prioridades="${[...new Set(f.detalles.map(d=>d.prioridad))].join(',')}" data-asientos="${f.asientos.join(',')}">${columnas.map((k,i)=>`<td data-titulo="${html(titulos[i])}">${html(f[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>${avisos.map(a=>`<p>${html(a)}</p>`).join('')}</main>
<script>const p=document.querySelector('#prioridad'),a=document.querySelector('#asiento'),rows=[...document.querySelectorAll('tbody tr')];function filtrar(){let n=0;for(const r of rows){r.hidden=Boolean((p.value&&!r.dataset.prioridades.split(',').includes(p.value))||(a.value&&!r.dataset.asientos.split(',').includes(a.value)));if(!r.hidden)n++;}document.querySelector('#cantidad').textContent=n+' segundos con sucesos';}p.addEventListener('change',filtrar);a.addEventListener('change',filtrar);filtrar();</script></html>`;
}
