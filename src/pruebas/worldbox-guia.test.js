// Paquete de piloto del video por tramos de WorldBox: modelo de una partida, guia de cortes, hoja de narracion y tarjetas dinamicas.
//
//   node --test src/pruebas/worldbox-guia.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { auditoriaDeAislamiento, textoDeAuditoria, modeloDePartida, textoDeAccion, accionesConResultado, clasificarGancho, hitosDeVideo, candidatosDeGancho, guiaDeCortes, hojaDeNarracion, conNombres, mmss } from '../../herramientas/worldbox-guia.mjs';
import { modeloTarjetasEstaticas, renderizarTarjeta } from '../../herramientas/worldbox-tarjetas.mjs';
import { servirWeb } from '../../herramientas/gancho-imagen.mjs';
import { buscarChrome } from '../../herramientas/capturar-escena.mjs';
import { htmlDeTarjeta, tarjetasDinamicas, nombreDeTarjeta, TARJETAS_ESTATICAS } from '../../web/casino/worldbox-tarjetas.js';

// Una partida de bots corta, con la forma de lo que escribe correr-llanura.js: la militar gana por puntaje; una accion rechazada; una intervencion omitida.
const resumen = (id, poblacion) => ({ id, especie: id === 'f1' ? 'orc' : 'human', vivo: true, poblacion, ciudades: 1, territorio: 17, ejercito: 23, edificios: 118, reinos_vivos: 1 });
const eventos = [
  { tipo: 'inicio', timestamp: undefined, participantes: [{ id: 'f1', modelo: 'bot-llanura-militar', raza: 'orc' }, { id: 'f2', modelo: 'bot-llanura-economico', raza: 'human' }],
    config: { semilla: 7, rules_version: 'llanura-1.0', partida: { anioMuro: 60, anioLimite: 90 }, calendario: [{ tipo: 'eleccion', anio: 1 }, { tipo: 'intervencion', fase: 'desarrollo', indice: 1, de: 2, anio: 20 }, { tipo: 'intervencion', fase: 'desarrollo', indice: 2, de: 2, anio: 40 }, { tipo: 'muro', anio: 60 }, { tipo: 'intervencion', fase: 'guerra', indice: 1, de: 1, anio: 61 }] } },
  { tipo: 'eleccion', elecciones: { f1: { raza: 'orc', mineral: 'mineral_mythril', bioma: 'biome_grass' }, f2: { raza: 'human', mineral: 'mineral_gold', bioma: 'biome_grass' } } },
  { tipo: 'anio', anio: 20, civilizaciones: [resumen('f1', 27), resumen('f2', 30)], puntos: { f1: 50, f2: 50 } },
  { tipo: 'intervencion', llamada: 2, participant_id: 'f1', fase: 'desarrollo', anio: 20, acciones: [{ action: 'crear_unidades', parameters: { cantidad: 5 } }, { action: 'donar_recursos', parameters: { recurso: 'wood', cantidad: 10 } }], ejecuciones: [{ resultado: 'ejecutada', codigo: 'ok' }, { resultado: 'rechazada', codigo: 'sin_almacen' }] },
  { tipo: 'intervencion', llamada: 2, participant_id: 'f2', fase: 'desarrollo', anio: 20, acciones: [{ action: 'esperar', parameters: {} }], ejecuciones: [{ resultado: 'sin_efecto', codigo: 'esperar' }] },
  { tipo: 'intervencion_omitida', llamada: 3, fase: 'desarrollo', indice: 2, motivo: 'partida_decidida', anio: 40 },
  { tipo: 'intervencion', llamada: 4, participant_id: 'f1', fase: 'guerra', anio: 61, acciones: [{ action: 'maldecir', parameters: { objetivo: 'f2', gotas: 3 } }], ejecuciones: [{ resultado: 'ejecutada', codigo: 'ok' }] },
  { tipo: 'fin', razon: 'limite_anios', anio: 90, completo: true, ganador: 'f1', anio_caida_muro: 60, puntos: { f1: 63.2, f2: 36.8 },
    clasificacion: [{ id: 'f1', puesto: 1, puntos: 63.2, estado: 'viva' }, { id: 'f2', puesto: 2, puntos: 36.8, estado: 'viva' }], eliminaciones: [], snapshot: [resumen('f1', 131), resumen('f2', 63)] },
];
const linea = { eventos: [
  { i: 0, anio: 1, t_real_s: null, previo: true, tipo: 'fundacion', importancia: 'alta', descripcion: 'Se funda el mundo' },
  { i: 1, anio: 1, t_real_s: 16, tipo: 'llamada', importancia: 'alta', modelo: 'f1', llamada: 1, descripcion: 'x', frase: 'Quiero el ejército.' },
  { i: 2, anio: 1, t_real_s: 16, tipo: 'llamada', importancia: 'alta', modelo: 'f2', llamada: 1, descripcion: 'x', frase: 'Quiero el oro.' },
  { i: 3, anio: 20, t_real_s: 40, tipo: 'llamada', importancia: 'alta', modelo: 'f1', llamada: 2, descripcion: 'x', frase: 'Más soldados.' },
  { i: 4, anio: 60, t_real_s: 80, tipo: 'muro_cae', importancia: 'alta', descripcion: 'Cae el muro de montaña' },
  { i: 5, anio: 60, t_real_s: 80, tipo: 'guerra', importancia: 'alta', descripcion: 'Empieza la guerra entre f1 y f2' },
  { i: 6, anio: 70, t_real_s: 100, tipo: 'ciudad_conquistada', importancia: 'alta', descripcion: 'f1 conquista una ciudad de f2' },
  { i: 7, anio: 90, t_real_s: 130, tipo: 'fin', importancia: 'alta', descripcion: 'Gana f1' },
] };
const partida = modeloDePartida({ eventos, linea });

test('el modelo de la partida: nombres de modelo, elecciones con nombre de catalogo, razones por llamada', () => {
  assert.deepEqual(partida.participantes.map((p) => p.nombre), ['Bot Llanura Militar', 'Bot Llanura Economico']);
  assert.deepEqual(partida.participantes[0].eleccion, { raza: 'Orco', mineral: 'Mythril', bioma: 'Pastizal' });
  assert.equal(partida.participantes[0].razon, 'Quiero el ejército.');
  assert.equal(partida.semilla, 7);
  assert.equal(partida.anioMuro, 60);
});

test('las intervenciones salen en orden con su indice por fase y los lados en el orden de los participantes', () => {
  assert.deepEqual(partida.intervenciones.map((h) => [h.orden, h.fase, h.indice, h.de, h.anio]), [[1, 'desarrollo', 1, 2, 20], [2, 'guerra', 1, 1, 61]]);
  assert.deepEqual(partida.intervenciones[0].lados.map((l) => l.nombre), ['Bot Llanura Militar', 'Bot Llanura Economico']);
  assert.equal(partida.intervenciones[0].lados[0].razon, 'Más soldados.');
  assert.equal(partida.omitidas.length, 1);
});

test('acciones: texto en espanol, rechazada y sin efecto marcadas', () => {
  assert.equal(textoDeAccion({ action: 'donar_recursos', parameters: { recurso: 'common_metals', cantidad: 4 } }), 'Dona 4 de metales comunes');
  const [a, b] = partida.intervenciones[0].lados[0].acciones;
  assert.equal(a.rechazada, false);
  assert.equal(b.rechazada, true);
  assert.match(b.nota, /sin_almacen/);
  assert.equal(accionesConResultado([{ action: 'bendecir', parameters: { gotas: 2 } }], [{ resultado: 'sin_efecto', codigo: 'x' }])[0].nota, 'Sin efecto (x)');
  assert.equal(accionesConResultado([{ action: 'esperar', parameters: {} }], [{ resultado: 'sin_efecto', codigo: 'esperar' }])[0].nota, '');
});

test('el resultado: ganador con su nombre, motivo y filas con cifras', () => {
  const r = partida.resultado;
  assert.equal(r.ganador, 'Bot Llanura Militar');
  assert.match(r.motivo, /año 90/);
  assert.equal(r.filas.length, 2);
  assert.match(r.filas[0].detalle, /Población 131/);
  assert.equal(r.filas[0].estado, 'Viva al final');
});

test('una civilizacion eliminada sale con su ano y su causa', () => {
  const con = modeloDePartida({ eventos: eventos.map((e) => (e.tipo === 'fin' ? { ...e, razon: 'eliminacion', eliminaciones: [{ id: 'f2', anio: 75, causa: 'guerra', puesto: 2 }] } : e)), linea });
  assert.equal(con.resultado.filas[1].puntos, 'Eliminada');
  assert.match(con.resultado.filas[1].estado, /Año 75: cayó en la guerra/);
  assert.match(con.resultado.motivo, /Solo quedó una civilización viva/);
});

test('la causa de la eliminacion sale del evento civilizacion_eliminada; sin causa no se escribe «undefined»', () => {
  const sinCausa = modeloDePartida({ eventos: eventos.map((e) => (e.tipo === 'fin' ? { ...e, razon: 'eliminacion', eliminaciones: [{ id: 'f2', anio: 75, puesto: 2 }] } : e)), linea });
  assert.equal(sinCausa.resultado.filas[1].estado, 'Eliminada en el año 75');
  const conEvento = modeloDePartida({ eventos: [...eventos.map((e) => (e.tipo === 'fin' ? { ...e, razon: 'eliminacion', eliminaciones: [{ id: 'f2', anio: 75, puesto: 2 }] } : e)), { tipo: 'civilizacion_eliminada', id: 'f2', anio: 75, causa: 'guerra' }], linea });
  assert.equal(conEvento.resultado.filas[1].estado, 'Año 75: cayó en la guerra');
  for (const m of [sinCausa, conEvento]) assert.doesNotMatch(JSON.stringify(m.resultado), /undefined/);
});

test('gancho: el resultado se revela, la guerra avanzada sugiere, el resto es seguro', () => {
  assert.equal(clasificarGancho({ tipo: 'fin', descripcion: 'Gana X' }), 'revela');
  assert.equal(clasificarGancho({ tipo: 'eliminacion', descripcion: 'X queda eliminada' }), 'revela');
  assert.equal(clasificarGancho({ tipo: 'ciudad_conquistada' }), 'sugiere');
  assert.equal(clasificarGancho({ tipo: 'muro_cae' }), 'seguro');
  assert.equal(clasificarGancho({ tipo: 'llamada', descripcion: 'x' }), 'seguro');
});

test('los hitos del video suman el desfase, no cuentan lo previo y ponen la tarjeta de cada llamada', () => {
  const h = hitosDeVideo(partida, linea, { desfase: 3 });
  assert.equal(h[0].hito, 'Elecciones iniciales');
  assert.equal(h[0].t, 19);
  assert.equal(h[0].tarjeta, 'elecciones');
  assert.equal(h.filter((x) => x.hito === 'Elecciones iniciales').length, 1, 'una fila por llamada, no por modelo');
  assert.equal(h.find((x) => x.tarjeta === 'intervencion-1').t, 43);
  assert.equal(h.at(-1).tarjeta, 'resultado');
  assert.ok(!h.some((x) => /Se funda el mundo/.test(x.hito)), 'lo previo (sin t_real_s) no entra');
});

test('un mismo evento repetido en el mismo instante sale en una sola fila con ×N', () => {
  const rep = { ...linea, eventos: [...linea.eventos, ...[8, 9, 10].map((i) => ({ i, anio: 70, t_real_s: 110, tipo: 'reino_partido', importancia: 'media', descripcion: 'Nace un reino nuevo dentro de f2' }))] };
  const filas = hitosDeVideo(partida, rep).filter((x) => /Nace un reino/.test(x.hito));
  assert.equal(filas.length, 1);
  assert.match(filas[0].hito, /\(×3\)/);
});

test('los candidatos de gancho son solo seguros y van separados al menos 10 s', () => {
  const c = candidatosDeGancho(hitosDeVideo(partida, linea));
  assert.ok(c.length >= 2);
  for (let i = 1; i < c.length; i++) assert.ok(c[i].t - c[i - 1].t >= 10);
  assert.ok(c.every((x) => !/conquista|Gana/.test(x.hito)));
  assert.equal(mmss(75.4), '1:15');
  assert.equal(mmss(null), '—');
});

test('la guia marca lo que revela y no deja ids «f1» en el texto', () => {
  const g = guiaDeCortes(partida, linea, { desfase: 3 });
  assert.match(g, /REVELA el resultado/);
  assert.match(g, /puede sugerir quién va ganando/);
  assert.match(g, /desfase de 3 s/);
  assert.match(g, /Empieza la guerra entre Bot Llanura Militar y Bot Llanura Economico/);
  assert.doesNotMatch(g, /\bf[12]\b/);
  assert.equal(conNombres('f1 y f2', partida), 'Bot Llanura Militar y Bot Llanura Economico');
});

test('la hoja de narracion usa los anos de ESTA partida, cifras reales y nunca «jugador N» ni «f1»', () => {
  const h = hojaDeNarracion(partida, modeloTarjetasEstaticas());
  assert.match(h, /años 20 y, en guerra, 61/);
  assert.match(h, /población 27/);
  assert.match(h, /Quiero el ejército/);
  assert.match(h, /Se omitió la intervención 2 de desarrollo/);
  assert.ok(h.indexOf('## Cae el muro') < h.indexOf('## Intervención 1 de guerra'), 'el muro cae antes de la primera intervención de guerra');
  assert.equal(h.match(/## Cae el muro/g).length, 1);
  assert.doesNotMatch(h, /jugador\s*\d/i);
  assert.doesNotMatch(h, /\bf[12]\b/);
});

test('las tarjetas dinamicas se dibujan en los dos formatos, escapan el texto y piden una intervencion que exista', () => {
  const modelo = { ...modeloTarjetasEstaticas(), partida };
  assert.deepEqual(tarjetasDinamicas(partida), ['elecciones', 'intervencion-1', 'intervencion-2', 'resultado']);
  for (const id of tarjetasDinamicas(partida)) for (const f of ['16x9', '9x16']) {
    const html = htmlDeTarjeta(modelo, id, f);
    assert.match(html, /Bot Llanura Militar/, id);
    assert.doesNotMatch(html, /jugador\s*\d/i, id);
  }
  const raro = { ...modelo, partida: { ...partida, participantes: partida.participantes.map((p, i) => (i ? p : { ...p, razon: '<img src=x>' })) } };
  assert.match(htmlDeTarjeta(raro, 'elecciones', '16x9'), /&lt;img src=x&gt;/);
  assert.throws(() => htmlDeTarjeta(modelo, 'intervencion-9', '16x9'), /tarjeta desconocida/);
  assert.throws(() => htmlDeTarjeta(modeloTarjetasEstaticas(), 'elecciones', '16x9'), /tarjeta desconocida/, 'sin partida no hay tarjetas dinamicas');
  assert.equal(nombreDeTarjeta({ id: 'elecciones', formato: '9x16', orden: TARJETAS_ESTATICAS.length + 1 }), '08-elecciones_9x16.png');
  assert.equal(nombreDeTarjeta({ id: 'mapa', formato: '16x9' }), '02-mapa_16x9.png');
});

test('con navegador: la tarjeta vertical mas cargada (3 acciones, una rechazada, razonamientos de 240 caracteres) cabe en la zona segura', { skip: !buscarChrome() && 'sin Chrome ni Edge', timeout: 120000 }, async () => {
  const largo = 'Elijo los orcos porque su ejército crece rápido y el mythril refuerza a los pocos soldados que tendré; el bioma de pastizal me asegura comida y paso normal, así que puedo concentrar los puntos de las intervenciones en defender el muro.'.slice(0, 240);
  const cargada = { ...partida,
    participantes: partida.participantes.map((p) => ({ ...p, razon: largo })),
    intervenciones: partida.intervenciones.map((h) => ({ ...h, lados: h.lados.map((l) => ({ ...l, razon: largo, acciones: [...l.acciones, { texto: 'Dona 10 de metales comunes', rechazada: true, nota: 'El motor la rechazó (sin_almacen)' }, { texto: 'Bendice a los suyos (3 gotas)', rechazada: false, nota: '' }].slice(0, 3) })) })) };
  const carpeta = mkdtempSync(join(tmpdir(), 'guia-prueba-'));
  const servidor = await servirWeb(undefined, { '/datos-tarjetas.json': { tipo: 'application/json; charset=utf-8', contenido: JSON.stringify({ ...modeloTarjetasEstaticas(), partida: cargada }) } });
  try {
    for (const id of ['elecciones', 'intervencion-1']) await renderizarTarjeta({ id, formato: '9x16', servidor, destino: join(carpeta, `${id}.png`) });
  } finally { await servidor.cerrar(); rmSync(carpeta, { recursive: true, force: true }); }
});

// ---- auditoria de aislamiento: nada ajeno (desastres, rebeliones, fauna) debe poder eliminar a una civilizacion antes de la guerra ----
const leyesOk = [['world_law_rebellions', false], ['world_law_disasters_nature', false], ['world_law_disasters_other', false], ['world_law_animals_spawn', false]].map(([ley, valor]) => ({ ley, valor, aplicada: true }));
const conInicio = (extra = {}) => [{ ...eventos[0], escenario: { era: { preparacion: { leyes: leyesOk, fauna_eliminada: 5 }, ...extra } } }, ...eventos.slice(1)];

test('auditoria: las cuatro leyes apagadas y aplicadas y nadie cae antes de la guerra -> correcto', () => {
  const a = auditoriaDeAislamiento(conInicio());
  assert.equal(a.ok, true);
  assert.equal(a.fauna_eliminada, 5);
  assert.deepEqual(a.eliminadasAntesDeLaGuerra, []);
  assert.match(textoDeAuditoria(a), /Aislamiento correcto/);
});

test('auditoria: una ley que la partida no fijo (p. ej. la aparicion de animales) o aplicada a medias es un fallo', () => {
  const sinAnimales = conInicio(); sinAnimales[0].escenario.era.preparacion.leyes = leyesOk.filter((l) => l.ley !== 'world_law_animals_spawn');
  const a = auditoriaDeAislamiento(sinAnimales);
  assert.equal(a.ok, false);
  assert.match(a.filas.find((f) => f.ley === 'world_law_animals_spawn').estado, /NO SE APLICO/);
  const mal = conInicio(); mal[0].escenario.era.preparacion.leyes = leyesOk.map((l) => (l.ley === 'world_law_disasters_nature' ? { ...l, aplicada: false } : l));
  assert.match(auditoriaDeAislamiento(mal).filas.find((f) => f.ley === 'world_law_disasters_nature').estado, /FALLA/);
});

test('auditoria: una civilizacion eliminada antes de la guerra se marca (por causa o por ser anterior al muro)', () => {
  const e = [...conInicio(), { tipo: 'civilizacion_eliminada', id: 'f2', anio: 13, causa: 'antes_de_la_guerra' }];
  const a = auditoriaDeAislamiento(e);
  assert.equal(a.ok, false);
  assert.deepEqual(a.eliminadasAntesDeLaGuerra, [{ id: 'f2', anio: 13 }]);
  assert.match(textoDeAuditoria(a), /ANTES de la guerra/);
  const enGuerra = auditoriaDeAislamiento([...conInicio(), { tipo: 'civilizacion_eliminada', id: 'f2', anio: 75, causa: 'guerra' }]);
  assert.equal(enGuerra.ok, true);
});
test('auditoria: suma los animales silvestres retirados durante la partida (evento fauna_retirada de la linea de tiempo)', () => {
  const l = { eventos: [{ tipo: 'fauna_retirada', cantidad: 2 }, { tipo: 'muro_cae' }, { tipo: 'fauna_retirada', cantidad: 3 }] };
  assert.equal(auditoriaDeAislamiento(conInicio(), l).fauna_retirada_durante, 5);
  assert.equal(auditoriaDeAislamiento(conInicio(), { eventos: [] }).fauna_retirada_durante, 0);
  assert.equal(auditoriaDeAislamiento(conInicio()).fauna_retirada_durante, null, 'sin linea no hay dato');
  assert.match(textoDeAuditoria(auditoriaDeAislamiento(conInicio(), l)), /retirados durante la partida: 5/);
});

test('auditoria: desglosa los animales retirados por tipo (para saber CUALES aparecen)', () => {
  const l = { eventos: [{ tipo: 'fauna_retirada', cantidad: 4, tipos: 'fox=3;raccoon=1' }, { tipo: 'fauna_retirada', cantidad: 2, tipos: 'fox=2' }] };
  const a = auditoriaDeAislamiento(conInicio(), l);
  assert.deepEqual(a.fauna_por_tipo, { fox: 5, raccoon: 1 });
  assert.match(textoDeAuditoria(a), /por tipo: fox 5, raccoon 1/);
});
