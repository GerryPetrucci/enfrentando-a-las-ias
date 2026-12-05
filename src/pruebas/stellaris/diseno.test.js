import test from 'node:test';
import assert from 'node:assert/strict';
import { CATALOGO_DISENO as c, DISENO_POR_OMISION, validarDiseno, resolverDiseno, generarEntradaImperio, generarLocalizacion } from '../../stellaris/diseno-imperio.js';
import { parsearClausewitz } from '../../stellaris/lector-sav.js';
const omision = () => structuredClone(DISENO_POR_OMISION);

test('diseño por omisión válido; nombre de especie por omisión; dos intentos exactos', () => {
  assert.equal(validarDiseno(omision()).valido, true);
  assert.equal(resolverDiseno([{}]).reintentar, true);
  const r = resolverDiseno(['{', {}]);
  assert.equal(r.omision, true);
  assert.deepEqual(r.diseno, omision());
  assert.deepEqual(r.errores[0], ['JSON ilegible']);
  assert.equal(resolverDiseno([{}, JSON.stringify(omision())]).omision, false);
  assert.throws(() => resolverDiseno([]));
  assert.throws(() => resolverDiseno([{}, {}, {}]));
});

test('errores precisos de nombres, lema, campos, éticas y puntos', () => {
  for (const nombre of ['AB', 'A'.repeat(41), 'Grok 2', 'x" } log=x', '   ']) {
    assert.ok(validarDiseno({ ...omision(), nombre }).errores.includes('Nombre inválido: 3-40 letras, espacios o guion'));
  }
  for (const nombre of ['Águila', 'Unión-Estelar', 'A'.repeat(40)]) assert.equal(validarDiseno({ ...omision(), nombre }).valido, true);
  assert.ok(validarDiseno({ ...omision(), lema: 'x'.repeat(141) }).errores.includes('Lema inválido: texto de hasta 140 caracteres'));
  assert.equal(validarDiseno({ ...omision(), lema: '[$] § sin efecto' }).valido, true);
  assert.equal(validarDiseno({ ...omision(), extra: 1 }).valido, false);
  for (const etica of [['gestalt'], ['constructor', 'xenofila'], ['materialista', 'xenofila'], ['materialista_fanatica', 'espiritualista'], ['materialista', 'materialista_fanatica'], ['xenofila', 'xenofila', 'materialista']]) assert.equal(validarDiseno({ ...omision(), etica }).valido, false);
});

test('las 3 éticas normales y fanática más normal respetan filtros de autoridad', () => {
  const base = { ...omision(), etica: ['militarista', 'xenofila', 'materialista'], civicos: ['arquitectura_funcional', 'burocracia_eficiente'] };
  for (const autoridad of Object.keys(c.autoridades)) assert.equal(validarDiseno({ ...base, autoridad }).valido, true);
  for (const [autoridad, etica, error] of [
    ['democratica', ['autoritaria', 'materialista_fanatica'], 'Autoridad democratica incompatible con ética autoritaria'],
    ['oligarquica', ['igualitaria_fanatica', 'materialista'], 'Autoridad oligarquica incompatible con ética igualitaria_fanatica'],
    ['oligarquica', ['autoritaria_fanatica', 'materialista'], 'Autoridad oligarquica incompatible con ética autoritaria_fanatica'],
    ['dictatorial', ['igualitaria', 'materialista_fanatica'], 'Autoridad dictatorial incompatible con ética igualitaria'],
    ['imperial', ['igualitaria', 'materialista_fanatica'], 'Autoridad imperial incompatible con ética igualitaria'],
  ]) assert.ok(validarDiseno({ ...base, autoridad, etica }).errores.includes(error));
});

test('requisitos de los diez cívicos, duplicados y clases/rasgos cerrados', () => {
  assert.equal(Object.keys(c.civicos).length, 10);
  for (const [civico, etica, autoridad] of [
    ['meritocracia', ['materialista_fanatica', 'xenofila'], 'oligarquica'],
    ['servicio_ciudadano', ['militarista_fanatica', 'xenofila'], 'democratica'],
    ['tecnocracia', ['materialista_fanatica', 'xenofila'], 'oligarquica'],
    ['estado_policial', ['autoritaria', 'materialista_fanatica'], 'imperial'],
    ['fundacion_idealista', ['igualitaria_fanatica', 'xenofila'], 'democratica'],
    ...['ambientalismo', 'cultura_guerrera', 'gremios_mineros', 'burocracia_eficiente', 'arquitectura_funcional'].map(k => [k, ['militarista_fanatica', 'xenofila'], 'oligarquica']),
  ]) {
    const otro = civico === 'arquitectura_funcional' ? 'burocracia_eficiente' : 'arquitectura_funcional';
    assert.equal(validarDiseno({ ...omision(), etica, autoridad, civicos: [civico, otro] }).valido, true, civico);
  }
  for (const [civico, cambios] of [
    ['meritocracia', { autoridad: 'imperial' }],
    ['servicio_ciudadano', {}],
    ['servicio_ciudadano', { etica: ['xenofila_fanatica', 'militarista'] }],
    ['tecnocracia', { etica: ['espiritualista_fanatica', 'xenofila'] }],
    ['cultura_guerrera', {}], ['fundacion_idealista', {}],
    ['estado_policial', { autoridad: 'democratica', etica: ['igualitaria_fanatica', 'xenofila'] }],
  ]) assert.equal(validarDiseno({ ...omision(), ...cambios, civicos: [civico, 'arquitectura_funcional'] }).valido, false, civico);
  assert.ok(validarDiseno({ ...omision(), civicos: ['tecnocracia', 'tecnocracia'] }).errores.includes('Cívico repetido'));
  for (const clase of Object.keys(c.clases)) for (const rasgo of Object.keys(c.rasgos)) {
    const segundo = rasgo === 'talentosos' ? 'fuertes' : 'talentosos';
    assert.equal(validarDiseno({ ...omision(), especie: { clase, rasgos: [rasgo, segundo] } }).valido, true);
  }
  for (const especie of [null, { clase: 'humano', rasgos: ['fuertes', 'resilientes'] }, { clase: 'mamifero', rasgos: ['fuertes', 'fuertes'] }, { clase: 'mamifero', rasgos: ['dociles', 'resilientes'] }, { ...omision().especie, retrato: 'human' }]) assert.equal(validarDiseno({ ...omision(), especie }).valido, false);
});

test('prescripted por asiento solo contiene claves de catálogo y referencias de localización', () => {
  for (const asiento of [1, 2, 3]) {
    const d = omision(); d.nombre = 'Unión Águila';
    const texto = generarEntradaImperio(d, asiento), entrada = parsearClausewitz(texto)['ia_modelo_' + asiento];
    assert.equal(entrada.spawn_enabled, 'always');
    assert.equal(entrada.origin, 'origin_default');
    assert.equal(entrada.initializer, 'ia_casa_' + asiento + '_init');
    assert.equal(entrada.species.portrait, 'mam5');
    assert.ok(entrada.species.trait.includes('trait_organic'));
    assert.ok(!entrada.species.trait.includes('trait_pc_continental_preference'));
    assert.equal(entrada.government, 'gov_plutocratic_oligarchy');
    assert.ok(!texto.includes(d.nombre));
  }
  for (const n of [0, 4, '1']) assert.throws(() => generarEntradaImperio(omision(), n));
  assert.throws(() => generarEntradaImperio({}, 1));
});

test('localización UTF-8 con BOM, acentos y nombres escapados; jamás sintaxis del modelo', () => {
  const entradas = [1, 2, 3].map(() => ({ modelo: 'Modelo "A" \\ prueba', diseno: omision() }));
  const yml = generarLocalizacion(entradas);
  assert.equal(Buffer.from(yml).subarray(0, 3).toString('hex'), 'efbbbf');
  assert.match(yml, /^\uFEFFl_english:\n/);
  assert.ok(yml.includes('Unión Estelar'));
  const linea = yml.split('\n').find(l => l.startsWith(' ia_modelo_1_modelo:0 '));
  assert.equal(JSON.parse(linea.slice(linea.indexOf(':0 ') + 3)), entradas[0].modelo);
  assert.match(yml, /ia_modelo_1_especie:0 "Unión Estelar"/);
  entradas[0].diseno.especie.nombre = 'Águilas';
  assert.match(generarLocalizacion(entradas), /ia_modelo_1_especie:0 "Águilas"/);
  entradas[0].modelo = 'x\n l_english: ataque';
  assert.throws(() => generarLocalizacion(entradas), /localización/);
});
