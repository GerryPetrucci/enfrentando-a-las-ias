import test from 'node:test';
import assert from 'node:assert/strict';
import { resumirPartida, agrupar, resumenEspejo, resumenBiomas } from '../../herramientas/worldbox-sesgo.mjs';

const civ = (id, poblacion) => ({ id, poblacion, vivo: true });
const partida = (orientacion, ganador, pops, extra = []) => [
  { tipo: 'inicio', origen: 'juego', formato: 'era', participantes: [{ id: 'f1', modelo: 'bot-llanura-militar', raza: 'dwarf' }, { id: 'f2', modelo: 'bot-llanura-economico', raza: 'dwarf' }],
    config: { partida: { orientacion, anioMuro: 60 } } },
  ...pops.map(([anio, a, b]) => ({ tipo: 'anio', anio, civilizaciones: [civ('f1', a), civ('f2', b)] })),
  ...extra,
  { tipo: 'fin', ganador, razon: 'eliminacion', anio: 75 },
];

test('resumirPartida: condicion, ganador y poblacion por asiento en cada decada', () => {
  const r = resumirPartida(partida('horizontal', 'f2', [[10, 10, 20], [30, 40, 20]]));
  assert.equal(r.condicion, 'horizontal | bot-llanura-militar(dwarf) vs bot-llanura-economico(dwarf)');
  assert.equal(r.ganador, 'f2');
  assert.deepEqual(r.poblacion[10], { f1: 10, f2: 20 });
  assert.deepEqual(r.poblacion[30], { f1: 40, f2: 20 });
  assert.equal(r.intervenciones, 0);
});

test('resumirPartida: cuenta las intervenciones y descarta lo simulado', () => {
  const eventos = partida('vertical', 'f1', [[10, 5, 5]], [{ tipo: 'intervencion' }, { tipo: 'intervencion' }]);
  assert.equal(resumirPartida(eventos).intervenciones, 2);
  eventos[0].origen = 'simulado';
  assert.equal(resumirPartida(eventos), null);
});

test('resumirPartida: maximo de reinos vivos por asiento (un reino partido en varios)', () => {
  const eventos = partida('horizontal', 'f1', [[10, 5, 5], [20, 5, 5]]);
  eventos[1].civilizaciones[1].reinos_vivos = 3;
  eventos[2].civilizaciones[1].reinos_vivos = 8;
  eventos[1].civilizaciones[0].reinos_vivos = 1;
  assert.deepEqual(resumirPartida(eventos).maxReinos, { f1: 1, f2: 8 });
  const [g] = agrupar([resumirPartida(eventos)]);
  assert.deepEqual(g.reinos, { f1: 1, f2: 8 });
});

test('resumirPartida y agrupar: componentes del resultado final por asiento (el «por que» del ganador)', () => {
  const fila = (id, poblacion, ejercito) => ({ id, poblacion, ciudades: 2, territorio: 10, ejercito, edificios: 5 });
  const eventos = partida('horizontal', 'f2', [[10, 5, 5]]);
  eventos.find(e => e.tipo === 'fin').snapshot = [fila('f1', 100, 10), fila('f2', 100, 40)];
  const r = resumirPartida(eventos);
  assert.deepEqual(r.final.f2, { poblacion: 100, ciudades: 2, territorio: 10, ejercito: 40, edificios: 5 });
  const [g] = agrupar([r]);
  assert.equal(g.final.poblacion, 0);
  assert.ok(Math.abs(g.final.ejercito - Math.log(10 / 40)) < 1e-9);
});

test('resumirPartida: separa las condiciones por quien declara la guerra y por las intervenciones de guerra', () => {
  const base = resumirPartida(partida('horizontal', 'f1', [[10, 5, 5]]));
  assert.ok(!base.condicion.includes('declara') && !base.condicion.includes('int.guerra'));
  const por = partida('horizontal', 'f1', [[10, 5, 5]], [{ tipo: 'guerra', intentos: [{ desde: 'f2', hacia: 'f1', resultado: 'ejecutada' }] }]);
  assert.ok(resumirPartida(por).condicion.endsWith('| declara f2'));
  const tarde = partida('horizontal', 'f1', [[10, 5, 5]]);
  tarde[0].config.partida.intervencionesGuerra = [4];
  assert.ok(resumirPartida(tarde).condicion.includes('int.guerra 4'));
});

test('resumirPartida y agrupar: acciones de guerra ejecutadas y rechazadas por asiento', () => {
  const interv = (id, fase, ...res) => ({ tipo: 'intervencion', participant_id: id, fase, ejecuciones: res.map(r => ({ resultado: r })) });
  const eventos = partida('horizontal', 'f2', [[10, 5, 5]], [
    interv('f1', 'desarrollo', 'ejecutada'), interv('f1', 'guerra', 'ejecutada', 'rechazada', 'ejecutada'), interv('f2', 'guerra', 'ejecutada', 'sin_efecto')]);
  const r = resumirPartida(eventos);
  assert.deepEqual(r.guerra, { f1: { ejecutada: 2, rechazada: 1 }, f2: { ejecutada: 1, rechazada: 0 } });
  const [g] = agrupar([r, r]);
  assert.deepEqual(g.guerra, { f1: { ejecutada: 2, rechazada: 1 }, f2: { ejecutada: 1, rechazada: 0 } });
});

test('resumirPartida: bioma y mineral fijados a mano entran en la condicion y quitan la partida de las espejo; los de siempre no cambian nada', () => {
  const mismo = partida('horizontal', 'f1', [[10, 5, 5]]);
  mismo[0].participantes[1].modelo = 'bot-llanura-militar';
  mismo.at(-1).elecciones = { f1: { raza: 'dwarf', mineral: 'mineral_mythril', bioma: 'biome_grass' }, f2: { raza: 'dwarf', mineral: 'mineral_mythril', bioma: 'biome_grass' } };
  const base = resumirPartida(mismo);
  assert.equal(base.condicion, 'horizontal | bot-llanura-militar(dwarf) vs bot-llanura-militar(dwarf)'); assert.equal(base.espejo, 'dwarf');
  mismo.at(-1).elecciones = { f1: { raza: 'dwarf', mineral: 'mineral_gold', bioma: 'biome_grass' }, f2: { raza: 'dwarf', mineral: 'mineral_gold', bioma: 'biome_celestial' } };
  const r = resumirPartida(mismo);
  assert.equal(r.condicion, 'horizontal | bot-llanura-militar(dwarf,grass,gold) vs bot-llanura-militar(dwarf,celestial,gold)');
  assert.equal(r.espejo, null);
  const eco = partida('horizontal', 'f1', [[10, 5, 5]]);
  eco.at(-1).elecciones = { f1: { raza: 'dwarf', mineral: 'mineral_mythril', bioma: 'biome_grass' }, f2: { raza: 'dwarf', mineral: 'mineral_gold', bioma: 'biome_grass' } };
  assert.equal(resumirPartida(eco).condicion, 'horizontal | bot-llanura-militar(dwarf) vs bot-llanura-economico(dwarf)');
});

test('resumenBiomas: cada bioma frente al pastizal (victorias, quien llega delante al muro, ln de la poblacion y por asiento); ignora las cortadas y las de pastizal contra pastizal', () => {
  const juego = (b1, b2, ganador, p1, p2) => {
    const ev = partida('horizontal', ganador, [[60, p1, p2]]);
    ev[0].participantes[1].modelo = 'bot-llanura-militar';
    ev.at(-1).elecciones = { f1: { raza: 'orc', mineral: 'mineral_gold', bioma: b1 }, f2: { raza: 'orc', mineral: 'mineral_gold', bioma: b2 } };
    return resumirPartida(ev);
  };
  const rs = [juego('biome_grass', 'biome_celestial', 'f1', 200, 100), juego('biome_celestial', 'biome_grass', 'f2', 100, 200), juego('biome_celestial', 'biome_grass', 'f1', 300, 100),
    juego('biome_grass', 'biome_savanna', 'f2', 100, 100), juego('biome_grass', 'biome_grass', 'f1', 5, 5), juego('biome_grass', 'biome_savanna', null, 1, 1)];
  assert.deepEqual(rs[0].biomas, { f1: 'biome_grass', f2: 'biome_celestial' });
  const b = resumenBiomas(rs);
  assert.deepEqual(Object.keys(b).sort(), ['biome_celestial', 'biome_savanna']);
  const c = b.biome_celestial;
  assert.equal(c.n, 3); assert.deepEqual(c.gana, { bioma: 1, base: 2 }); assert.deepEqual(c.delanteMuro, { bioma: 1, base: 2 });
  assert.ok(Math.abs(c.lnMuro - (Math.log(0.5) + Math.log(0.5) + Math.log(3)) / 3) < 1e-9);
  assert.deepEqual(c.ganaBiomaEn, { f1: { si: 1, de: 2 }, f2: { si: 0, de: 1 } });
  assert.equal(b.biome_savanna.n, 1); assert.deepEqual(b.biome_savanna.gana, { bioma: 1, base: 0 });
});

test('resumirPartida: con el orden fijado (config.primero) la condicion lo dice', () => {
  const ev = partida('horizontal', 'f1', [[10, 5, 5]]);
  ev[0].config.primero = 'f1';
  assert.ok(resumirPartida(ev).condicion.endsWith('| abre f1'));
  assert.ok(!resumirPartida(partida('horizontal', 'f1', [[10, 5, 5]])).condicion.includes('abre'));
});

test('resumirPartida: quien actua primero en cada intervencion de guerra (orden de los eventos de la misma llamada)', () => {
  const iv = (id, llamada, fase = 'guerra') => ({ tipo: 'intervencion', participant_id: id, llamada, fase, ejecuciones: [] });
  const r = resumirPartida(partida('horizontal', 'f2', [[10, 5, 5]], [iv('f1', 2, 'desarrollo'), iv('f2', 2, 'desarrollo'), iv('f2', 5), iv('f1', 5), iv('f1', 6), iv('f2', 6)]));
  assert.deepEqual(r.primeroEnGuerra, ['f2', 'f1']);
  const [g] = agrupar([r, r]);
  assert.deepEqual(g.primeroGuerra1, { f1: 0, f2: 2 });
});

test('resumirPartida y agrupar: diagnostico del puente (muertes en la guerra, quemadas, pico de fuego y distancia de las gotas a la frontera)', () => {
  const diag = (f1, f2, fuego) => ({ muertes: { f1: { fuego: f1[0], armas: f1[1] }, f2: { fuego: f2[0], armas: f2[1] } }, fuego });
  const eventos = partida('horizontal', 'f2', [[10, 5, 5]], [
    { tipo: 'anio', anio: 58, civilizaciones: [civ('f1', 5), civ('f2', 5)], diagnostico: diag([2, 0], [1, 0], { ardiendo_f1: 0, ardiendo_f2: 0, quemadas_f1: 0, quemadas_f2: 0 }) },
    { tipo: 'anio', anio: 62, civilizaciones: [civ('f1', 5), civ('f2', 5)], diagnostico: diag([12, 3], [4, 9], { ardiendo_f1: 30, ardiendo_f2: 5, quemadas_f1: 100, quemadas_f2: 20 }) },
    { tipo: 'intervencion', participant_id: 'f1', llamada: 5, fase: 'guerra', ejecuciones: [{ resultado: 'ejecutada', efecto: { poder: 'fire', blancos_dist_frontera: 40 } }, { resultado: 'ejecutada', efecto: { poder: 'curse', blancos_dist_frontera: 99 } }] },
    { tipo: 'intervencion', participant_id: 'f2', llamada: 5, fase: 'guerra', ejecuciones: [{ resultado: 'ejecutada', efecto: { poder: 'fire', blancos_dist_frontera: 10 } }, { resultado: 'ejecutada', efecto: { poder: 'fire', blancos_dist_frontera: 20 } }] }]);
  eventos.find(e => e.tipo === 'fin').diagnostico = diag([20, 5], [6, 10], { ardiendo_f1: 2, ardiendo_f2: 1, quemadas_f1: 150, quemadas_f2: 30 });
  const r = resumirPartida(eventos);
  // muro en el año 60: la base es la ultima muestra con anio <= 60 (anio 58)
  assert.deepEqual(r.diagnostico.muertesGuerra, { f1: { fuego: 18, armas: 5 }, f2: { fuego: 5, armas: 10 } });
  assert.deepEqual(r.diagnostico.quemadas, { f1: 150, f2: 30 });
  assert.deepEqual(r.diagnostico.picoArdiendo, { f1: 30, f2: 5 });
  // gotas de fuego que LANZO cada asiento (caen del lado rival): f1 una a 40, f2 dos (10 y 20)
  assert.deepEqual(r.diagnostico.distGotasFuego, { f1: 40, f2: 15 });
  const [g] = agrupar([r]);
  assert.deepEqual(g.diagnostico.muertesGuerra.f1, { fuego: 18, armas: 5 });
  assert.equal(g.diagnostico.n, 1);
  assert.equal(agrupar([resumirPartida(partida('horizontal', 'f1', [[10, 5, 5]]))])[0].diagnostico, null, 'sin diagnostico en las partidas viejas');
});

test('resumirPartida: con el pico y el acumulado del puente (cada 0,5 s) los usa; las quemadas son el maximo visto', () => {
  const d = fuego => ({ muertes: { f1: { fuego: 0 }, f2: { fuego: 0 } }, fuego });
  const eventos = partida('horizontal', 'f1', [[10, 5, 5]], [
    { tipo: 'anio', anio: 62, civilizaciones: [civ('f1', 5), civ('f2', 5)], diagnostico: d({ ardiendo_f1: 3, ardiendo_f2: 0, quemadas_f1: 80, quemadas_f2: 9, pico_ardiendo_f1: 50, pico_ardiendo_f2: 7, acum_ardiendo_f1: 400, acum_ardiendo_f2: 30, acum_ardiendo_frontera: 12 }) }]);
  eventos.find(e => e.tipo === 'fin').diagnostico = d({ ardiendo_f1: 0, ardiendo_f2: 0, quemadas_f1: 20, quemadas_f2: 1, pico_ardiendo_f1: 50, pico_ardiendo_f2: 7, acum_ardiendo_f1: 410, acum_ardiendo_f2: 30, acum_ardiendo_frontera: 12 });
  const r = resumirPartida(eventos).diagnostico;
  assert.deepEqual(r.picoArdiendo, { f1: 50, f2: 7 });
  assert.deepEqual(r.acumArdiendo, { f1: 410, f2: 30 });
  assert.equal(r.acumFrontera, 12);
  assert.deepEqual(r.quemadas, { f1: 80, f2: 9 });
  const [g] = agrupar([resumirPartida(eventos)]);
  assert.deepEqual(g.diagnostico.acumArdiendo, { f1: 410, f2: 30 });
});

// Paso 1 (20-11-2026): el desarrollo. Partidas «espejo» = misma raza y el mismo desarrollo en los dos lados (los bots de diagnostico juegan el desarrollo como el militar).
const conModelos = (a, b, razaA = 'dwarf', razaB = razaA) => ev => { ev[0].participantes = [{ id: 'f1', modelo: a, raza: razaA }, { id: 'f2', modelo: b, raza: razaB }]; return ev; };
test('resumirPartida: poblacion al caer el muro (ultima muestra con anio <= anioMuro) y si la partida es espejo en el desarrollo', () => {
  const r = resumirPartida(conModelos('bot-llanura-guerra-incendiar', 'bot-llanura-militar')(partida('horizontal', 'f1', [[30, 4, 6], [58, 10, 20], [61, 30, 5]])));
  assert.deepEqual(r.poblacionMuro, { f1: 10, f2: 20 });
  assert.equal(r.espejo, 'dwarf');
  assert.equal(resumirPartida(conModelos('bot-llanura-militar', 'bot-llanura-economico')(partida('horizontal', 'f1', [[30, 4, 6]]))).espejo, null, 'desarrollos distintos');
  assert.equal(resumirPartida(conModelos('bot-llanura-militar', 'bot-llanura-militar', 'dwarf', 'human')(partida('horizontal', 'f1', [[30, 4, 6]]))).espejo, null, 'razas distintas');
  assert.equal(resumirPartida(conModelos('bot-era-terco', 'bot-era-terco', 'human')(partida('horizontal', 'f1', [[30, 4, 6]]))).espejo, 'human', 'mismo modelo y raza');
});

test('resumenEspejo: quien lidera en el anio 30 y al muro, y si gana el que llega delante al muro (total y por raza)', () => {
  const p = (gana, a30, b30, aM, bM, raza = 'dwarf') => resumirPartida(conModelos('bot-llanura-militar', 'bot-llanura-militar', raza)(partida('horizontal', gana, [[30, a30, b30], [58, aM, bM]])));
  const rs = [p('f2', 5, 9, 10, 20), p('f2', 9, 5, 10, 30), p('f1', 5, 5, 40, 20), p('f1', 3, 4, 10, 20, 'human'), resumirPartida(conModelos('bot-llanura-militar', 'bot-llanura-economico')(partida('horizontal', 'f1', [[30, 1, 1]])))];
  const g = resumenEspejo(rs);
  assert.equal(g.total.n, 4);
  assert.deepEqual(g.total.lidera30, { f1: 1, f2: 2 });
  assert.deepEqual(g.total.lideraMuro, { f1: 1, f2: 3 });
  assert.deepEqual(g.total.ganaQuienLidera, { si: 3, de: 4 });
  assert.equal(g.porRaza.dwarf.n, 3); assert.equal(g.porRaza.human.n, 1);
  assert.ok(g.total.ventajaMuro < 0, 'media de ln(f1/f2) al muro favorece a f2');
  // separado por quien llega delante: f1 delante en 1 (la gana); f2 delante en 3 (gana 2)
  assert.deepEqual(g.total.conservaVentaja, { f1: { si: 1, de: 1 }, f2: { si: 2, de: 3 } });
  assert.deepEqual(Object.keys(g.porDeclarante), ['f1']);
  const declara2 = p('f1', 5, 5, 10, 20); declara2.declara = 'f2';
  assert.equal(resumenEspejo([...rs, declara2]).porDeclarante.f2.n, 1);
});

test('resumirPartida: guarda quien declaro la guerra (por omision f1)', () => {
  assert.equal(resumirPartida(partida('horizontal', 'f1', [[10, 5, 5]])).declara, 'f1');
  assert.equal(resumirPartida(partida('horizontal', 'f1', [[10, 5, 5]], [{ tipo: 'guerra', intentos: [{ desde: 'f2', resultado: 'ejecutada' }] }])).declara, 'f2');
});

test('agrupar: victorias por asiento y ventaja media de poblacion de f1 sobre f2', () => {
  const a = resumirPartida(partida('horizontal', 'f1', [[30, 40, 20]]));
  const b = resumirPartida(partida('horizontal', 'f2', [[30, 20, 40]]));
  const c = resumirPartida(partida('horizontal', 'f2', [[30, 10, 40]]));
  const [g] = agrupar([a, b, c]);
  assert.equal(g.n, 3);
  assert.equal(g.gana.f1, 1);
  assert.equal(g.gana.f2, 2);
  assert.equal(g.lidera30.f1, 1);
  assert.equal(g.lidera30.f2, 2);
  // media de ln(f1/f2) en el año 30: (ln2 - ln2 - ln4) / 3 -> f1 va por debajo
  assert.ok(g.ventaja30 < 0);
});
