import test from 'node:test';
import assert from 'node:assert/strict';
import { RULES_VERSION, CALENDARIO, CATALOGO_DECRETOS as c, validarRespuestaVentana, describirDecreto } from '../../stellaris/reglas-decretos.js';
import { crearArchivoOrdenes } from '../../stellaris/ordenes.js';

const filas = () => [1, 2, 3].map(asiento => ({ asiento, planetas: 2, guerra: [], tregua: [] }));
const validar = (decretos, cambio = {}, discurso = '') => validarRespuestaVentana({ decretos, discurso }, { ventana: 'V3', asiento: 1, estado: { filas: filas() }, ...cambio });
const guerra = { accion: 'declarar_guerra', objetivo: 2 };

test('reglamento y calendario exactos; tres familias simultáneas se aceptan sin mutar foto', () => {
  assert.equal(RULES_VERSION, 'decretos-1.1');
  assert.deepEqual(CALENDARIO.map(v => v.fecha), [null, '2205.01.01', '2230.01.01', '2255.01.01', '2280.01.01', '2300.01.01']);
  const estado = { filas: filas() }, copia = structuredClone(estado);
  const decretos = [{ accion: 'postura', tipo: 'ciencia' }, { accion: 'politica', grupo: 'economia', opcion: 'militar' }, guerra];
  const r = validar(decretos, { estado });
  assert.deepEqual(r, { aceptados: decretos, errores: [], discurso: '' });
  assert.deepEqual(estado, copia);
  r.aceptados[0].tipo = 'conquista';
  assert.equal(decretos[0].tipo, 'ciencia');
});

test('los 20 valores están verificados y uno desactivado se rechaza como no verificado en reglas y órdenes', () => {
  const casos = [
    ...Object.entries(c.postura).map(([tipo, v]) => [{ accion: 'postura', tipo }, v]),
    ...Object.entries(c.edicto).map(([clave, v]) => [{ accion: 'edicto', clave }, v]),
    ...Object.entries(c.politica).flatMap(([grupo, g]) => Object.entries(g.opciones).map(([opcion, v]) => [{ accion: 'politica', grupo, opcion }, v])),
  ];
  assert.equal(casos.filter(([, v]) => !v.verificada).length, 0);
  assert.equal(casos.filter(([, v]) => v.verificada).length, 20);
  for (const [d, v] of casos) {
    const orden = { accion: d.accion, parametros: { asiento: 1, ...Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'accion')) } };
    if (v.verificada) {
      assert.deepEqual(validar([d]).errores, []);
      assert.ok(crearArchivoOrdenes([orden]).includes(v.clave));
    } else {
      assert.deepEqual(validar([d]).errores, [{ indice: 0, error: 'no verificado' }]);
      assert.throws(() => crearArchivoOrdenes([orden]), /^Error: no verificado$/);
    }
  }
});

test('restricciones diplomáticas exactas y errores independientes por decreto', () => {
  assert.deepEqual(validar([guerra], { ventana: 'V2' }).errores, [{ indice: 0, error: 'Guerra no permitida en V2' }]);
  for (const [campo, texto] of [['guerra', 'Ya está en guerra con el objetivo'], ['tregua', 'Tregua vigente con el objetivo']]) {
    const f = filas(); f[0][campo] = [2];
    assert.equal(validar([guerra], { estado: { filas: f } }).errores[0].error, texto);
  }
  for (const planetas of [0, -1, NaN]) {
    const f = filas(); f[1].planetas = planetas;
    assert.equal(validar([guerra], { estado: { filas: f } }).errores[0].error, 'Objetivo ausente o eliminado');
  }
  assert.equal(validar([{ ...guerra, objetivo: 1 }]).errores[0].error, 'El objetivo no puede ser el asiento propio');
  assert.equal(validar([guerra], { estado: { filas: filas().slice(0, 1) } }).errores[0].error, 'Objetivo ausente o eliminado');
  const paz = { accion: 'firmar_paz', objetivo: 2 }, f = filas();
  assert.equal(validar([paz]).errores[0].error, 'Paz solo permitida en guerra con el objetivo');
  f[0].guerra = [2];
  assert.deepEqual(validar([paz], { estado: { filas: f } }).aceptados, [paz]);
  delete f[0].tregua;
  assert.equal(validar([paz], { estado: { filas: f } }).errores[0].error, 'Estado diplomático ausente o inválido');
  f[0].planetas = 0;
  assert.deepEqual(validar([guerra], { estado: { filas: f } }).aceptados, []);
});

test('hasta tres, una familia; los inválidos no eliminan decretos de otras familias', () => {
  const d = [{ accion: 'postura', tipo: 'ciencia' }, { accion: 'postura', tipo: 'conquista' }, { accion: 'edicto', clave: 'mineria' }, guerra];
  const r = validar(d);
  assert.deepEqual(r.aceptados, [d[0], d[2]]);
  assert.deepEqual(r.errores, [{ indice: 1, error: 'Familia repetida: postura' }, { indice: 3, error: 'Máximo 3 decretos por ventana' }]);
  const f = filas(); f[0].guerra = [2];
  assert.equal(validar([{ accion: 'firmar_paz', objetivo: 2 }, { ...guerra, objetivo: 3 }], { estado: { filas: f } }).errores[0].error, 'Familia repetida: diplomacia');
});

test('JSON ilegible, discurso y campos malformados se informan sin ejecutar nada ajeno', () => {
  const ctx = { ventana: 'V3', asiento: 1, estado: { filas: filas() } };
  assert.deepEqual(validarRespuestaVentana('{', ctx).errores, [{ indice: null, error: 'JSON ilegible' }]);
  assert.deepEqual(validarRespuestaVentana('{"decretos":[],"discurso":""}', ctx).aceptados, []);
  assert.deepEqual(validar([], {}, 'á'.repeat(200)).errores, []);
  assert.equal(validar([guerra], {}, 'á'.repeat(201)).errores[0].error, 'Discurso demasiado largo: máximo 200 caracteres');
  assert.deepEqual(validar([guerra], {}, 'á'.repeat(201)).aceptados, [guerra]);
  for (const d of [null, [], { accion: 'constructor' }, { accion: 'postura', tipo: '__proto__' }, { accion: 'postura', tipo: 'ciencia', texto: 'x' }, { accion: 'politica', grupo: '__proto__', opcion: 'x' }, { ...guerra, objetivo: '2' }]) assert.throws(() => describirDecreto(d));
  assert.deepEqual(validarRespuestaVentana({ decretos: [], discurso: '', extra: 1 }, ctx).aceptados, []);
  assert.match(validar([], { ventana: 'V1' }).errores[0].error, /Contexto/);
});

test('órdenes nuevas producen efectos exactos y no aceptan claves ni parámetros arbitrarios', () => {
  const politica = crearArchivoOrdenes([{ accion: 'politica', parametros: { asiento: 2, grupo: 'guerra', opcion: 'ninguna' } }]);
  assert.match(politica, /set_policy = \{ policy = war_philosophy option = no_wars cooldown = no \}/);
  const paz = crearArchivoOrdenes([{ accion: 'firmar_paz', parametros: { asiento: 1, objetivo: 3 } }]);
  assert.match(paz, /every_war = \{ limit = \{ any_war_participant = \{ is_same_value = event_target:ia_objetivo \} \} remove_war_participant = event_target:ia_propio \}/);
  assert.match(paz, /set_truce = \{ target = event_target:ia_objetivo type = war \}/);
  assert.equal((paz.match(/clear_global_event_target = ia_propio/g) ?? []).length, 2);
  for (const d of [
    { accion: 'postura', parametros: { asiento: 0, tipo: 'ciencia' } },
    { accion: 'postura', parametros: { asiento: 1, tipo: 'erudite_explorers' } },
    { accion: 'edicto', parametros: { asiento: 1, clave: 'research_subsidies' } },
    { accion: 'firmar_paz', parametros: { asiento: 1, objetivo: 1 } },
    { accion: 'firmar_paz', parametros: { asiento: 1, objetivo: '3 } log = x' } },
  ]) assert.throws(() => crearArchivoOrdenes([{ accion: 'pausar' }, d]));
});

test('un valor con verificada:false se rechaza como no verificado (copia temporal del módulo y del catálogo)', async () => {
  const { mkdtemp, readFile, writeFile, copyFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const dir = await mkdtemp(join(tmpdir(), 'stellaris-reglas-'));
  try {
    await copyFile(new URL('../../stellaris/reglas-decretos.js', import.meta.url), join(dir, 'reglas-decretos.js'));
    await copyFile(new URL('../../stellaris/respuesta.js', import.meta.url), join(dir, 'respuesta.js'));
    const cat = JSON.parse(await readFile(new URL('../../stellaris/catalogo-decretos.json', import.meta.url), 'utf8'));
    cat.postura.comercio.verificada = false;
    await writeFile(join(dir, 'catalogo-decretos.json'), JSON.stringify(cat));
    const m = await import(pathToFileURL(join(dir, 'reglas-decretos.js')).href);
    assert.throws(() => m.describirDecreto({ accion: 'postura', tipo: 'comercio' }), /^Error: no verificado$/);
    const r = m.validarRespuestaVentana({ decretos: [{ accion: 'postura', tipo: 'comercio' }], discurso: '' }, { ventana: 'V3', asiento: 1, estado: { filas: filas() } });
    assert.deepEqual(r.errores, [{ indice: 0, error: 'no verificado' }]);
    assert.doesNotThrow(() => m.describirDecreto({ accion: 'postura', tipo: 'ciencia' }));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
