// Tarjetas ESTATICAS de WorldBox «llanura» para el video por tramos (plan: privado/planes/worldbox-video-por-tramos-plan-2026-11-18.md, fase F2): portada, mapa, razas, terreno (minerales y biomas),
// calendario, intervenciones y como se gana. Aqui solo hay funciones puras (sin DOM ni red): reciben el MODELO (los datos reales del reglamento, que arma herramientas/worldbox-tarjetas.mjs desde
// src/worldbox/llanura y el catalogo) y devuelven el HTML de la tarjeta. La pagina web/worldbox-tarjetas.html las dibuja y herramientas/worldbox-tarjetas.mjs las captura en PNG.
// Todo lo que se lee queda dentro de la zona segura del formato (layout.js: FORMATOS_ESCENA). Marca: tokens y tipografia de sitio.css.

import { FORMATOS_ESCENA } from './layout.js';
import { esc } from './kit.js';

export const FORMATOS_TARJETA = Object.keys(FORMATOS_ESCENA);
export const TARJETAS_ESTATICAS = ['portada', 'mapa', 'razas', 'terreno', 'calendario', 'intervenciones', 'ganar'];
export const NOMBRE_DE_MARCA = 'Enfrentando a las IAs';
const AVISO = 'Contenido generado por IA · Proyecto independiente';

export function medidasDeTarjeta(formato) {
  const f = FORMATOS_ESCENA[formato];
  if (!f) throw new Error(`formato desconocido: ${String(formato)}. Los formatos son ${FORMATOS_TARJETA.join(' y ')}.`);
  return { formato, ancho: f.ancho, alto: f.alto, zona: f.zona };
}

const en = (n) => Number(n).toLocaleString('es-MX');
const pct = (x) => `${Math.round(x * 100)} %`;
const NOMBRES_POR_DIRECCION = { horizontal: ['arriba', 'abajo'], vertical: ['a la izquierda', 'a la derecha'] };

const COLOR_OK = /^#[0-9a-fA-F]{6}$/;
const colorDe = (c) => (COLOR_OK.test(String(c)) ? c : '#e0b25c');
const ladoHtml = (p, cuerpo) => `<section class="wt-lado" style="--c:${colorDe(p.color)}"><h2 class="wt-lado-n">${esc(p.nombre)}</h2>${cuerpo}</section>`;
const razonHtml = (t) => (t ? `<p class="wt-razon"><span>Razonamiento</span>${esc(t)}</p>` : '');

// Las tarjetas de UNA partida (m.partida: lo arma herramientas/worldbox-guia.mjs desde sus archivos): elecciones, cada intervencion y el resultado. Devuelve null si `id` no es una de ellas.
// Nombre del modelo en pantalla, nunca «jugador N».
function contenidoDinamico(m, id) {
  const p = m.partida;
  if (id === 'elecciones') {
    return { kicker: 'Elecciones iniciales · año 1', titulo: '¿Qué eligió cada modelo?', cuerpo: `<div class="wt-duelo">${p.participantes.map((x) => ladoHtml(x, `
      <dl class="wt-ficha"><div><dt>Raza</dt><dd>${esc(x.eleccion.raza)}</dd></div><div><dt>Mineral</dt><dd>${esc(x.eleccion.mineral)}</dd></div><div><dt>Bioma</dt><dd>${esc(x.eleccion.bioma)}</dd></div></dl>
      ${razonHtml(x.razon)}`)).join('')}</div>` };
  }
  const interv = /^intervencion-(\d+)$/.exec(id);
  if (interv) {
    const h = p.intervenciones.find((i) => i.orden === Number(interv[1]));
    if (!h) throw new Error(`tarjeta desconocida: ${id} (la partida tiene ${p.intervenciones.length} intervenciones)`);
    const guerra = h.fase === 'guerra';
    return { kicker: `${guerra ? 'Guerra' : 'Desarrollo'} · año ${h.anio}`, titulo: `Intervención ${h.indice} de ${h.de}`, cuerpo: `<div class="wt-duelo">${h.lados.map((l) => ladoHtml(l, `
      <ul class="wt-lista-acc">${l.acciones.map((a) => `<li class="${a.rechazada ? 'wt-mal' : ''}"><span>${esc(a.texto)}</span>${a.nota ? `<em>${esc(a.nota)}</em>` : ''}</li>`).join('')}</ul>
      ${razonHtml(l.razon)}`)).join('')}</div>` };
  }
  if (id === 'resultado') {
    const r = p.resultado;
    return { kicker: `Resultado · año ${r.anio}`, titulo: r.ganador ? `Gana ${r.ganador}` : 'Sin ganador único', cuerpo: `
      <p class="wt-banda">${esc(r.motivo)}</p>
      <ol class="wt-puestos">${r.filas.map((f) => `<li class="wt-puesto" style="--c:${colorDe(f.color)}"><span class="wt-pn">${f.puesto}.º</span><span class="wt-pnombre">${esc(f.nombre)}</span><span class="wt-ppts">${esc(f.puntos)}</span><span class="wt-pest">${esc(f.estado)}</span><span class="wt-pdet">${esc(f.detalle)}</span></li>`).join('')}</ol>` };
  }
  return null;
}

// Ids de las tarjetas dinamicas de una partida, en el orden del video.
export const tarjetasDinamicas = (partida) => ['elecciones', ...partida.intervenciones.map((i) => `intervencion-${i.orden}`), 'resultado'];

// Los textos de cada tarjeta salen del modelo: si el reglamento cambia una cifra, la tarjeta la cambia sola.
function contenido(m, id) {
  if (m.partida) { const d = contenidoDinamico(m, id); if (d) return d; }
  const [lado1, lado2] = NOMBRES_POR_DIRECCION[m.mapa.orientacion] ?? NOMBRES_POR_DIRECCION.horizontal;
  const chips = (lista, clase = '') => `<ul class="wt-chips ${clase}">${lista.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
  switch (id) {
    case 'portada':
      return { kicker: 'WorldBox · Formato llanura', titulo: 'Dos IAs, un mapa llano y un muro', cuerpo: `
        <p class="wt-lead">Cada modelo elige su raza, su mineral y su bioma, y gobierna su civilización con solo <b>${m.decisiones} decisiones</b> en toda la partida.</p>
        <p class="wt-lead">Cuando el muro cae, se descubre quién construyó mejor.</p>` };
    case 'mapa':
      return { kicker: 'Cómo es el mapa', titulo: 'Un tablero llano, partido en dos', cuerpo: `
        <div class="wt-mapa">
          <figure class="wt-mapa-dibujo${m.mapa.captura ? ' wt-con-captura' : ''}" data-orientacion="${esc(m.mapa.orientacion)}">
            ${m.mapa.captura ? `<img src="${esc(m.mapa.captura)}" alt="">` : `<span class="wt-region wt-r1"><i>Región 1</i></span><span class="wt-region wt-r2"><i>Región 2</i></span>`}
            <span class="wt-muro"><i>Muro</i></span>
          </figure>
          <ul class="wt-puntos">
            <li><b>Un solo tipo de suelo</b> en cada región, sin montañas ni agua que ayuden a nadie.</li>
            <li><b>${m.mapa.regiones} regiones iguales</b>, una ${esc(lado1)} y otra ${esc(lado2)}.</li>
            <li>Un <b>muro de ${m.mapa.muroAncho} casillas</b> las separa, con un vigilante, hasta el año ${m.anioMuro}.</li>
            <li>${en(m.mapa.tamano)}×${en(m.mapa.tamano)} casillas y <b>${m.mapa.habitantes} habitantes</b> al empezar.</li>
            <li><b>${m.mapa.depositos} depósitos</b> del mineral elegido junto a cada capital.</li>
          </ul>
        </div>` };
    case 'razas':
      return { kicker: 'Qué elige cada modelo · 1', titulo: `Una raza entre ${m.razas.length}`, cuerpo: `
        <p class="wt-nota">Humanos, orcos y enanos, pero también perros, pingüinos o gólems de cristal. No todas rinden igual, y cada una solo funda ciudad en los biomas que le sirven.</p>
        ${chips(m.razas, 'wt-razas')}` };
    case 'terreno':
      return { kicker: 'Qué elige cada modelo · 2', titulo: 'Mineral y bioma', cuerpo: `
        <p class="wt-banda">Mineral + bioma cuestan <b>${m.presupuesto} puntos como máximo</b>.</p>
        <div class="wt-dos">
          <section><h2>Minerales</h2>
            <ul class="wt-filas">${m.minerales.map((x) => `<li><span class="wt-n">${esc(x.nombre)}</span><span class="wt-costo">${x.costo === 0 ? 'gratis' : `${x.costo} pt`}</span></li>`).join('')}</ul></section>
          <section><h2>Biomas</h2>
            ${chips(m.biomas.map((b) => (b.costo > 0 ? `${b.nombre} · ${b.costo} pt` : b.nombre)), 'wt-biomas')}</section>
        </div>` };
    case 'calendario':
      return { kicker: 'Cómo se juega · Calendario', titulo: `${m.decisiones} decisiones, ${m.anioLimite} años`, cuerpo: `
        <ol class="wt-hitos">${m.calendario.map((h) => `<li class="wt-hito wt-${esc(h.clase)}"><span class="wt-anio">${en(h.anio)}</span><span class="wt-hito-t">${esc(h.titulo)}</span><span class="wt-hito-d">${esc(h.detalle)}</span></li>`).join('')}</ol>` };
    case 'intervenciones':
      return { kicker: 'Cómo se juega · Intervenciones', titulo: `${m.intervencion.puntos} puntos y hasta ${m.intervencion.maxAcciones} acciones`, cuerpo: `
        <ul class="wt-acciones">${m.intervencion.acciones.map((a) => `<li class="${a.guerra ? 'wt-guerra' : ''}"><span class="wt-a-nombre">${esc(a.nombre)}</span><span class="wt-costo">${a.puntos === 0 ? 'gratis' : `${a.puntos} pt`}</span><span class="wt-a-texto">${esc(a.texto)}${a.guerra ? ' <em>Solo en guerra.</em>' : ''}</span></li>`).join('')}</ul>` };
    case 'ganar':
      return { kicker: 'Cómo se gana', titulo: 'Sobrevivir, o sumar más puntos', cuerpo: `
        <ol class="wt-reglas">
          <li><b>Si solo queda una civilización viva, gana</b>, aunque tenga menos puntos.</li>
          <li>Si llega el <b>año ${m.anioLimite}</b> con varias vivas, decide el puntaje.</li>
          <li>Las eliminadas quedan detrás, en orden inverso de caída: la última en caer es la mejor de ellas.</li>
        </ol>
        <p class="wt-banda">Puntaje: ${m.puntaje.map((p) => `${esc(p.nombre)} <b>${pct(p.peso)}</b>`).join(' · ')}. Cada infracción resta ${m.penalizacion} punto.</p>` };
    default:
      throw new Error(`tarjeta desconocida: ${String(id)}. Las tarjetas son ${TARJETAS_ESTATICAS.join(', ')}.`);
  }
}

// El HTML del interior de la zona segura de una tarjeta.
export function htmlDeTarjeta(modelo, id, formato) {
  medidasDeTarjeta(formato); // valida el formato
  const c = contenido(modelo, id);
  return `<header class="wt-marca"><span>${esc(NOMBRE_DE_MARCA)}</span><span class="wt-kicker">${esc(c.kicker)}</span></header>
<h1 class="wt-titulo">${esc(c.titulo)}</h1>
<div class="wt-cuerpo">${c.cuerpo}</div>
<footer class="wt-pie"><span>Reglas ${esc(modelo.reglas.rules_version)}</span><span>${esc(AVISO)}</span></footer>`;
}

// Direccion de la pagina que dibuja una tarjeta.
export const direccionDeTarjeta = ({ id, formato }) => `worldbox-tarjetas.html?tarjeta=${encodeURIComponent(id)}&formato=${encodeURIComponent(formato)}`;

// Nombre del archivo de una tarjeta: ej. 02-mapa_16x9.png. Las estaticas llevan su lugar de la lista; las dinamicas pasan `orden` (su lugar en el video, tras las estaticas).
export const nombreDeTarjeta = ({ id, formato, orden }) => {
  const i = TARJETAS_ESTATICAS.indexOf(id);
  return `${String((i >= 0 ? i + 1 : orden ?? 0).toString()).padStart(2, '0')}-${id}_${formato}.png`;
};
