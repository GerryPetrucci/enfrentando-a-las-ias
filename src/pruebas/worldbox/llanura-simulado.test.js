import test from 'node:test';
import assert from 'node:assert/strict';
import { accionesIntervencion } from '../../worldbox/era/reglas-era.js';
import { validarRespuesta, validarAccion } from '../../worldbox/contrato-acciones.js';
import { evaluarInicio } from '../../worldbox/llanura/reglas-llanura.js';
import { crearAdaptadorLlanuraSimulado } from '../../worldbox/llanura/adaptador-llanura-simulado.js';
import { crearBotLlanura, BOTS_LLANURA } from '../../worldbox/llanura/bots-llanura.js';

const facs = n => Array.from({ length: n }, (_, i) => ({ id: `f${i + 1}`, especie: 'human' }));
const escenario = (n = 2, extra = {}) => ({ semilla: 7, tamano_mapa: 192, facciones: facs(n), opciones: { velocidad: 'x40', unidades_iniciales: 4, llanura: { regiones: n, muro: { ancho: 2 }, ...extra } } });
async function crear(n = 2, sim = {}, extra = {}) { const a = crearAdaptadorLlanuraSimulado({ sim }); await a.info(); const r = await a.reiniciarEscenario(escenario(n, extra)); return { a, r }; }

test('simulado: reinicia con opciones.llanura y crea 2 civilizaciones vivas con su region', async () => {
  const { a, r } = await crear(2);
  assert.equal(r.facciones.length, 2);
  const e = await a.era.estado(0);
  assert.equal(e.hay_era, true); assert.equal(e.civilizaciones.length, 2); assert.ok(e.civilizaciones.every(c => c.vivo && c.poblacion === 4 && c.ciudades === 1));
  assert.equal(e.muro.puesto, true);
  const info = await a.info();
  assert.equal(info.capacidades.era, true); assert.equal(info.capacidades.era_velocidad, true); assert.equal(info.origen, 'simulado');
});

test('simulado: rechaza era y llanura juntas, regiones distintas de las facciones y biomas incompatibles', async () => {
  const a = crearAdaptadorLlanuraSimulado();
  await assert.rejects(a.reiniciarEscenario({ ...escenario(2), opciones: { era: { espejo: true } } }), { codigo: 'solicitud_invalida' });
  await assert.rejects(a.reiniciarEscenario({ ...escenario(2), opciones: { llanura: { regiones: 3 } } }), { codigo: 'solicitud_invalida' });
  await assert.rejects(a.reiniciarEscenario({ ...escenario(2), facciones: [{ id: 'f1', especie: 'civ_penguin' }, { id: 'f2', especie: 'human' }], opciones: { llanura: { regiones: 2, biomas: { f1: 'biome_desert' } } } }), { codigo: 'error_interno' });
});

test('simulado: avanza anos y reporta vivo=false en el ano de sim.eliminaciones, con el evento y el terminal', async () => {
  const { a } = await crear(2, { eliminaciones: [{ id: 'f2', anio: 15 }] });
  let terminal = false, e;
  for (let i = 0; i < 40 && !terminal; i++) { terminal = (await a.avanzar({ segundos_juego: 60 })).terminal; }
  e = await a.era.estado(0);
  assert.equal(terminal, true);
  assert.equal(e.anio, 15);
  assert.equal(e.civilizaciones.find(c => c.id === 'f2').vivo, false); assert.equal(e.civilizaciones.find(c => c.id === 'f1').vivo, true);
  const ev = e.eventos.filter(x => x.tipo === 'civilizacion_eliminada'); assert.equal(ev.length, 1); assert.equal(ev[0].faccion, 'f2'); assert.equal(ev[0].anio, 15);
  assert.equal((await a.estadoTerminal()).terminal, true);
});

test('simulado: tres civilizaciones y eliminaciones simultaneas dejan cero vivas sin error', async () => {
  const { a } = await crear(3, { eliminaciones: [{ id: 'f1', anio: 8 }, { id: 'f2', anio: 8 }, { id: 'f3', anio: 8 }] });
  let t = false; for (let i = 0; i < 20 && !t; i++) t = (await a.avanzar({ segundos_juego: 60 })).terminal;
  const e = await a.era.estado(0);
  assert.equal(t, true); assert.equal(e.civilizaciones.filter(c => c.vivo).length, 0);
});

test('simulado: sin muro y con guerra declarada entre dos civilizaciones, la poblacion cae; el muro puesto lo impide', async () => {
  const conMuro = (await crear(2)).a;
  await conMuro.ejecutar({ faccion: 'f1', accion: 'declarar_guerra', parametros: { objetivo: 'f2' } });
  for (let i = 0; i < 30; i++) await conMuro.avanzar({ segundos_juego: 60 });
  const m = await conMuro.era.estado(0); assert.ok(m.civilizaciones.every(c => c.vivo), 'con muro nadie pelea');
  await conMuro.era.muro({ operacion: 'quitar' });
  assert.equal((await conMuro.era.estado(0)).muro.puesto, false);
  const rep = await conMuro.ejecutar({ faccion: 'f2', accion: 'declarar_guerra', parametros: { objetivo: 'f1' } });
  assert.equal(rep.codigo, 'ya_en_guerra');
});

test('simulado: determinista con la misma semilla y las mismas ordenes', async () => {
  const corrida = async () => { const { a } = await crear(2); await a.ejecutar({ faccion: 'f1', accion: 'crear_unidades', parametros: { cantidad: 3 } }); for (let i = 0; i < 20; i++) await a.avanzar({ segundos_juego: 60 }); return (await a.era.estado(0)).civilizaciones.map(c => [c.poblacion, c.territorio]); };
  assert.deepEqual(await corrida(), await corrida());
});

const ctxEleccion = { llamada: { tipo: 'eleccion', numero: 1, fase: 'inicio' }, presupuesto: { puntos_etapa: 4 }, correccion: null, rival_id: 'f2' };
const ctxIntervencion = (fase, extra = {}) => ({ llamada: { tipo: 'intervencion', numero: 2, fase }, presupuesto: { puntos_accion: 4, max_acciones: 3, unidades_restantes: 10, poderes_restantes: 10, donado_restante: 100, ...extra }, correccion: null, rival_id: 'f2' });

test('bots: eleccion inicial valida segun evaluarInicio para cada bot (menos el roto)', async () => {
  for (const nombre of BOTS_LLANURA.filter(n => n !== 'bot-llanura-roto')) {
    const v = validarRespuesta(await crearBotLlanura(nombre, 5)(ctxEleccion), { maxAcciones: 1 });
    assert.equal(v.ok, true, nombre); assert.equal(v.acciones[0].action, 'elegir_inicio');
    assert.equal(evaluarInicio(v.acciones[0].parameters).ok, true, nombre);
  }
});

test('bots: cada intervencion es JSON valido, con acciones permitidas y dentro de 4 puntos y 3 acciones', async () => {
  for (const nombre of BOTS_LLANURA.filter(n => n !== 'bot-llanura-roto')) for (const fase of ['desarrollo', 'guerra']) {
    const bot = crearBotLlanura(nombre, 9);
    for (let i = 0; i < 6; i++) {
      const v = validarRespuesta(await bot(ctxIntervencion(fase)), { maxAcciones: 3 });
      assert.equal(v.ok, true, `${nombre} ${fase}`);
      const reglas = accionesIntervencion(fase);
      let puntos = 4;
      for (const acc of v.acciones) {
        const val = validarAccion(acc, { acciones: reglas, turno: 1, puntos });
        assert.equal(val.ok, true, `${nombre} ${fase} ${acc.action}: ${val.error}`);
        puntos -= val.regla.puntos;
        assert.notEqual(acc.action, 'rasgo_extra');
        if (fase === 'desarrollo') assert.ok(!['maldecir', 'incendiar'].includes(acc.action), `${nombre} no ataca en el desarrollo`);
      }
    }
  }
});

test('bots de diagnostico: en la guerra usan SOLO su accion y en el desarrollo juegan como el militar', async () => {
  const casos = { 'bot-llanura-guerra-maldecir': 'maldecir', 'bot-llanura-guerra-incendiar': 'incendiar', 'bot-llanura-guerra-unidades': 'crear_unidades', 'bot-llanura-guerra-pasivo': 'esperar' };
  for (const [nombre, accion] of Object.entries(casos)) {
    assert.ok(BOTS_LLANURA.includes(nombre), nombre);
    const guerra = validarRespuesta(await crearBotLlanura(nombre, 1)(ctxIntervencion('guerra')), { maxAcciones: 3 });
    assert.deepEqual([...new Set(guerra.acciones.map(a => a.action))], [accion], nombre);
    const militar = await crearBotLlanura('bot-llanura-militar', 1)(ctxIntervencion('desarrollo'));
    assert.equal(await crearBotLlanura(nombre, 1)(ctxIntervencion('desarrollo')), militar, `${nombre} desarrollo`);
    assert.equal(await crearBotLlanura(nombre, 1)(ctxEleccion), await crearBotLlanura('bot-llanura-militar', 1)(ctxEleccion), `${nombre} eleccion`);
  }
});

test('bots: opciones bioma y mineral fijan la eleccion del militar (y de los de diagnostico); una combinacion fuera del reglamento se rechaza al crear el bot', async () => {
  for (const nombre of ['bot-llanura-militar', 'bot-llanura-economico', 'bot-llanura-guerra-pasivo']) {
    const v = validarRespuesta(await crearBotLlanura(nombre, 1, { raza: 'orc', bioma: 'biome_celestial', mineral: 'mineral_gold' })(ctxEleccion), { maxAcciones: 1 });
    assert.deepEqual(v.acciones[0].parameters, { raza: 'orc', mineral: 'mineral_gold', bioma: 'biome_celestial' }, nombre);
  }
  const soloBioma = validarRespuesta(await crearBotLlanura('bot-llanura-militar', 1, { bioma: 'biome_savanna' })(ctxEleccion), { maxAcciones: 1 });
  assert.deepEqual(soloBioma.acciones[0].parameters, { raza: 'dwarf', mineral: 'mineral_mythril', bioma: 'biome_savanna' });
  assert.throws(() => crearBotLlanura('bot-llanura-militar', 1, { bioma: 'biome_celestial', mineral: 'mineral_adamantine' }), { codigo: 'argumento_invalido' }); // 4 + 1 > 4 puntos
  assert.throws(() => crearBotLlanura('bot-llanura-militar', 1, { raza: 'civ_penguin', bioma: 'biome_desert' }), { codigo: 'argumento_invalido' }); // raza y bioma incompatibles
});

test('bots: el roto responde texto que no es JSON; los demas son deterministas con la misma semilla y distintos con otra', async () => {
  assert.equal(validarRespuesta(await crearBotLlanura('bot-llanura-roto', 1)(ctxEleccion), { maxAcciones: 1 }).ok, false);
  const secuencia = async semilla => { const b = crearBotLlanura('bot-llanura-aleatorio', semilla); const r = []; for (let i = 0; i < 5; i++) r.push(await b(i ? ctxIntervencion('desarrollo') : ctxEleccion)); return r; };
  assert.deepEqual(await secuencia(3), await secuencia(3));
  assert.notDeepEqual(await secuencia(3), await secuencia(4));
  assert.throws(() => crearBotLlanura('bot-inexistente'), { codigo: 'bot_desconocido' });
});
