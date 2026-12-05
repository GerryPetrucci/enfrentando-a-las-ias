#!/usr/bin/env node
// Busca ventaja sistematica de un asiento (f1 / f2) en las partidas de WorldBox YA guardadas, sin correr nada nuevo ni gastar nada: lee `eventos.jsonl` de cada partida y agrupa por condicion
// (orientacion del corte, quien juega cada asiento y con que raza). Para cada condicion cuenta quien gana y, sobre todo, cuanto va por delante f1 de f2 en poblacion cada 10 anios ANTES de la guerra:
// esa medida es continua, asi que con pocas partidas dice mas que el simple «quien gano».
//
//   node herramientas/worldbox-sesgo.mjs [--carpeta=data/pruebas/worldbox[,otra]] [--desde=AAAAMMDD] [--detalle | --espejo | --biomas]
//   --detalle: estado final, acciones de guerra y diagnostico del puente · --espejo: desarrollo de las partidas espejo · --biomas: cada bioma frente al pastizal
//
// Columnas: n partidas · gana f1/f2 (p = prueba binomial a dos colas contra 50/50) · lidera30 = en cuantas va delante cada asiento en el anio 30 · ventaja30/50 = media de ln(poblacion f1 / poblacion f2)
// (0 = parejo, > 0 favorece a f1, < 0 a f2; ±0.69 = el doble) · «sin interv.» = partidas donde nadie intervino.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DECADAS = [10, 20, 30, 40, 50];
const METRICAS = ['poblacion', 'ciudades', 'territorio', 'ejercito', 'edificios'];

// Resumen de UNA partida (lista de eventos) o null si es simulada o no tiene su evento de inicio.
export function resumirPartida(eventos) {
  const inicio = eventos.find(e => e.tipo === 'inicio');
  if (!inicio || /simul/i.test(String(inicio.origen ?? ''))) return null;
  const fin = [...eventos].reverse().find(e => e.tipo === 'fin');
  const fijada = fijadaA(inicio, fin);
  const quien = id => { const p = inicio.participantes.find(x => x.id === id), el = fin?.elecciones?.[id]; return p ? `${p.modelo}(${p.raza}${fijada ? `,${corto(el?.bioma ?? 'biome_grass')},${corto(el?.mineral)}` : ''})` : '?'; };
  const orientacion = inicio.config?.partida?.orientacion ?? 'horizontal';
  const poblacion = {};
  for (const e of eventos.filter(x => x.tipo === 'anio')) {
    const d = DECADAS.find(x => e.anio >= x && e.anio < x + 10);
    if (d === undefined || poblacion[d]) continue; // la primera muestra de cada decada
    const p1 = e.civilizaciones.find(c => c.id === 'f1')?.poblacion, p2 = e.civilizaciones.find(c => c.id === 'f2')?.poblacion;
    if (Number.isFinite(p1) && Number.isFinite(p2)) poblacion[d] = { f1: p1, f2: p2 };
  }
  // Mayor numero de reinos vivos que tuvo cada asiento ANTES de la guerra (1 = nunca se partio; mas = su civilizacion fundo reinos nuevos).
  const muro = inicio.config?.partida?.anioMuro ?? Infinity, maxReinos = { f1: 0, f2: 0 };
  for (const e of eventos.filter(x => x.tipo === 'anio' && x.anio <= muro)) for (const id of ['f1', 'f2']) maxReinos[id] = Math.max(maxReinos[id], e.civilizaciones.find(c => c.id === id)?.reinos_vivos ?? 0);
  // Resultado de las acciones de las intervenciones de guerra de cada asiento (las «esperar» / sin efecto no cuentan).
  const guerra = { f1: { ejecutada: 0, rechazada: 0 }, f2: { ejecutada: 0, rechazada: 0 } };
  for (const e of eventos.filter(x => x.tipo === 'intervencion' && x.fase === 'guerra' && guerra[x.participant_id])) for (const x of e.ejecuciones ?? []) if (x.resultado in guerra[e.participant_id]) guerra[e.participant_id][x.resultado]++;
  const final = {};
  for (const c of fin?.snapshot ?? []) final[c.id] = Object.fromEntries(METRICAS.map(m => [m, c[m]]));
  // Condiciones de la guerra que cambian el resultado: quien la declara (por omision f1) y las intervenciones de guerra (por omision anios 1 y 3).
  const intentos = eventos.find(e => e.tipo === 'guerra')?.intentos ?? [];
  const declara = (intentos.find(i => i.resultado === 'ejecutada' || i.codigo === 'ya_en_guerra') ?? intentos[0])?.desde ?? 'f1';
  const intGuerra = inicio.config?.partida?.intervencionesGuerra, intGuerraTexto = Array.isArray(intGuerra) && intGuerra.join(',') !== '1,3' ? ` | int.guerra ${intGuerra.join(',')}` : '';
  // Quien actua primero en cada intervencion de guerra: el orquestador ejecuta los asientos en un orden que rota con el numero de llamada.
  const primeroEnGuerra = [], llamadasVistas = new Set();
  for (const e of eventos.filter(x => x.tipo === 'intervencion' && x.fase === 'guerra')) if (!llamadasVistas.has(e.llamada)) { llamadasVistas.add(e.llamada); primeroEnGuerra.push(e.participant_id); }
  return { condicion: `${orientacion} | ${quien('f1')} vs ${quien('f2')}${intGuerraTexto}${declara !== 'f1' ? ` | declara ${declara}` : ''}${inicio.config?.primero ? ` | abre ${inicio.config.primero}` : ''}`, orientacion, ganador: fin?.ganador ?? null, razon: fin?.razon ?? null, poblacion, maxReinos, final, guerra,
    intervenciones: eventos.filter(e => e.tipo === 'intervencion').length, primeroEnGuerra, diagnostico: resumirDiagnostico(eventos, muro), poblacionMuro: poblacionAlMuro(eventos, muro), espejo: fijada ? null : espejoDe(inicio), declara,
    biomas: fin?.elecciones ? { f1: fin.elecciones.f1?.bioma ?? 'biome_grass', f2: fin.elecciones.f2?.bioma ?? 'biome_grass' } : null };
}

// Prueba de biomas (21-11-2026): cada bioma frente al de referencia (pastizal), en partidas terminadas donde un asiento tiene la referencia y el otro un bioma distinto.
// Por bioma: victorias, quien llega delante al muro, media de ln(poblacion del bioma / poblacion de la referencia) al muro, y victorias del bioma segun su asiento.
export function resumenBiomas(resumenes, base = 'biome_grass') {
  const grupos = {};
  for (const r of resumenes.filter(x => x?.ganador && x.biomas)) {
    const { f1, f2 } = r.biomas;
    if ((f1 === base) === (f2 === base)) continue;
    const lado = f1 === base ? 'f2' : 'f1', otro = lado === 'f1' ? 'f2' : 'f1';
    (grupos[r.biomas[lado]] ??= []).push({ r, lado, otro });
  }
  return Object.fromEntries(Object.entries(grupos).map(([bioma, xs]) => {
    const muro = xs.filter(x => x.r.poblacionMuro);
    const v = muro.filter(x => x.r.poblacionMuro[x.lado] > 0 && x.r.poblacionMuro[x.otro] > 0).map(x => Math.log(x.r.poblacionMuro[x.lado] / x.r.poblacionMuro[x.otro]));
    const gana = { bioma: xs.filter(x => x.r.ganador === x.lado).length, base: xs.filter(x => x.r.ganador === x.otro).length };
    const delanteMuro = { bioma: muro.filter(x => x.r.poblacionMuro[x.lado] > x.r.poblacionMuro[x.otro]).length, base: muro.filter(x => x.r.poblacionMuro[x.otro] > x.r.poblacionMuro[x.lado]).length };
    return [bioma, { n: xs.length, gana, p: pBinomial(gana.bioma, gana.bioma + gana.base), delanteMuro, pMuro: pBinomial(delanteMuro.bioma, delanteMuro.bioma + delanteMuro.base), lnMuro: mediaDe(v),
      ganaBiomaEn: Object.fromEntries(['f1', 'f2'].map(id => { const d = xs.filter(x => x.lado === id); return [id, { si: d.filter(x => x.r.ganador === id).length, de: d.length }]; })) }];
  }));
}

// Eleccion de inicio que cada bot hace por su cuenta; si algun asiento eligio otra cosa (--bioma-a/-b, --mineral-a/-b), la condicion muestra bioma y mineral de los dos.
const MINERAL_DEL_BOT = { 'bot-llanura-economico': 'mineral_gold', 'bot-llanura-militar': 'mineral_mythril', 'bot-llanura-guerra-maldecir': 'mineral_mythril', 'bot-llanura-guerra-incendiar': 'mineral_mythril', 'bot-llanura-guerra-unidades': 'mineral_mythril', 'bot-llanura-guerra-pasivo': 'mineral_mythril' };
const corto = id => String(id ?? '?').replace(/^(biome|mineral)_/, '');
function fijadaA(inicio, fin) {
  return ['f1', 'f2'].some(id => {
    const p = inicio.participantes?.find(x => x.id === id), el = fin?.elecciones?.[id];
    return p && el && MINERAL_DEL_BOT[p.modelo] && ((el.bioma ?? 'biome_grass') !== 'biome_grass' || el.mineral !== MINERAL_DEL_BOT[p.modelo]);
  });
}

// Poblacion de cada asiento en la ULTIMA muestra antes de que caiga el muro (lo que deja el desarrollo).
function poblacionAlMuro(eventos, muro) {
  const e = eventos.filter(x => x.tipo === 'anio' && x.anio <= muro).at(-1);
  const p1 = e?.civilizaciones.find(c => c.id === 'f1')?.poblacion, p2 = e?.civilizaciones.find(c => c.id === 'f2')?.poblacion;
  return Number.isFinite(p1) && Number.isFinite(p2) ? { f1: p1, f2: p2 } : null;
}
// Bots que juegan el DESARROLLO igual que el militar (los de diagnostico solo cambian la guerra).
const DESARROLLO_MILITAR = new Set(['bot-llanura-militar', 'bot-llanura-guerra-maldecir', 'bot-llanura-guerra-incendiar', 'bot-llanura-guerra-unidades', 'bot-llanura-guerra-pasivo']);
// Raza si la partida es «espejo» en el desarrollo (misma raza y mismo desarrollo en los dos asientos); si no, null.
function espejoDe(inicio) {
  const [a, b] = ['f1', 'f2'].map(id => inicio.participantes?.find(x => x.id === id));
  if (!a || !b || !a.raza || a.raza !== b.raza) return null;
  return a.modelo === b.modelo || (DESARROLLO_MILITAR.has(a.modelo) && DESARROLLO_MILITAR.has(b.modelo)) ? a.raza : null;
}

// Paso 1 de la busqueda en el desarrollo: en las partidas espejo, quien lidera en el anio 30 y al muro, y cuantas gana el que llega delante al muro.
export function resumenEspejo(resumenes) {
  const espejo = resumenes.filter(r => r?.espejo);
  const resumir = rs => {
    const lidera = p => ({ f1: rs.filter(r => p(r) && p(r).f1 > p(r).f2).length, f2: rs.filter(r => p(r) && p(r).f2 > p(r).f1).length });
    const conLider = rs.filter(r => r.poblacionMuro && r.poblacionMuro.f1 !== r.poblacionMuro.f2 && r.ganador);
    const v = rs.map(r => r.poblacionMuro).filter(p => p && p.f1 > 0 && p.f2 > 0).map(p => Math.log(p.f1 / p.f2));
    const lidera30 = lidera(r => r.poblacion[30]), lideraMuro = lidera(r => r.poblacionMuro);
    return { n: rs.length, lidera30, lideraMuro, p30: pBinomial(lidera30.f1, lidera30.f1 + lidera30.f2), pMuro: pBinomial(lideraMuro.f1, lideraMuro.f1 + lideraMuro.f2),
      ganaQuienLidera: { si: conLider.filter(r => r.ganador === (r.poblacionMuro.f1 > r.poblacionMuro.f2 ? 'f1' : 'f2')).length, de: conLider.length },
      // Por asiento: cuando ESE asiento llega delante al muro, cuantas gana (si un asiento conserva su ventaja mas que el otro, la guerra lo favorece).
      conservaVentaja: Object.fromEntries(['f1', 'f2'].map(id => { const d = conLider.filter(r => (r.poblacionMuro.f1 > r.poblacionMuro.f2 ? 'f1' : 'f2') === id); return [id, { si: d.filter(r => r.ganador === id).length, de: d.length }]; })),
      ventajaMuro: v.length ? v.reduce((s, x) => s + x, 0) / v.length : null };
  };
  const porRaza = {}, porOrientacion = {}, porDeclarante = {};
  for (const r of espejo) { (porRaza[r.espejo] ??= []).push(r); (porOrientacion[r.orientacion] ??= []).push(r); (porDeclarante[r.declara ?? 'f1'] ??= []).push(r); }
  return { total: resumir(espejo), porRaza: Object.fromEntries(Object.entries(porRaza).map(([k, v]) => [k, resumir(v)])), porOrientacion: Object.fromEntries(Object.entries(porOrientacion).map(([k, v]) => [k, resumir(v)])),
    porDeclarante: Object.fromEntries(Object.entries(porDeclarante).map(([k, v]) => [k, resumir(v)])) };
}

// Diagnostico del puente (desde el 20-11-2026; null en partidas anteriores): muertes por causa DURANTE la guerra (ultima muestra menos la del muro), casillas quemadas
// al final, pico de casillas ardiendo de cada lado y distancia media a la frontera de las gotas de fuego que LANZO cada asiento (caen del lado rival).
function resumirDiagnostico(eventos, muro) {
  const con = eventos.filter(x => (x.tipo === 'anio' || x.tipo === 'fin') && x.diagnostico);
  if (!con.length) return null;
  const ult = con.at(-1).diagnostico, base = con.filter(x => x.tipo === 'anio' && x.anio <= muro).at(-1)?.diagnostico;
  const resta = id => Object.fromEntries(Object.entries(ult.muertes?.[id] ?? {}).map(([k, v]) => [k, v - (base?.muertes?.[id]?.[k] ?? 0)]));
  // Con el puente que cuenta el fuego cada 0,5 s (pico_/acum_) se usa eso; si no, lo que se vio en las muestras del registro.
  const maximo = clave => Math.max(0, ...con.map(x => x.diagnostico.fuego?.[clave] ?? 0));
  const pico = id => Math.max(maximo(`ardiendo_${id}`), maximo(`pico_ardiendo_${id}`));
  const acum = clave => (Number.isFinite(ult.fuego?.[clave]) ? ult.fuego[clave] : null);
  const gotas = id => {
    const d = eventos.filter(x => x.tipo === 'intervencion' && x.fase === 'guerra' && x.participant_id === id).flatMap(x => x.ejecuciones ?? [])
      .filter(x => x.efecto?.poder === 'fire' && Number.isFinite(x.efecto.blancos_dist_frontera)).map(x => x.efecto.blancos_dist_frontera);
    return d.length ? d.reduce((a, b) => a + b, 0) / d.length : null;
  };
  const porAsiento = fn => ({ f1: fn('f1'), f2: fn('f2') });
  return { muertesGuerra: porAsiento(resta), quemadas: porAsiento(id => maximo(`quemadas_${id}`)), picoArdiendo: porAsiento(pico), distGotasFuego: porAsiento(gotas),
    acumArdiendo: porAsiento(id => acum(`acum_ardiendo_${id}`)), acumFrontera: acum('acum_ardiendo_frontera') };
}

const mediaDe = v => { const x = v.filter(Number.isFinite); return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null; };
function agruparDiagnostico(rs) {
  const ds = rs.map(r => r.diagnostico).filter(Boolean);
  if (!ds.length) return null;
  const causas = [...new Set(ds.flatMap(d => [...Object.keys(d.muertesGuerra.f1), ...Object.keys(d.muertesGuerra.f2)]))];
  const porAsiento = fn => ({ f1: fn('f1'), f2: fn('f2') });
  return { n: ds.length, muertesGuerra: porAsiento(id => Object.fromEntries(causas.map(c => [c, mediaDe(ds.map(d => d.muertesGuerra[id][c]))]))),
    quemadas: porAsiento(id => mediaDe(ds.map(d => d.quemadas[id]))), picoArdiendo: porAsiento(id => mediaDe(ds.map(d => d.picoArdiendo[id]))), distGotasFuego: porAsiento(id => mediaDe(ds.map(d => d.distGotasFuego[id]))),
    acumArdiendo: porAsiento(id => mediaDe(ds.map(d => d.acumArdiendo?.[id]))), acumFrontera: mediaDe(ds.map(d => d.acumFrontera)) };
}

// Probabilidad de un reparto tan desigual o mas, a dos colas, si cada asiento tuviera 50 %.
export function pBinomial(k, n) {
  if (n === 0) return 1;
  const m = Math.min(k, n - k);
  let c = 1, suma = 0;
  for (let i = 0; i <= m; i++) { suma += c; c = (c * (n - i)) / (i + 1); }
  return Math.min(1, (2 * suma) / 2 ** n);
}

const ventaja = (resumenes, decada) => {
  const v = resumenes.map(r => r.poblacion[decada]).filter(p => p && p.f1 > 0 && p.f2 > 0).map(p => Math.log(p.f1 / p.f2));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

export function agrupar(resumenes) {
  const porCondicion = new Map();
  for (const r of resumenes.filter(Boolean)) porCondicion.set(r.condicion, [...(porCondicion.get(r.condicion) ?? []), r]);
  return [...porCondicion].map(([condicion, rs]) => {
    const gana = { f1: rs.filter(r => r.ganador === 'f1').length, f2: rs.filter(r => r.ganador === 'f2').length };
    const lidera30 = { f1: 0, f2: 0 };
    for (const r of rs) { const p = r.poblacion[30]; if (p && p.f1 !== p.f2) lidera30[p.f1 > p.f2 ? 'f1' : 'f2']++; }
    const media = id => rs.reduce((s, r) => s + r.maxReinos[id], 0) / rs.length;
    // Media de ln(f1/f2) de cada componente del estado FINAL (solo donde los dos asientos tienen algo): 0 parejo, < 0 favorece a f2.
    const final = Object.fromEntries(METRICAS.map(m => {
      const v = rs.map(r => r.final?.f1?.[m] > 0 && r.final?.f2?.[m] > 0 ? Math.log(r.final.f1[m] / r.final.f2[m]) : null).filter(x => x !== null);
      return [m, v.length ? v.reduce((a, b) => a + b, 0) / v.length : null];
    }));
    // Acciones de guerra por partida y asiento (media).
    const guerra = Object.fromEntries(['f1', 'f2'].map(id => [id, Object.fromEntries(['ejecutada', 'rechazada'].map(k => [k, rs.reduce((s, r) => s + r.guerra[id][k], 0) / rs.length]))]));
    const primeroGuerra1 = { f1: rs.filter(r => r.primeroEnGuerra?.[0] === 'f1').length, f2: rs.filter(r => r.primeroEnGuerra?.[0] === 'f2').length };
    return { condicion, n: rs.length, final, guerra, primeroGuerra1, diagnostico: agruparDiagnostico(rs), reinos: { f1: media('f1'), f2: media('f2') }, gana, p: pBinomial(gana.f1, gana.f1 + gana.f2), lidera30, ventaja30: ventaja(rs, 30), ventaja50: ventaja(rs, 50), sinIntervenciones: rs.filter(r => r.intervenciones === 0).length };
  }).sort((a, b) => b.n - a.n);
}

export function cargarPartidas(carpeta, desde = '') {
  return readdirSync(carpeta, { withFileTypes: true }).filter(d => d.isDirectory() && d.name >= desde).flatMap(d => {
    const f = join(carpeta, d.name, 'eventos.jsonl');
    if (!existsSync(f)) return [];
    try { return [resumirPartida(readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)))]; } catch { return []; }
  }).filter(Boolean);
}

const f = x => (x === null ? '  -  ' : (x >= 0 ? '+' : '') + x.toFixed(2));

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const o = Object.fromEntries(process.argv.slice(2).map(a => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? true] : [a, true]; }));
  // --carpeta admite varias separadas por comas (las tandas de diagnostico se guardan en carpetas propias).
  const partidas = String(o.carpeta ?? 'data/pruebas/worldbox').split(',').flatMap(c => cargarPartidas(resolve(c.trim()), o.desde ?? ''));
  if (o.espejo) {
    const e = resumenEspejo(partidas), pc = x => x.toFixed(3);
    const linea = (nombre, g) => console.log(`${nombre.padEnd(14)} n ${String(g.n).padEnd(4)} lidera año 30 f1/f2 ${g.lidera30.f1}/${g.lidera30.f2} (p ${pc(g.p30)})  lidera al muro ${g.lideraMuro.f1}/${g.lideraMuro.f2} (p ${pc(g.pMuro)})  ln(f1/f2) al muro ${f(g.ventajaMuro)}  gana quien llega delante ${g.ganaQuienLidera.si}/${g.ganaQuienLidera.de} (f1 delante: gana ${g.conservaVentaja.f1.si}/${g.conservaVentaja.f1.de} · f2 delante: gana ${g.conservaVentaja.f2.si}/${g.conservaVentaja.f2.de})`);
    console.log('Partidas espejo (misma raza y mismo desarrollo en los dos asientos): el desarrollo, antes de la guerra.');
    linea('TOTAL', e.total);
    for (const [k, g] of Object.entries(e.porRaza)) linea(`raza ${k}`, g);
    for (const [k, g] of Object.entries(e.porOrientacion)) linea(k, g);
    for (const [k, g] of Object.entries(e.porDeclarante)) linea(`declara ${k}`, g);
    process.exit(0);
  }
  if (o.biomas) {
    const b = Object.entries(resumenBiomas(partidas)).sort((x, y) => (y[1].lnMuro ?? 0) - (x[1].lnMuro ?? 0)), pc = x => x.toFixed(3);
    console.log('Cada bioma frente al pastizal (partidas terminadas; ln > 0: el bioma llega al muro con mas poblacion que el pastizal).');
    for (const [k, g] of b) console.log(`${k.replace('biome_', '').padEnd(11)} n ${String(g.n).padEnd(3)} ln(bioma/pastizal) al muro ${f(g.lnMuro)}  delante al muro ${g.delanteMuro.bioma}/${g.delanteMuro.base} (p ${pc(g.pMuro)})  gana ${g.gana.bioma}/${g.gana.base} (p ${pc(g.p)})  gana el bioma en f1 ${g.ganaBiomaEn.f1.si}/${g.ganaBiomaEn.f1.de} · en f2 ${g.ganaBiomaEn.f2.si}/${g.ganaBiomaEn.f2.de}`);
    process.exit(0);
  }
  const grupos = agrupar(partidas);
  if (!grupos.length) { console.log('No hay partidas reales guardadas con ese filtro.'); process.exit(0); }
  console.log('n   gana f1/f2 (p)      lidera30 f1/f2  ventaja30  ventaja50  reinos f1/f2  sin interv.  condicion');
  for (const g of grupos) console.log(`${String(g.n).padEnd(3)} ${`${g.gana.f1}/${g.gana.f2} (${g.p.toFixed(2)})`.padEnd(19)} ${`${g.lidera30.f1}/${g.lidera30.f2}`.padEnd(15)} ${f(g.ventaja30).padEnd(10)} ${f(g.ventaja50).padEnd(10)} ${`${g.reinos.f1.toFixed(1)}/${g.reinos.f2.toFixed(1)}`.padEnd(13)} ${String(g.sinIntervenciones).padEnd(12)} ${g.condicion}`);
  if (o.detalle) {
    console.log('\nEstado FINAL, media de ln(f1/f2) por componente (< 0 favorece a f2):');
    for (const g of grupos.filter(x => x.n >= 3)) console.log(`  ${METRICAS.map(m => `${m} ${f(g.final[m])}`).join(' · ')}   ${g.condicion}\n    acciones de guerra por partida (ejecutadas/rechazadas): f1 ${g.guerra.f1.ejecutada.toFixed(1)}/${g.guerra.f1.rechazada.toFixed(1)} · f2 ${g.guerra.f2.ejecutada.toFixed(1)}/${g.guerra.f2.rechazada.toFixed(1)}`
      + ` · actua primero en la 1.ª intervencion de guerra: f1 ${g.primeroGuerra1.f1} / f2 ${g.primeroGuerra1.f2}`);
    const n1 = x => (x === null || x === undefined ? '-' : x.toFixed(1));
    const conDiag = grupos.filter(x => x.diagnostico);
    if (conDiag.length) {
      console.log('\nDiagnostico del puente (medias por partida; muertes DURANTE la guerra; gotas = distancia media a la frontera de las gotas de fuego que lanzo cada asiento):');
      for (const g of conDiag) {
        const d = g.diagnostico, causas = Object.keys(d.muertesGuerra.f1);
        console.log(`  [${d.n} con diagnostico] ${g.condicion}\n    muertes f1: ${causas.map(c => `${c} ${n1(d.muertesGuerra.f1[c])}`).join(' · ')}\n    muertes f2: ${causas.map(c => `${c} ${n1(d.muertesGuerra.f2[c])}`).join(' · ')}`
          + `\n    quemadas f1/f2: ${n1(d.quemadas.f1)} / ${n1(d.quemadas.f2)} · pico ardiendo f1/f2: ${n1(d.picoArdiendo.f1)} / ${n1(d.picoArdiendo.f2)} · gotas de f1 / de f2: ${n1(d.distGotasFuego.f1)} / ${n1(d.distGotasFuego.f2)}`
          + `\n    fuego acumulado (casillas ardiendo sumadas cada 0,5 s) f1/f2: ${n1(d.acumArdiendo.f1)} / ${n1(d.acumArdiendo.f2)} · en la frontera: ${n1(d.acumFrontera)}`);
      }
    }
  }
}
