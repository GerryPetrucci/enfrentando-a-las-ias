// Tarjetas del video de Stellaris · Los Decretos: salen del eventos.jsonl de la partida (recorte de un ensayo real en stellaris-tarjetas-muestra.jsonl), del grafo de la arena
// y de los nombres oficiales del juego; caben en la zona segura y no leen «jugador N».
//
//   node --test src/pruebas/stellaris-tarjetas.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  modeloTarjetasStellaris, leerEventos, etiquetaDeModelo, cargarOficiales, leerOficialesDelJuego, clavesOficiales, CARPETA_JUEGO,
  stellarisAbierto, generarTarjetas, RUTA_OFICIALES,
} from '../../herramientas/stellaris-tarjetas.mjs';
import { buscarChrome } from '../../herramientas/capturar-escena.mjs';
import { tarjetasDe, htmlDeTarjeta, svgMapa, nombreDeTarjeta, direccionDeTarjeta, medidasDeTarjeta, FORMATOS_TARJETA, entero } from '../../web/casino/stellaris-tarjetas.js';
import { STELLARIS_ASIENTOS } from '../../web/paleta.js';
import { eventosMuestra, modeloMuestra, modeloPeorCaso } from './ayudas-stellaris-tarjetas.js';

// Los nombres oficiales son texto del juego y no se versionan: en una copia que no los haya generado se omiten las pruebas que los usan.
const sinNombres = !existsSync(RUTA_OFICIALES) && 'faltan los nombres oficiales (node herramientas/stellaris-tarjetas.mjs --actualizar-oficiales)';
const m = sinNombres ? null : modeloMuestra();

test('el modelo sale de la partida: semilla, imperios con nombres oficiales y colores fijos por asiento', { skip: sinNombres }, () => {
  assert.equal(m.reglas.semilla, 2611);
  assert.equal(m.reglas.rules_version, 'decretos-1.0');
  assert.deepEqual(m.asientos.map((a) => a.modelo), ['chat-a', 'chat-b', 'chat-c']);
  assert.deepEqual(m.asientos.map((a) => a.colorNombre), ['Rojo', 'Azul', 'Verde']);
  assert.deepEqual(m.asientos.map((a) => a.color), [1, 2, 3].map((n) => STELLARIS_ASIENTOS[n].color));
  const [a1, a2, a3] = m.asientos.map((a) => a.imperio);
  assert.equal(a1.nombre, 'Liga Sabia');
  assert.deepEqual(a1.eticas, ['Materialista fanático', 'Xenófilo']);
  assert.equal(a1.autoridad, 'Oligárquico');
  assert.deepEqual(a1.civicos, ['Tecnocracia', 'Meritocracia']);
  assert.equal(a1.clase, 'Mamífero');
  assert.deepEqual(a1.rasgos, ['Aprenden Rápido', 'Tradicional']);
  assert.deepEqual(a2.civicos, ['Cultura guerrera', 'Gremios de minería']);
  assert.equal(a3.autoridad, 'Democrático');
  assert.deepEqual(a3.civicos, ['Fundación idealista', 'Ecologista']);
});

test('las cuatro ventanas: decretos con nombre oficial y su estado, discurso y marcador del volcado de la ventana', { skip: sinNombres }, () => {
  assert.deepEqual(m.ventanas.map((v) => [v.id, v.anio, v.fechaFoto]), [['V2', 2205, '2205.01.01'], ['V3', 2230, '2230.01.01'], ['V4', 2255, '2255.01.01'], ['V5', 2280, '2280.01.01']]);
  const v2 = m.ventanas[0].lados[0];
  assert.deepEqual(v2.decretos.map((d) => [d.nombre, d.estado]), [['Exploradores eruditos', 'aplicada'], ['Subsidios de investigación', 'aplicada'], ['Economía militarizada', 'aplicada']]);
  assert.equal(v2.discurso, 'Decision de prueba V2');
  assert.equal(v2.marcador.colonias, 1);
  const v3 = m.ventanas[1];
  const guerra = v3.lados[1].decretos.find((d) => d.accion === 'declarar_guerra');
  assert.deepEqual([guerra.nombre, guerra.objetivo, guerra.estado, guerra.familia], ['Declarar la guerra', 1, 'aplicada', 'diplomacia']);
  assert.equal(v3.lados[2].decretos.find((d) => d.accion === 'firmar_paz').nombre, 'Firmar la paz');
  assert.equal(v3.lados[0].marcador.colonias, 7, 'colonias de 2230.1.1, no de otro año');
  assert.equal(m.ventanas[3].lados[2].decretos[2].nombre, 'Guerras defensivas');
});

test('el resultado: clasificacion por puesto con victory_score, poderes y colonias del ultimo volcado', { skip: sinNombres }, () => {
  assert.deepEqual(m.resultado.filas.map((f) => [f.puesto, f.modelo, f.nombre, Math.round(f.puntos)]), [[1, 'chat-a', 'Liga Sabia', 5525], [2, 'chat-c', 'Union Serena', 5368], [3, 'chat-b', 'Corona Estelar', 2669]]);
  assert.equal(m.resultado.filas[0].colonias, 18);
  assert.equal(Math.round(m.resultado.filas[0].militar), 4097);
  assert.ok(m.resultado.filas.every((f) => !f.eliminado));
});

test('la puntuacion y los nombres de los decretos son los del juego', { skip: sinNombres }, () => {
  assert.deepEqual(m.puntuacion.map((p) => [p.nombre, p.valor]), [['Poder económico', 1], ['Poder tecnológico', 0.25], ['Poder militar', 0], ['Población', 0.02], ['Colonia', 50], ['Sistema controlado', 10]]);
  const f = Object.fromEntries(m.decretos.familias.map((x) => [x.id, x]));
  assert.equal(f.postura.opciones.length, 6);
  assert.ok(f.postura.opciones.includes('Imperialistas hegemónicos'));
  assert.deepEqual(f.politica.opciones, ['Economía civil', 'Economía mixta', 'Economía militarizada', 'Guerras sin restricción', 'Guerras de liberación', 'Guerras defensivas']);
  assert.equal(f.edicto.opciones.length, 8);
  assert.ok(f.edicto.opciones.includes('Supremacía de la flota'));
  assert.match(f.diplomacia.nota, /Conquista, desde 2230/);
  assert.deepEqual(m.decretos.calendario.map((h) => h.anio), [2200, 2205, 2230, 2255, 2280, 2300]);
});

test('una clave sin traduccion se muestra como tal, nunca se inventa', { skip: sinNombres }, () => {
  const of = structuredClone(cargarOficiales());
  delete of.nombres.civic_technocracy;
  delete of.nombres.personality_erudite_explorers;
  const x = modeloTarjetasStellaris({ eventos: eventosMuestra(), oficiales: of });
  assert.equal(x.asientos[0].imperio.civicos[0], '(sin traducción: civic_technocracy)');
  assert.equal(x.ventanas[0].lados[0].decretos[0].nombre, '(sin traducción: personality_erudite_explorers)');
});

test('--modelos pone las etiquetas por asiento; las etiquetas del eventos.jsonl se limpian', { skip: sinNombres }, () => {
  const x = modeloMuestra({ modelos: ['Claude', 'GPT', 'Gemini'] });
  assert.deepEqual(x.asientos.map((a) => a.modelo), ['Claude', 'GPT', 'Gemini']);
  assert.equal(x.resultado.filas[1].modelo, 'Gemini');
  assert.throws(() => modeloMuestra({ modelos: ['Claude', 'GPT'] }), /3 etiquetas/);
  assert.equal(etiquetaDeModelo('modelo:chat-a'), 'chat-a');
  assert.equal(etiquetaDeModelo('bot:pacifista'), 'Bot pacifista');
  assert.equal(etiquetaDeModelo('modelo:gemini'), 'Gemini');
});

test('estados: no aplicada, sin confirmar (sin orden_aplicada) y asiento eliminado antes de una ventana', { skip: sinNombres }, () => {
  const ev = eventosMuestra().filter((e) => !(e.tipo === 'orden_aplicada' && e.ventana === 'V2' && e.asiento === 1 && e.orden.accion === 'edicto'));
  for (const e of ev) if (e.tipo === 'orden_aplicada' && e.ventana === 'V2' && e.asiento === 1 && e.orden.accion === 'politica') e.resultado = { resultado: 'no_aplicada', confirmada: true };
  const primeraV4 = ev.find((e) => e.tipo === 'decision' && e.ventana === 'V4').secuencia;
  const conBaja = ev.filter((e) => !(e.tipo === 'decision' && e.ventana !== 'V2' && e.ventana !== 'V3' && e.asiento === 2));
  conBaja.push({ secuencia: primeraV4 - 1, tipo: 'eliminacion', asiento: 2, fecha: '2251.3.1' });
  const x = modeloTarjetasStellaris({ eventos: conBaja.sort((a, b) => a.secuencia - b.secuencia) });
  assert.deepEqual(x.ventanas[0].lados[0].decretos.map((d) => d.estado), ['aplicada', 'sin_confirmar', 'no_aplicada']);
  assert.deepEqual([x.ventanas[2].lados[1].eliminado, x.ventanas[2].lados[1].fecha_eliminacion], [true, '2251.03.01']);
  const html = htmlDeTarjeta(x, 'ventana-4', '9x16');
  assert.match(html, /Eliminado el 2251\.03\.01/);
  assert.match(htmlDeTarjeta(x, 'ventana-2', '16x9'), /no aplicado/);
  assert.match(htmlDeTarjeta(x, 'ventana-2', '16x9'), /sin confirmar/);
});

test('una partida a medias: solo las ventanas jugadas y sin tarjeta de resultado; una linea rota se salta', { skip: sinNombres }, () => {
  const ev = eventosMuestra();
  const corte = ev.find((e) => e.tipo === 'decision' && e.ventana === 'V4').secuencia;
  const dir = mkdtempSync(join(tmpdir(), 'stellaris-tarjetas-'));
  try {
    const ruta = join(dir, 'eventos.jsonl');
    writeFileSync(ruta, `${ev.filter((e) => e.secuencia < corte).map((e) => JSON.stringify(e)).join('\n')}\n{"secuencia":99999,"tipo":"volc`);
    const x = modeloTarjetasStellaris({ eventos: leerEventos(ruta) });
    assert.deepEqual(x.ventanas.map((v) => v.id), ['V2', 'V3']);
    assert.equal(x.resultado, null);
    assert.deepEqual(tarjetasDe(x), ['portada', 'ganar', 'decretos', 'imperio-1', 'imperio-2', 'imperio-3', 'ventana-2', 'ventana-3', 'cierre']);
    assert.throws(() => htmlDeTarjeta(x, 'resultado', '16x9'), /tarjeta desconocida/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.throws(() => modeloTarjetasStellaris({ eventos: [] }), /vacío/);
  assert.throws(() => modeloTarjetasStellaris({ eventos: [{ tipo: 'volcado' }] }), /inicio/);
});

test('cada tarjeta se dibuja en los dos formatos, con marca, aviso y modelos, sin «jugador N»; el texto se escapa', { skip: sinNombres }, () => {
  assert.deepEqual(tarjetasDe(m), ['portada', 'ganar', 'decretos', 'imperio-1', 'imperio-2', 'imperio-3', 'ventana-2', 'ventana-3', 'ventana-4', 'ventana-5', 'resultado', 'cierre']);
  for (const id of tarjetasDe(m)) for (const formato of FORMATOS_TARJETA) {
    const html = htmlDeTarjeta(m, id, formato);
    assert.match(html, /Enfrentando a las IAs/, `${id} ${formato}`);
    assert.match(html, /Contenido generado por IA/, `${id} ${formato}`);
    assert.doesNotMatch(html, /jugador\s*\d/i, `${id} ${formato}`);
    assert.doesNotMatch(html, /undefined|NaN|\[object/, `${id} ${formato}`);
  }
  assert.match(htmlDeTarjeta(m, 'resultado', '16x9'), /Gana chat-a/);
  assert.match(htmlDeTarjeta(m, 'resultado', '16x9'), /5 525/);
  assert.match(htmlDeTarjeta(m, 'ganar', '9x16'), /0,25/);
  assert.match(htmlDeTarjeta(m, 'cierre', '9x16'), /gerrypetrucci\.github\.io\/enfrentando-a-las-ias/);
  const raro = structuredClone(m);
  raro.ventanas[0].lados[0].discurso = '<script>alert(1)</script>';
  raro.asientos[0].imperio.nombre = '<b>Liga</b>';
  assert.match(htmlDeTarjeta(raro, 'ventana-2', '16x9'), /&lt;script&gt;/);
  assert.match(htmlDeTarjeta(raro, 'imperio-1', '16x9'), /&lt;b&gt;Liga&lt;\/b&gt;/);
  assert.throws(() => htmlDeTarjeta(m, 'nada', '16x9'), /tarjeta desconocida/);
  assert.throws(() => htmlDeTarjeta(m, 'portada', '4x5'), /formato desconocido/);
});

test('el mapa SVG sale del grafo real: 48 sistemas, 75 hiperlíneas y 3 natales con su color', { skip: sinNombres }, () => {
  assert.equal(m.mapa.sistemas.length, 48);
  assert.equal(m.mapa.hiperlineas.length, 75);
  const svg = svgMapa(m);
  assert.equal((svg.match(/<line /g) ?? []).length, 75);
  assert.equal((svg.match(/class="st-natal/g) ?? []).length, 3);
  assert.match(svg, new RegExp(STELLARIS_ASIENTOS[2].color));
  assert.equal((svgMapa(m, { resaltar: 2 }).match(/st-natal st-tenue/g) ?? []).length, 2);
});

test('numeros, nombre de archivo y direccion', () => {
  assert.equal(entero(19637.4), '19 637');
  assert.equal(entero(null), '—');
  assert.equal(nombreDeTarjeta({ id: 'ventana-2', formato: '9x16', orden: 7 }), '07-ventana-2_9x16.png');
  assert.equal(direccionDeTarjeta({ id: 'imperio-1', formato: '16x9' }), 'stellaris-tarjetas.html?tarjeta=imperio-1&formato=16x9');
  assert.deepEqual([medidasDeTarjeta('9x16').ancho, medidasDeTarjeta('9x16').alto, medidasDeTarjeta('9x16').zona.y], [1080, 1920, 285]);
});

test('la instantanea de nombres oficiales coincide con el juego instalado', { skip: sinNombres || (!existsSync(join(CARPETA_JUEGO, 'localisation', 'spanish')) && 'Stellaris no está instalado en esta máquina') }, () => {
  const vivo = leerOficialesDelJuego(), guardado = cargarOficiales();
  assert.deepEqual(vivo.nombres, guardado.nombres, 'el juego cambió: corre node herramientas/stellaris-tarjetas.mjs --actualizar-oficiales');
  assert.deepEqual(vivo.puntuacion, guardado.puntuacion);
  assert.deepEqual(clavesOficiales().filter((k) => !guardado.nombres[k]), [], 'toda clave de los catálogos tiene nombre oficial');
});

// Con navegador: el peor caso (textos al limite de las reglas) en las tarjetas mas cargadas. La herramienta comprueba las demas cada vez que se corre (falla si algo sale de la zona).
const sinNavegador = sinNombres ? sinNombres : !buscarChrome() ? 'sin Chrome ni Edge' : stellarisAbierto() ? 'Stellaris está abierto: el navegador sin cabeza compite por la GPU con el juego (se omite para no interferir)' : false;
test('con navegador: las tarjetas mas cargadas del peor caso salen del tamaño exacto y con NADA fuera de la zona segura', { skip: sinNavegador, timeout: 300000 }, async () => {
  const carpeta = mkdtempSync(join(tmpdir(), 'stellaris-tarjetas-png-'));
  try {
    const r = await generarTarjetas({ modelo: modeloPeorCaso(), salida: carpeta, tarjetas: ['decretos', 'imperio-1', 'ventana-3', 'resultado'] });
    assert.deepEqual(r.fallos, []);
    assert.equal(r.hechas.length, 8);
    for (const h of r.hechas) assert.equal(h.ancho, medidasDeTarjeta(h.formato).ancho);
  } finally { rmSync(carpeta, { recursive: true, force: true }); }
});
