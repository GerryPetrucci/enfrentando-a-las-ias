// Tarjetas del video de «Stellaris · Los Decretos» (video por tramos: tramos grabados con OBS + estas tarjetas entre ellos; el usuario narra con su voz en el editor).
// Aqui solo hay funciones puras (sin DOM ni red): reciben el MODELO que arma herramientas/stellaris-tarjetas.mjs desde el eventos.jsonl de una partida, el grafo de
// src/stellaris/escenario.js y los nombres oficiales en español del juego, y devuelven el HTML de cada tarjeta. La pagina web/stellaris-tarjetas.html las dibuja y la
// herramienta las captura en PNG. Mismo mecanismo que las de WorldBox (web/casino/worldbox-tarjetas.js): formatos y zona segura de layout.js; marca de sitio.css.
// Nunca «jugador N»: en pantalla va el nombre del modelo, con su asiento (desde 1) y el color FIJO del asiento (web/paleta.js: STELLARIS_ASIENTOS).

import { FORMATOS_ESCENA } from './layout.js';
import { esc } from './kit.js';
import { STELLARIS_ASIENTOS } from '../paleta.js';
import { REDES, SITIO } from '../redes.js';

export const FORMATOS_TARJETA = Object.keys(FORMATOS_ESCENA);
export function medidasDeTarjeta(formato) {
  const f = FORMATOS_ESCENA[formato];
  if (!f) throw new Error(`formato desconocido: ${String(formato)}. Los formatos son ${FORMATOS_TARJETA.join(' y ')}.`);
  return { formato, ancho: f.ancho, alto: f.alto, zona: f.zona };
}
export const NOMBRE_DE_MARCA = 'Enfrentando a las IAs';
const AVISO = 'Contenido generado por IA · Proyecto independiente';
const KICKER = 'Stellaris · Los Decretos';

// Numeros para leer en video: miles con espacio duro (5 525) y decimales con coma (0,25), como la guia de narracion.
export const entero = (n) => (n !== null && n !== '' && Number.isFinite(Number(n)) ? String(Math.round(Number(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : '—');
export const decimal = (n) => String(n).replace('.', ',');

const COLOR_OK = /^#[0-9a-fA-F]{6}$/;
const colorSeguro = (c, respaldo) => (COLOR_OK.test(String(c)) ? c : respaldo);
// Variables CSS del asiento: --c relleno, --ct texto legible.
function estiloAsiento(m, asiento) {
  const a = m.asientos.find((x) => x.asiento === asiento);
  const base = STELLARIS_ASIENTOS[asiento] ?? { color: '#e0b25c', texto: '#e0b25c' };
  return `--c:${colorSeguro(a?.color, base.color)};--ct:${colorSeguro(a?.texto, base.texto)}`;
}
const modeloDe = (m, asiento) => m.asientos.find((x) => x.asiento === asiento)?.modelo ?? `Asiento ${asiento}`;
const nombreColoreado = (m, asiento) => `<b class="st-quien" style="${estiloAsiento(m, asiento)}">${esc(modeloDe(m, asiento))}</b>`;

// Orden de las tarjetas en el video (y numero de su archivo). Las de ventana y resultado solo existen si la partida las trae.
export function tarjetasDe(m) {
  return ['portada', 'ganar', 'decretos', ...m.asientos.map((a) => `imperio-${a.asiento}`), ...m.ventanas.map((v) => `ventana-${v.numero}`), ...(m.resultado ? ['resultado'] : []), 'cierre'];
}

// El mapa de la arena en SVG, desde el grafo real (sistemas e hiperlineas). Los natales llevan el color de su asiento; `resaltar` atenua los demas.
export function svgMapa(m, { resaltar = null, clase = 'st-mapa' } = {}) {
  const s = m.mapa.sistemas, xs = s.map((p) => p.x), ys = s.map((p) => p.y);
  const margen = 52, x0 = Math.min(...xs) - margen, y0 = Math.min(...ys) - margen, an = Math.max(...xs) - x0 + margen, al = Math.max(...ys) - y0 + margen;
  const lado = Math.max(an, al), cx = x0 - (lado - an) / 2, cy = y0 - (lado - al) / 2;
  const r = (n) => Number(n).toFixed(2);
  const lineas = m.mapa.hiperlineas.map(([a, b]) => `<line x1="${r(s[a].x)}" y1="${r(s[a].y)}" x2="${r(s[b].x)}" y2="${r(s[b].y)}"/>`).join('');
  const halos = s.filter((p) => p.natal).map((p) => `<circle class="st-halo${resaltar && resaltar !== p.natal ? ' st-tenue' : ''}" style="${estiloAsiento(m, p.natal)}" cx="${r(p.x)}" cy="${r(p.y)}" r="44"/>`).join('');
  const puntos = s.filter((p) => !p.natal).map((p) => `<circle cx="${r(p.x)}" cy="${r(p.y)}" r="4.2"/>`).join('');
  const natales = s.filter((p) => p.natal).map((p) => `<g class="st-natal${resaltar && resaltar !== p.natal ? ' st-tenue' : ''}" style="${estiloAsiento(m, p.natal)}"><circle cx="${r(p.x)}" cy="${r(p.y)}" r="15"/><text x="${r(p.x)}" y="${r(p.y)}" dy=".36em">${p.natal}</text></g>`).join('');
  return `<svg class="${clase}" viewBox="${r(cx)} ${r(cy)} ${r(lado)} ${r(lado)}" role="img" aria-label="Mapa de la arena: ${s.length} sistemas y ${m.mapa.hiperlineas.length} hiperlíneas">`
    + `<g class="st-halos">${halos}</g><g class="st-hiper">${lineas}</g><g class="st-sistemas">${puntos}</g>${natales}</svg>`;
}

const chips = (lista, clase = '') => `<ul class="st-chips ${clase}">${lista.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
const leyendaAsiento = (m, a) => `<li style="${estiloAsiento(m, a.asiento)}"><span class="st-punto">${a.asiento}</span><span class="st-ley-t"><b>${esc(a.modelo)}</b><small>Asiento ${a.asiento} · ${esc(a.colorNombre)}</small></span></li>`;

function htmlDecreto(m, d) {
  const destino = d.objetivo ? ` ${d.familia === 'diplomacia' && d.accion === 'firmar_paz' ? 'con' : 'a'} ${nombreColoreado(m, d.objetivo)}` : '';
  const estado = { aplicada: ['st-ok', 'aplicado'], no_aplicada: ['st-no', 'no aplicado'] }[d.estado] ?? ['st-duda', 'sin confirmar'];
  return `<li class="${estado[0]}"><span class="st-dn">${esc(d.nombre)}${destino}</span><em>${estado[1]}</em></li>`;
}

// Un bloque por modelo en la tarjeta de ventana. En 9:16 (820 px de ancho y tres bloques uno sobre otro) va COMPACTO: el marcador en una linea junto al modelo, sin el nombre
// del imperio (ya salio en su tarjeta) y los decretos rechazados solo contados; asi caben tres discursos de 200 caracteres.
function htmlLado(m, l, formato) {
  const a = m.asientos.find((x) => x.asiento === l.asiento);
  const compacto = formato === '9x16', k = l.marcador;
  const mini = k ? `<span class="st-mini"><b>${entero(k.colonias)}</b> ${k.colonias === 1 ? 'colonia' : 'colonias'} · <b>${entero(k.flota)}</b> flota · <b>${entero(k.energia)}</b> energía</span>` : '<span class="st-mini">sin volcado</span>';
  const cab = `<header class="st-lado-cab"><span class="st-lado-m">${esc(a?.modelo)}</span>${compacto ? mini : `<span class="st-lado-i">${esc(a?.imperio?.nombre ?? '')}</span>`}</header>`;
  if (l.eliminado) return `<section class="st-lado st-eliminado" style="${estiloAsiento(m, l.asiento)}"><header class="st-lado-cab"><span class="st-lado-m">${esc(a?.modelo)}</span></header><p class="st-baja">Eliminado${l.fecha_eliminacion ? ` el ${esc(l.fecha_eliminacion)}` : ''}: ya no decide.</p></section>`;
  const rel = (lista, texto, clase) => (lista?.length ? `<span class="${clase}">${texto} ${lista.map((x) => nombreColoreado(m, x)).join(' y ')}</span>` : '');
  const relaciones = [rel(k?.guerra, 'En guerra con', 'st-r-guerra'), rel(k?.tregua, 'Tregua con', 'st-r-tregua')].filter(Boolean).join('') || (k ? '<span class="st-r-paz">En paz con todos</span>' : '');
  const rechazados = l.errores.length ? `<span class="st-r-err">${l.errores.length} ${l.errores.length === 1 ? 'decreto rechazado' : 'decretos rechazados'}</span>` : '';
  const cifras = compacto ? `<p class="st-rel">${relaciones}${rechazados}</p>`
    : `${k ? `<dl class="st-cifras"><div><dt>Colonias</dt><dd>${entero(k.colonias)}</dd></div><div><dt>Flota</dt><dd>${entero(k.flota)}</dd></div><div><dt>Energía</dt><dd>${entero(k.energia)}</dd></div></dl>` : ''}
    <p class="st-rel">${relaciones || 'Sin volcado de esta ventana'}</p>`;
  const decretos = l.decretos.length ? `<ul class="st-decretos">${l.decretos.map((d) => htmlDecreto(m, d)).join('')}</ul>` : '<p class="st-sin">Sin decretos en esta ventana</p>';
  const errores = !compacto && l.errores.length ? `<p class="st-errores">Rechazado: ${l.errores.slice(0, 2).map(esc).join(' · ')}${l.errores.length > 2 ? ` · y ${l.errores.length - 2} más` : ''}</p>` : '';
  const discurso = l.discurso ? `<blockquote class="st-discurso">«${esc(l.discurso)}»</blockquote>` : '<p class="st-discurso st-vacio">Sin discurso</p>';
  return `<section class="st-lado" style="${estiloAsiento(m, l.asiento)}">${cab}${cifras}${decretos}${errores}${discurso}</section>`;
}

function contenido(m, id, formato) {
  const imperio = /^imperio-(\d)$/.exec(id), ventana = /^ventana-(\d)$/.exec(id);
  if (id === 'portada') {
    return { kicker: KICKER, titulo: 'Tres IAs, tres imperios, cien años', clase: 'portada', cuerpo: `
      <div class="st-portada">
        <figure class="st-figura">${svgMapa(m)}</figure>
        <div class="st-texto">
          <p class="st-lead">Cada modelo diseña un imperio de Stellaris y, en <b>${m.momentos} momentos</b>, dicta decretos. La IA del juego hace el resto.</p>
          <ul class="st-leyenda">${m.asientos.map((a) => leyendaAsiento(m, a)).join('')}</ul>
          <ul class="st-puntos">
            <li><b>${m.inicio} → ${m.fin}:</b> ${m.fin - m.inicio} años de partida.</li>
            <li><b>${m.mapa.sistemas.length} sistemas y ${m.mapa.hiperlineas.length} hiperlíneas</b>, simétrica a 120°: los tres arrancan igual.</li>
            <li><b>Nada ajeno:</b> sin imperios caídos, merodeadores ni crisis; las revueltas se cortan.</li>
          </ul>
        </div>
      </div>` };
  }
  if (id === 'ganar') {
    return { kicker: 'Cómo se gana', titulo: `La mayor puntuación en ${m.fin}`, clase: 'ganar', cuerpo: `
      <div class="st-ganar">
        <section><h2>La puntuación del juego</h2>
          <ul class="st-tabla">${m.puntuacion.map((p) => `<li class="${p.valor === 0 ? 'st-cero' : ''}"><span>${esc(p.nombre)}</span><b>${esc(decimal(p.valor))}</b><small>${esc(p.unidad)}</small></li>`).join('')}</ul></section>
        <div class="st-notas">
          <p class="st-banda">La flota <b>no da puntos</b>: la guerra solo paga si conquista colonias o sistemas.</p>
          <ul class="st-puntos">
            <li><b>Desempate:</b> ${m.desempate.map(esc).join('; si sigue, ')}.</li>
            ${m.apagados.length ? `<li><b>${esc(m.apagados.join(' y '))}</b> no suman: están apagados en la arena.</li>` : ''}
            <li>Quien se queda <b>sin planetas</b> queda eliminado.</li>
            <li>La calcula el propio juego (${esc(m.juego.nombre)} ${esc(m.juego.version)}).</li>
          </ul>
        </div>
      </div>` };
  }
  if (id === 'decretos') {
    const d = m.decretos;
    return { kicker: 'Qué decide cada modelo', titulo: `Hasta ${d.maximo} decretos`, clase: 'decretos', cuerpo: `
      <p class="st-nota">En cada ventana: uno por familia y un discurso de hasta ${d.discurso} caracteres. La IA del juego los ejecuta… o su gobierno se lo impide.</p>
      <div class="st-familias">${d.familias.map((f) => `<section class="st-familia st-f-${esc(f.id)}"><h2>${esc(f.titulo)}</h2>${f.nota ? `<p>${esc(f.nota)}</p>` : ''}${chips(f.opciones)}</section>`).join('')}</div>
      <ol class="st-calendario">${d.calendario.map((h) => `<li class="st-c-${esc(h.clase)}"><span class="st-anio">${h.anio}</span><span class="st-c-t">${esc(h.titulo)}</span><span class="st-c-c">${esc(h.corto ?? h.titulo)}</span></li>`).join('')}</ol>` };
  }
  if (imperio) {
    const a = m.asientos.find((x) => x.asiento === Number(imperio[1]));
    if (!a) throw new Error(`tarjeta desconocida: ${id} (la partida no tiene ese asiento)`);
    const i = a.imperio, fila = (dt, dd) => `<div><dt>${dt}</dt><dd>${dd}</dd></div>`;
    return { kicker: `Los tres imperios · Asiento ${a.asiento} · ${a.colorNombre}`, titulo: i.nombre, clase: 'imperio', estiloTitulo: estiloAsiento(m, a.asiento), cuerpo: `
      <div class="st-imperio" style="${estiloAsiento(m, a.asiento)}">
        <div class="st-ficha-col">
          <p class="st-diseno">Diseñado por <b class="st-quien">${esc(a.modelo)}</b>${i.omision ? ' <span class="st-omision">diseño por omisión</span>' : ''}</p>
          ${i.lema ? `<blockquote class="st-lema">«${esc(i.lema)}»</blockquote>` : ''}
          <dl class="st-ficha">
            ${fila('Ética', esc(i.eticas.join(' · ')))}
            ${fila('Autoridad', esc(i.autoridad))}
            ${fila('Cívicos', esc(i.civicos.join(' · ')))}
            ${fila('Especie', esc(i.especie ? `${i.especie} (${i.clase})` : i.clase))}
            ${fila('Rasgos', esc(i.rasgos.join(' · ')))}
          </dl>
        </div>
        <figure class="st-figura">${svgMapa(m, { resaltar: a.asiento })}<figcaption>Su sistema natal</figcaption></figure>
      </div>` };
  }
  if (ventana) {
    const v = m.ventanas.find((x) => x.numero === Number(ventana[1]));
    if (!v) throw new Error(`tarjeta desconocida: ${id} (la partida tiene ${m.ventanas.length} ventanas de decretos)`);
    return { kicker: `Ventana ${v.numero} de 5 · cifras al 1 de enero de ${v.anio}`, titulo: v.titulo, clase: 'ventana', cuerpo: `
      <div class="st-lados">${v.lados.map((l) => htmlLado(m, l, formato)).join('')}</div>` };
  }
  if (id === 'resultado') {
    const r = m.resultado;
    if (!r) throw new Error('tarjeta desconocida: resultado (la partida no tiene resultado final)');
    const primeros = r.filas.filter((f) => f.puesto === 1);
    const titulo = primeros.length === 1 ? `Gana ${primeros[0].modelo}` : 'Empate en el primer puesto';
    return { kicker: `Resultado · 1 de enero de ${m.fin}`, titulo, clase: 'resultado', cuerpo: `
      <ol class="st-puestos">${r.filas.map((f) => `<li class="st-puesto${f.eliminado ? ' st-p-elim' : ''}" style="${estiloAsiento(m, f.asiento)}">
        <span class="st-pn">${f.puesto}.º</span><span class="st-pnombre">${esc(f.modelo)}</span>
        <span class="st-ppts">${f.eliminado ? 'Eliminado' : `${entero(f.puntos)} <small>pts</small>`}</span>
        <span class="st-pimp">${esc(f.nombre)}${Number.isFinite(f.colonias) && !f.eliminado ? ` · ${entero(f.colonias)} ${f.colonias === 1 ? 'colonia' : 'colonias'}` : ''}</span>
        <span class="st-pdet">${f.eliminado ? `Eliminado${f.fecha_eliminacion ? ` el ${esc(f.fecha_eliminacion)}` : ''}` : `Poder militar ${entero(f.militar)} · Poder económico ${entero(f.economico)}`}</span></li>`).join('')}</ol>
      <p class="st-nota st-pie-nota">Puntuación del juego en el autoguardado del 1 de enero de ${m.fin}. Desempate: ${m.desempate.map(esc).join(', luego ')}.</p>` };
  }
  if (id === 'cierre') {
    return { kicker: 'Redes y resultados', titulo: '', clase: 'cierre', cuerpo: `
      <div class="st-cierre">
        <img class="st-logo" src="logo.svg" alt="">
        <div class="st-c-marca">${esc(NOMBRE_DE_MARCA)}</div>
        <div class="st-redes">${REDES.map((r) => `<div class="st-red"><span class="st-red-i">${r.icono}</span><span class="st-red-n">${esc(r.nombre)}</span><span class="st-red-u">${esc(r.usuario)}</span></div>`).join('')}</div>
        <div class="st-sitio"><span>Los resultados de todas las partidas</span><b>${esc(SITIO.texto)}</b></div>
      </div>` };
  }
  throw new Error(`tarjeta desconocida: ${String(id)}. Las tarjetas de esta partida son ${tarjetasDe(m).join(', ')}.`);
}

// El HTML del interior de la zona segura de una tarjeta.
export function htmlDeTarjeta(modelo, id, formato) {
  medidasDeTarjeta(formato); // valida el formato
  const c = contenido(modelo, id, formato);
  const titulo = c.titulo ? `<h1 class="st-titulo"${c.estiloTitulo ? ` style="${c.estiloTitulo}"` : ''}>${esc(c.titulo)}</h1>` : '';
  return `<header class="st-marca"><span>${esc(NOMBRE_DE_MARCA)}</span><span class="st-kicker">${esc(c.kicker)}</span></header>
${titulo}
<div class="st-cuerpo">${c.cuerpo}</div>
<footer class="st-pie"><span>${esc(modelo.juego.nombre)} · Reglas ${esc(modelo.reglas.rules_version)}${modelo.reglas.semilla != null ? ` · Semilla ${esc(modelo.reglas.semilla)}` : ''}</span><span>${esc(AVISO)}</span></footer>`;
}

export const claseDeTarjeta = (id) => (/^imperio-/.test(id) ? 'imperio' : /^ventana-/.test(id) ? 'ventana' : id);

// Direccion de la pagina que dibuja una tarjeta.
export const direccionDeTarjeta = ({ id, formato }) => `stellaris-tarjetas.html?tarjeta=${encodeURIComponent(id)}&formato=${encodeURIComponent(formato)}`;

// Nombre del archivo: su lugar en el video, el id y el formato (ej. 07-ventana-2_9x16.png).
export const nombreDeTarjeta = ({ id, formato, orden }) => `${String(orden ?? 0).padStart(2, '0')}-${id}_${formato}.png`;
