import test from 'node:test';
import assert from 'node:assert/strict';
import { PERFIL_ERA, RULES_VERSION_ERA, PROMPT_VERSION_ERA } from '../../worldbox/era/reglas-era.js';
import { RULES_VERSION_LLANURA, PROMPT_VERSION_LLANURA, PERFIL_LLANURA, resolverPartidaLlanura, validarPartidaLlanura, calendarioLlanura, totalLlamadasLlanura, evaluarInicio } from '../../worldbox/llanura/reglas-llanura.js';

const codigo = fn => { try { fn(); } catch (e) { return e.codigo; } return null; };
const con = cambios => () => validarPartidaLlanura(resolverPartidaLlanura(cambios));

test('versiones propias de llanura y era intacta', () => {
  assert.equal(RULES_VERSION_LLANURA, 'llanura-1.0'); assert.equal(PROMPT_VERSION_LLANURA, 'llanura-1.1');
  assert.equal(PERFIL_LLANURA.nombre, 'llanura'); assert.equal(PERFIL_LLANURA.rules_version, 'llanura-1.0'); assert.equal(PERFIL_LLANURA.prompt_version, 'llanura-1.1');
  assert.equal(RULES_VERSION_ERA, 'era-1.4'); assert.equal(PROMPT_VERSION_ERA, 'era-1.5'); assert.equal(PERFIL_ERA.partida.regiones, undefined);
});

test('perfil: 2 regiones, muro de 2, sin espera de rasgos y calendario 50/150/250 + guerra 1 y 3', () => {
  const p = PERFIL_LLANURA.partida;
  assert.equal(p.regiones, 2); assert.equal(p.muroAncho, 2); assert.equal(p.aniosEsperaRasgos, 0);
  assert.deepEqual([...p.intervencionesDesarrollo], [50, 150, 250]); assert.deepEqual([...p.intervencionesGuerra], [1, 3]);
  assert.equal(p.tamanoMapa, 192); assert.equal(p.anioMuro, 500);
  assert.equal(resolverPartidaLlanura().anioLimite, 650);
});

test('6 llamadas por modelo por omision', () => { assert.equal(totalLlamadasLlanura(resolverPartidaLlanura()), 6); });

test('calendario por omision: eleccion, tres de desarrollo, muro y dos de guerra', () => {
  const c = calendarioLlanura(resolverPartidaLlanura());
  assert.deepEqual(c.map(h => [h.tipo, h.anio]), [['eleccion', 1], ['intervencion', 50], ['intervencion', 150], ['intervencion', 250], ['muro', 500], ['intervencion', 501], ['intervencion', 503]]);
  assert.deepEqual(c.filter(h => h.tipo === 'intervencion').map(h => [h.fase, h.indice, h.de]), [['desarrollo', 1, 3], ['desarrollo', 2, 3], ['desarrollo', 3, 3], ['guerra', 1, 2], ['guerra', 2, 2]]);
});

test('validarPartidaLlanura acepta la configuracion por omision y una primera intervencion temprana', () => {
  assert.equal(codigo(con({})), null);
  assert.equal(codigo(con({ intervencionesDesarrollo: [30, 150, 250] })), null);
  assert.equal(codigo(con({ intervencionesDesarrollo: [2, 150, 250] })), null);
});

test('validarPartidaLlanura rechaza regiones 1, 3 y 4 en la etapa 1, muro de 16, mapa no multiplo de 16 y primera intervencion menor que 2', () => {
  for (const regiones of [1, 3, 4]) assert.equal(codigo(con({ regiones })), 'configuracion_llanura_invalida', `regiones ${regiones}`);
  assert.equal(codigo(con({ muroAncho: 16 })), 'configuracion_llanura_invalida');
  assert.equal(codigo(con({ tamanoMapa: 200 })), 'configuracion_llanura_invalida');
  assert.equal(codigo(con({ intervencionesDesarrollo: [1, 150, 250] })), 'configuracion_llanura_invalida');
});

test('validarPartidaLlanura rechaza calendarios incoherentes (desordenado, pasado el muro, guerra fuera de rango)', () => {
  assert.equal(codigo(con({ intervencionesDesarrollo: [150, 50, 250] })), 'configuracion_llanura_invalida');
  assert.equal(codigo(con({ intervencionesDesarrollo: [50, 150, 500] })), 'configuracion_llanura_invalida');
  assert.equal(codigo(con({ intervencionesGuerra: [1, 150] })), 'configuracion_llanura_invalida');
});

test('evaluarInicio: raza compatible valida; raza con bioma incompatible devuelve error de compatibilidad', () => {
  const bien = evaluarInicio({ raza: 'human', mineral: 'mineral_stone', bioma: 'biome_grass' });
  assert.equal(bien.ok, true); assert.deepEqual(bien.eleccion, { raza: 'human', mineral: 'mineral_stone', bioma: 'biome_grass' });
  // El plan citaba civ_penguin + biome_grass, pero el catalogo lo permite (grass es bioma seguro): se usa un par realmente incompatible.
  assert.equal(evaluarInicio({ raza: 'civ_penguin', mineral: 'mineral_stone', bioma: 'biome_permafrost' }).ok, true);
  const mal = evaluarInicio({ raza: 'civ_penguin', mineral: 'mineral_stone', bioma: 'biome_desert' });
  assert.equal(mal.ok, false); assert.equal(mal.errores[0].codigo, 'bioma_incompatible');
});

test('orientación: por omisión el corte es horizontal (arriba/abajo); vertical solo si se pide; otra cosa es inválida', () => {
  assert.equal(PERFIL_LLANURA.partida.orientacion, 'horizontal');
  assert.equal(resolverPartidaLlanura().orientacion, 'horizontal');
  assert.equal(resolverPartidaLlanura({ orientacion: 'vertical' }).orientacion, 'vertical');
  assert.equal(codigo(con({ orientacion: 'vertical' })), null);
  assert.equal(codigo(con({ orientacion: 'diagonal' })), 'configuracion_llanura_invalida');
});
