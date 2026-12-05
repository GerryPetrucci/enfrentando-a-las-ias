import test from 'node:test';
import assert from 'node:assert/strict';
import { leerRespuesta, esRespuestaDecretos, esRespuestaDiseno } from '../../stellaris/respuesta.js';
import { validarRespuestaVentana } from '../../stellaris/reglas-decretos.js';
import { resolverDiseno, DISENO_POR_OMISION } from '../../stellaris/diseno-imperio.js';

const filas = () => [1, 2, 3].map(asiento => ({ asiento, planetas: 2, guerra: [], tregua: [] }));
const contexto = { ventana: 'V3', asiento: 1, estado: { filas: filas() } };
const decretos = { decretos: [{ accion: 'postura', tipo: 'ciencia' }], discurso: 'Vamos por la ciencia' };
const json = JSON.stringify(decretos);

test('lee el objeto en un bloque ```json, con BOM, con texto alrededor y con CRLF', () => {
  const variantes = [
    json,
    '```json\n' + json + '\n```',
    '```\r\n' + json + '\r\n```\r\n',
    '﻿' + json,
    '﻿```json\n' + json + '\n```',
    'Aquí está mi respuesta:\n```json\n' + json + '\n```\nEspero que sirva.',
    '​' + json + '​',
  ];
  for (const v of variantes) {
    const r = leerRespuesta(v, esRespuestaDecretos);
    assert.equal(r.ok, true, JSON.stringify(v));
    assert.deepEqual(r.valor, decretos);
  }
  // Lo ignorado se avisa para poder auditarlo.
  assert.ok(leerRespuesta('Hola\n```json\n' + json + '\n```', esRespuestaDecretos).avisos.some(a => /fuera del JSON/.test(a)));
});

test('tolera comillas tipográficas, comentarios y comas finales y lo avisa', () => {
  const r = leerRespuesta('{ “decretos”: [ {"accion":"postura","tipo":"ciencia"}, ], // nota\n "discurso": "ok", }', esRespuestaDecretos);
  assert.equal(r.ok, true);
  assert.equal(r.valor.decretos[0].tipo, 'ciencia');
  assert.equal(r.avisos.length, 3);
});

test('las comillas y llaves DENTRO de una cadena no confunden la lectura', () => {
  const r = leerRespuesta('```json\n{"decretos":[],"discurso":"abro { y cierro } y \\"cito\\""}\n```', esRespuestaDecretos);
  assert.equal(r.ok, true);
  assert.equal(r.valor.discurso, 'abro { y cierro } y "cito"');
});

test('un JSON cortado, un archivo vacío y un texto sin llaves se rechazan con motivo', () => {
  assert.deepEqual(leerRespuesta('{"decretos":[{"accion":"postura"', esRespuestaDecretos), { ok: false, mensaje: 'JSON ilegible o cortado' });
  assert.equal(leerRespuesta('  \n', esRespuestaDecretos).mensaje, 'archivo vacío');
  assert.equal(leerRespuesta('Prefiero no jugar', esRespuestaDecretos).mensaje, 'sin JSON');
  assert.equal(leerRespuesta(undefined).ok, false);
});

test('con varios objetos se usa el último que parece respuesta; el interior de un objeto no cuenta aparte', () => {
  const r = leerRespuesta('{"otro":1}\n{"decretos":[],"discurso":"a"}\n{"decretos":[],"discurso":"b"}', esRespuestaDecretos);
  assert.equal(r.valor.discurso, 'b');
  assert.ok(r.avisos.some(a => /3 objetos/.test(a)));
  const d = leerRespuesta('```json\n' + JSON.stringify(DISENO_POR_OMISION) + '\n```', esRespuestaDiseno);
  assert.equal(d.valor.nombre, DISENO_POR_OMISION.nombre);
});

test('el validador de decretos y el de diseño aceptan respuestas con valla y BOM (hallazgo S4-B1)', () => {
  const r = validarRespuestaVentana('﻿```json\n' + json + '\n```', contexto);
  assert.deepEqual(r.errores, []);
  assert.deepEqual(r.aceptados, decretos.decretos);
  assert.equal(r.discurso, decretos.discurso);
  const d = resolverDiseno(['﻿```json\n' + JSON.stringify(DISENO_POR_OMISION) + '\n```']);
  assert.equal(d.omision, false);
  assert.equal(d.diseno.nombre, DISENO_POR_OMISION.nombre);
  // Sin JSON recuperable sigue siendo «JSON ilegible».
  assert.deepEqual(validarRespuestaVentana('```json\n{"decretos": [\n```', contexto).errores, [{ indice: null, error: 'JSON ilegible' }]);
});
