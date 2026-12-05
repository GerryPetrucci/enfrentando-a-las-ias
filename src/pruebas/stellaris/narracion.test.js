import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, mkdtemp, rm, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parsearSucesos, parsearEventos, segundosReloj } from '../../stellaris/narracion/lector-sucesos.js';
import { generarHoja, hojaHtml, hojaMarkdown, cargarLocalizaciones, parsearLocalizacion, nombreLocalizado, nombreDecreto, PLANTILLAS } from '../../stellaris/narracion/hoja-narracion.js';
import { generarSucesos, SUCESOS } from '../../stellaris/narracion/generar-sucesos.mjs';
import { principal } from '../../stellaris/narracion/generar-hoja.mjs';
import { generarLocalizacion, DISENO_POR_OMISION } from '../../stellaris/diseno-imperio.js';
import { correrDecretos } from '../../stellaris/orquestador-decretos.js';
import { crearAdaptadorSimulado } from '../../stellaris/adaptador-simulado.js';
import { parsearClausewitz } from '../../stellaris/lector-sav.js';

const aqui = fileURLToPath(new URL('.',import.meta.url));
const registro = (h,t,campos='') => `[${h}][effect_impl.cpp:123]: [2205.1.1] Log effect, file: events/ia_sucesos_eventos.txt line: 12. IA_SUCESO tipo=${t} fecha=2205.1.1 asiento=1 pais='Unión Estelar' ${campos}`;
const log = [registro('23:59:58','colonia_fundada',"lugar='Kepler II' n=1"),
  "[23:59:59][effect_impl.cpp:123]: [2205.1.1] Log effect, file: test line: 1. IA_MARCADOR fecha=2205.1.1 asiento=1 colonias=2 sistemas=4 naval=8 capacidad=20 flota=300",
  registro('00:00:00','tecnologia','clave=tech_prueba n=2'),
  registro('00:00:00','planeta_ocupado',"otro=2 lugar='O'Brien Prime' n=3"),
  "[00:00:01][effect_impl.cpp:123]: [2205.2.1] IA_MARCADOR fecha=2205.2.1 asiento=1 colonias=2 sistemas=5",
  registro('00:00:03','tradicion','clave=tr_prueba n=4')].join('\n');
const eventos = [
  {tipo:'diseno',asiento:1,diseno:{nombre:'Unión Estelar'},hora:'2026-11-25T05:59:57.000Z'},
  {tipo:'diseno',asiento:2,diseno:{nombre:'Liga Sabia'},hora:'2026-11-25T05:59:57.001Z'},
  {tipo:'volcado',volcado:{fecha:'2205.01.01'},hora:'2026-11-25T05:59:58.000Z'},
  {tipo:'decision',asiento:2,discurso:'Vamos a investigar.',hora:'2026-11-25T06:00:00.000Z'},
  {tipo:'orden_solicitada',asiento:1,orden:{accion:'politica',parametros:{grupo:'economia',opcion:'militar'}},hora:'2026-11-25T06:00:01.000Z'},
  {tipo:'orden_aplicada',asiento:1,orden:{accion:'politica',parametros:{grupo:'economia',opcion:'militar'}},resultado:{resultado:'no_aplicada',confirmada:true},hora:'2026-11-25T06:00:02.000Z'},
];
const yml = '\uFEFFl_spanish:\n tech_prueba:0 "Reactores de fusión"\n tr_prueba:0 "Expansión"\n ap_prueba:0 "$tr_prueba$ mejorada"\n';
const hoja = () => generarHoja({sucesos:parsearSucesos(log),eventos,inicio:'23:59:58',localizaciones:parsearLocalizacion(yml)});

test('S3: lector conserva nombres, campos, fecha y medianoche con formato real', () => {
  const s = parsearSucesos(log);
  assert.equal(s.length,6);
  assert.equal(s[0].campos.pais,'Unión Estelar');
  assert.equal(s[0].campos.lugar,'Kepler II');
  assert.equal(s[2].hora,'00:00:00');
  assert.equal(s[2].dia,1);
  assert.equal(s[2].segundo_real-s[0].segundo_real,2);
  assert.equal(s[3].campos.lugar,"O'Brien Prime");
  assert.equal(s[0].fecha,'2205.1.1');
});
test('S3: líneas partidas, CRLF, BOM y rollover en línea ajena al mod', () => {
  const s = parsearSucesos('\uFEFF'+registro('23:59:59','colonia_fundada',"lugar='Kepler II'")+"\r\n otro=2 rival='Liga Sabia'\r\n[00:00:00][otro.cpp:1]: sin IA\r\n"+registro('00:00:01','tecnologia','clave=tech_prueba'));
  assert.equal(s.length,2); assert.equal(s[0].campos.otro,'2'); assert.equal(s[1].dia,1);
  assert.deepEqual(parsearSucesos('sin hora IA_SUCESO tipo=x'),[]);
  for(const h of ['24:00:00','12:60:00','1:00:00','']) assert.throws(()=>segundosReloj(h));
});
test('S3: una fila por segundo, orden, mezcla de medianoche, prioridades y marcador anual', () => {
  const {filas,avisos} = hoja();
  assert.deepEqual(avisos,[]);
  assert.deepEqual(filas.map(f=>f.segundo),[0,1,2,3,4,5]);
  const compartida = filas.find(f=>f.segundo===2);
  assert.equal(compartida.detalles.length,3);
  assert.equal(compartida.prioridad,'alta');
  assert.match(compartida.larga,/Vamos a investigar/);
  assert.match(compartida.contexto,/Reactores de fusión/);
  assert.match(compartida.quien,/Unión Estelar \(rojo\)/);
  assert.match(compartida.quien,/Liga Sabia \(azul\)/);
  const marcadores=filas.flatMap(f=>f.detalles).filter(f=>f.suceso==='marcador');
  assert.equal(marcadores.length,1); assert.match(marcadores[0].larga,/140 puntos/);
  assert.match(filas.find(f=>f.segundo===4).larga,/no aplicada/);
  assert.match(filas.find(f=>f.segundo===3).larga,/solicitada/);
});
test('S3: frases completas, tres variantes por tipo y nunca más de ocho palabras cortas', () => {
  for(const tipo of SUCESOS.map(s=>s[1]).concat(['marcador','decreto','discurso'])) {
    assert.equal(new Set(PLANTILLAS[tipo]).size,3,tipo);
    for(const p of PLANTILLAS[tipo]) assert(p.split(/\s+/).length<=8,p);
  }
  const sucesos = SUCESOS.map((s,i)=>({registro:'IA_SUCESO',tipo:s[1],segundo_real:3600+i,fecha:'2205.1.1',campos:{asiento:'1'}}));
  const {filas}=generarHoja({sucesos,inicio:'01:00:00'});
  assert.equal(filas.length,SUCESOS.length);
  for(const f of filas) for(const k of ['quien','corta','larga','contexto','prioridad']) {
    assert(f[k].trim()); assert(!/undefined|null|\[This|Lugar: \./.test(f[k]),f[k]);
  }
});
test('S3: aplicada exige confirmación; JSONL antiguo no inventa hora', () => {
  const sucesos=parsearSucesos(registro('12:00:00','colonia_fundada'));
  const base={tipo:'orden_aplicada',asiento:1,orden:{accion:'edicto',parametros:{clave:'mineria'}},hora:'2026-11-24T18:00:01.000Z'};
  const h=generarHoja({sucesos,inicio:'12:00:00',eventos:[base,{...base,hora:'2026-11-24T18:00:02.000Z',resultado:{resultado:'aplicada',confirmada:true}},{tipo:'decision',discurso:'Antiguo',asiento:1}]});
  assert.match(h.filas[1].larga,/sin confirmación/);
  assert.match(h.filas[2].larga,/; aplicada/);
  assert.equal(h.avisos.length,1);
  assert.throws(()=>parsearEventos('{bad}'),/línea 1/);
  assert.equal(parsearEventos(eventos.map(e=>JSON.stringify(e)).join('\n')).length,eventos.length);
});
test('S3: traducción oficial desde yml de muestra y decretos de la guía', async t => {
  const dir=await mkdtemp(path.join(aqui,'.s3-')); t.after(()=>rm(dir,{recursive:true,force:true}));
  await writeFile(path.join(dir,'muestra.yml'),yml);
  const l=await cargarLocalizaciones(dir);
  assert.equal(nombreLocalizado('ap_prueba',l),'Expansión mejorada');
  assert.match(nombreLocalizado('tech_ausente',l),/sin traducción/);
  assert.equal(nombreDecreto({accion:'postura',parametros:{tipo:'paz'}}),'Comerciantes pacíficos');
  assert.equal(nombreDecreto({accion:'politica',parametros:{grupo:'guerra',opcion:'ninguna'}}),'Guerras defensivas');
});
test('S3: HTML escapa datos y ofrece filtros, marca, zonas seguras y tabla adaptable', () => {
  const h=hoja(); h.filas[0].larga='<script>ataque</script>';
  const texto=hojaHtml(h);
  assert(texto.includes('&lt;script&gt;ataque&lt;/script&gt;'));
  assert(texto.includes('id="prioridad"')); assert(texto.includes('id="asiento"'));
  assert(texto.includes('data-asientos="1,2"'));
  assert(texto.includes('sitio.css')); assert(texto.includes('var(--titulos)')); assert(texto.includes('viewport-fit=cover'));
  assert(hojaMarkdown(h).includes('| Video | Fecha del juego |'));
});
test('S3: localización española conserva BOM y claves de la inglesa', () => {
  const e=[1,2,3].map(()=>({modelo:'bot',diseno:structuredClone(DISENO_POR_OMISION)}));
  const es=generarLocalizacion(e,'spanish'),en=generarLocalizacion(e);
  assert.equal(Buffer.from(es).subarray(0,3).toString('hex'),'efbbbf');
  assert(es.startsWith('\uFEFFl_spanish:'));
  assert.equal(es.replace('l_spanish:','l_english:'),en);
  assert.throws(()=>generarLocalizacion(e,'inventado'));
});
test('S3: todos los eventos del orquestador llevan ISO de reloj real', async () => {
  const inicio=Date.now();
  const r=await correrDecretos({participantes:['bot:cientifico','bot:conquistador','bot:pacifista'],partidas:1,semilla:73,adaptador:crearAdaptadorSimulado({semilla:73})});
  assert(r.eventos.length>100);
  for(const e of r.eventos) { assert.equal(new Date(e.hora).toISOString(),e.hora); assert(Date.parse(e.hora)>=inicio); }
});
test('S3: CLI genera hojas de extremo a extremo con log y JSONL sintéticos', async t => {
  const dir=await mkdtemp(path.join(aqui,'.s3-')); t.after(()=>rm(dir,{recursive:true,force:true}));
  await writeFile(path.join(dir,'game.log'),log); await writeFile(path.join(dir,'eventos.jsonl'),eventos.map(e=>JSON.stringify(e)).join('\n'));
  await mkdir(path.join(dir,'loc')); await writeFile(path.join(dir,'loc/muestra.yml'),yml);
  const r=await principal([`--log=${dir}/game.log`,`--eventos=${dir}/eventos.jsonl`,'--inicio=23:59:58',`--salida=${dir}/salida`,`--localizacion=${dir}/loc`]);
  assert.equal(r.segundos,6); assert.match(await readFile(path.join(dir,'salida/hoja.md'),'utf8'),/Reactores de fusión/);
  assert.match(await readFile(path.join(dir,'salida/hoja.html'),'utf8'),/web\/sitio.css/);
  await assert.rejects(principal(['--log=x']),/Falta/);
});
test('S3: mod generado coincide, claves provienen del juego y operadores de docs-juego', async t => {
  try {
    await access('C:/Program Files (x86)/Steam/steamapps/common/Stellaris');
    await access(fileURLToPath(new URL('../../../privado/stellaris-spike/docs-juego/effects.log',import.meta.url)));
  } catch { t.skip('Requiere las fuentes locales del juego y docs-juego para contrastar el mod'); return; }
  const r=await generarSucesos();
  const repo=fileURLToPath(new URL('../../../',import.meta.url));
  assert.equal(await readFile(path.join(repo,'stellaris-puente/mod/iapuente/events/ia_sucesos_eventos.txt'),'utf8'),r.eventos);
  assert.equal(await readFile(path.join(repo,'stellaris-puente/mod/iapuente/common/on_actions/ia_sucesos_on_actions.txt'),'utf8'),r.acciones);
  const efectos=await readFile(path.join(repo,'privado/stellaris-spike/docs-juego/effects.log'),'utf8');
  const triggers=await readFile(path.join(repo,'privado/stellaris-spike/docs-juego/triggers.log'),'utf8');
  for(const k of ['export_trigger_value_to_variable','change_variable','set_variable','multiply_variable','log','every_playable_country','carrier_event','starbase_event','country_event','first_contact_event','set_country_flag']) assert(new RegExp('^'+k+' -','m').test(efectos),k);
  for(const k of ['num_owned_colonies','controlled_systems','used_naval_capacity_integer','max_naval_capacity','fleet_power','last_increased_tech','has_tradition','has_ascension_perk','has_country_flag','has_global_flag','is_variable_set']) assert(new RegExp('^'+k+' -','m').test(triggers),k);
  assert(r.claves.tecnologias.length>600); assert(r.claves.tradiciones.length>200); assert(r.claves.ventajas.length>40);
  assert(!/\bscripted_effect\s*=/.test(r.eventos));
  assert(!r.eventos.includes('trigger = economy_power'));
  assert.match(r.eventos,/puntos_territorio=/);
  assert(parsearClausewitz(r.eventos).namespace === 'ia_sucesos');
  assert.match(r.eventos,/save_global_event_target_as = ia_s3_contador/);
});

test('S3: inicio junto a medianoche y milisegundos ISO no desplazan una fila', () => {
  const s=parsearSucesos(registro('00:00:01','colonia_fundada'));
  const h=generarHoja({sucesos:s,inicio:'23:59:59',eventos:[
    {tipo:'diseno',hora:'2026-11-25T06:00:01.900Z',asiento:1,diseno:{nombre:'Unión'}},
    {tipo:'decision',hora:'2026-11-25T06:00:02.100Z',asiento:1,discurso:'Seguimos.'},
  ]});
  assert.deepEqual(h.filas.map(f=>f.segundo),[2,3]);
  const previo=parsearSucesos(registro('23:59:59','colonia_fundada')+'\n'+registro('00:00:01','tecnologia'));
  const despues=generarHoja({sucesos:previo,inicio:'00:00:00'});
  assert.deepEqual(despues.filas.map(f=>f.segundo),[1]);
});
