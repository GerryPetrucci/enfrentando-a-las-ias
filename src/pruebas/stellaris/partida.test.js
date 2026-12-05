import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, writeFile, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { crearAdaptadorSimulado } from '../../stellaris/adaptador-simulado.js';
import { METODOS, crearAdaptadorStellaris } from '../../stellaris/adaptador-stellaris.js';
import { correrDecretos, asignarAsientos, puntuarFinal, crearLlamadorConTope } from '../../stellaris/orquestador-decretos.js';
import { SISTEMA, HASH_SISTEMA, construirPrompt, decretosOfrecidos, PROMPT_VERSION } from '../../stellaris/prompt-decretos.js';
import { CATALOGO_DECRETOS, CALENDARIO, describirDecreto, validarRespuestaVentana } from '../../stellaris/reglas-decretos.js';
import { CATALOGO_DISENO, DISENO_POR_OMISION, validarDiseno } from '../../stellaris/diseno-imperio.js';
import { crearObservacion } from '../../stellaris/observacion.js';
import { crearEscenario } from '../../stellaris/escenario.js';
import { responderBot } from '../../stellaris/bots.js';
import { leerArgumentos } from '../../stellaris/correr-stellaris.js';
import { estimarCosto } from '../../stellaris/estimar-costo.js';

const participantes = ['bot:cientifico','bot:conquistador','bot:pacifista'];
const carpeta = fileURLToPath(new URL('.',import.meta.url));
const correr = (o = {}) => correrDecretos({ participantes, partidas: 1, semilla: 73, adaptador: crearAdaptadorSimulado({ semilla: 73 }), ...o });
const temporal = async t => { const d = await mkdtemp(path.join(carpeta,'.s2b-')); t.after(() => rm(d,{ recursive:true,force:true })); return d; };

test('S2b: partida completa determinista, cinco decisiones y JSONL auditable', async () => {
  const [a,b] = await Promise.all([correr(), correr()]);
  // El reloj de auditoría cambia entre corridas; el estado jugado sigue siendo reproducible.
  const sinReloj = r => ({ ...r, eventos:r.eventos.map(({ hora, ...e }) => e) });
  assert.deepEqual(sinReloj(a),sinReloj(b));
  assert.equal(a.origen,'simulado');
  assert(a.eventos.every(e => e.origen === 'simulado'));
  assert.equal(a.eventos.filter(e => e.tipo==='prompt' && e.ventana==='V1').length,3);
  assert.equal(a.eventos.filter(e => e.tipo==='resultado').length,1);
  assert.equal(a.eventos.at(-1).tipo,'cierre');
  const anuales = new Set(a.eventos.filter(e=>e.tipo==='volcado').map(e=>e.volcado.fecha));
  assert(anuales.has('2200.01.01')); assert(anuales.has('2300.01.01')); assert.equal(anuales.size,101);
  for (const e of a.eventos.filter(e=>e.tipo==='prompt')) {
    assert.equal(e.hash_sistema,HASH_SISTEMA);
    assert.equal(createHash('sha256').update(e.sistema).digest('hex'),e.hash_sistema);
    const u = JSON.parse(e.usuario);
    assert(u.historial.every(h => h.ventana < e.ventana));
    if(e.ventana!=='V1') assert.equal(u.estado.fecha,CALENDARIO.find(v=>v.ventana===e.ventana).fecha);
  }
  for (const tipo of ['inicio','mod','diseno','respuesta','decision','orden_aplicacion','orden_solicitada','orden_aplicada','arbitro']) assert(a.eventos.some(e=>e.tipo===tipo),tipo);
  const ordenes = a.eventos.filter(e=>e.tipo==='orden_aplicacion');
  for(let i=1;i<ordenes.length;i++) assert.equal(ordenes[i].orden[0],ordenes[i-1].orden[1]);
  const serializado = a.eventos.map(e=>JSON.stringify(e)).join('\n');
  assert.deepEqual(serializado.split('\n').map(l=>JSON.parse(l)),a.eventos);
  assert.notDeepEqual(asignarAsientos(participantes,73),asignarAsientos(participantes,2));
});

test('S2b: prompt ASCII, calendario, listas completas y solo decretos verificados', () => {
  assert.equal(PROMPT_VERSION,'decretos-1.3'); assert(!/[^\x00-\x7f]/.test(SISTEMA));
  for(const v of CALENDARIO) if(v.fecha) assert(SISTEMA.includes(v.fecha));
  const ofrecidos = decretosOfrecidos();
  assert.equal(ofrecidos.length,22);
  for(const decreto of ofrecidos) { assert.equal(describirDecreto(decreto).valor.verificada,true); assert(SISTEMA.includes(JSON.stringify(decreto))); }
  const c = CATALOGO_DECRETOS;
  const todos = [...Object.keys(c.postura).map(tipo=>({accion:'postura',tipo})),
    ...Object.entries(c.politica).flatMap(([grupo,v])=>Object.keys(v.opciones).map(opcion=>({accion:'politica',grupo,opcion}))),
    ...Object.keys(c.edicto).map(clave=>({accion:'edicto',clave})),
    ...Object.keys(c.diplomacia).map(accion=>({accion,objetivo:2}))];
  for(const dec of todos) {
    try { describirDecreto(dec); assert(ofrecidos.some(o=>JSON.stringify(o)===JSON.stringify(dec))); }
    catch(e) { assert.equal(e.message,'no verificado'); assert(!SISTEMA.includes(JSON.stringify(dec))); }
  }
  for(const grupo of ['eticas','autoridades','civicos','clases','rasgos']) for(const [k,v] of Object.entries(CATALOGO_DISENO[grupo])) {
    assert(SISTEMA.includes(k),k);
    for(const campo of ['prohibe_eticas','requiere_alguna_etica','autoridades','excluye_claves']) for(const valor of v[campo]??[]) assert(SISTEMA.includes(valor),valor);
  }
  for(const texto of ['3-40','140','200','tres primeras','JSON ilegible','military_power','economy_power','naval','energia_mes','NO COPIES','sin coste','unidad','DOS respuestas invalidas']) assert(SISTEMA.includes(texto),texto);
});

test('prompt 1.3: los ejemplos no anclan (copiados no valen), describe el mapa y las reglas 1.1', () => {
  const ejemplo = marca => { const i = SISTEMA.indexOf('{', SISTEMA.indexOf(marca)); return JSON.parse(SISTEMA.slice(i, SISTEMA.indexOf('\n', i))); };
  const v1 = ejemplo('Ejemplo de FORMATO V1');
  assert.equal(validarDiseno(v1).valido, false);
  assert.notEqual(v1.autoridad, DISENO_POR_OMISION.autoridad);
  const v2 = ejemplo('Ejemplo de FORMATO V2-V5');
  assert(v2.decretos.every(d => d.accion !== 'firmar_paz' || d.objetivo === 0));
  assert(v2.decretos.every(d => d.accion !== 'edicto' || !(d.clave in CATALOGO_DECRETOS.edicto)));
  const { sistemas, hiperlaneas } = crearEscenario();
  assert(SISTEMA.includes(sistemas.length + ' sistemas') && SISTEMA.includes(hiperlaneas.length + ' hiperlineas'));
  for (const texto of ['Reglas decretos-1.1', '10 saltos', 'nunca los disenos V1', 'no se midio']) assert(SISTEMA.includes(texto), texto);
});

test('S2b: cada bot sano entrega diseños y decretos legales sobre fotos reales del simulador', async () => {
  const ad = crearAdaptadorSimulado(); const p = asignarAsientos(participantes,1);
  for(const x of p) { const r = validarDiseno(JSON.parse(responderBot(x.modelo.slice(4),{ventana:'V1',asiento:x.asiento}))); assert(r.valido,r.errores.join(';')); x.diseno=r.diseno; }
  const estado = crearObservacion(await ad.observar(),p);
  for(const ventana of ['V2','V3','V4','V5']) for(const x of p) {
    const r = validarRespuestaVentana(responderBot(x.modelo.slice(4),{ventana,asiento:x.asiento,estado}),{ventana,asiento:x.asiento,estado});
    assert.deepEqual(r.errores,[]);
  }
  for(const m of METODOS) assert.equal(typeof ad[m],'function');
});

test('S2b: bot roto pierde JSON tras un reintento, usa omisión V1 y conserva órdenes válidas', async () => {
  const r = await correr({participantes:['bot:roto','bot:cientifico','bot:pacifista']});
  const asiento = r.participantes.find(p=>p.modelo==='bot:roto').asiento;
  assert(r.eventos.find(e=>e.tipo==='diseno'&&e.asiento===asiento).omision);
  for(const ventana of ['V1','V2']) {
    assert.equal(r.eventos.filter(e=>e.tipo==='respuesta'&&e.ventana===ventana&&e.asiento===asiento).length,2);
    assert.equal(JSON.parse(r.eventos.find(e=>e.tipo==='prompt'&&e.ventana===ventana&&e.asiento===asiento&&e.intento===2).usuario).correccion,'JSON ilegible');
  }
  const d = r.eventos.find(e=>e.tipo==='decision'&&e.ventana==='V2'&&e.asiento===asiento);
  assert.deepEqual(d.aceptados,[]); assert.equal(d.errores[0].error,'JSON ilegible');
  const otro = r.eventos.find(e=>e.tipo==='decision'&&e.ventana==='V3'&&e.asiento===asiento);
  assert.equal(otro.aceptados.length,1); assert.equal(otro.errores.length,3);
});

test('S2b: respuestas guardadas reproducen partida y se exportan los tres prompts de cada ventana', async t => {
  const base = await correr(), dir = await temporal(t);
  for(const e of base.eventos.filter(e=>e.tipo==='respuesta')) {
    const destino=path.join(dir,e.ventana); await mkdir(destino,{recursive:true});
    await writeFile(path.join(destino,`asiento-${e.asiento}.txt`),e.cruda);
  }
  let api=0;
  const r = await correr({respuestas:dir,llamar:()=>{api++;throw Error('No llamar');}});
  assert.equal(api,0); assert.deepEqual(r.clasificacion,base.clasificacion);
  for(const v of ['V1','V2','V3','V4','V5']) assert.equal((await readdir(path.join(dir,v))).filter(n=>n.endsWith('.prompt.json')).length,base.eventos.filter(e=>e.tipo==='prompt'&&e.ventana===v).length);
  const archivo = path.join(dir,'V1','asiento-1.prompt.json');
  const p = JSON.parse(await readFile(archivo,'utf8')); assert.equal(p.hash_sistema,HASH_SISTEMA);
  await writeFile(archivo,'otro prompt');
  await assert.rejects(correr({respuestas:dir}),/incompatible/);
});

test('S2b: modo guardadas manual exporta ventana antes de pedir respuesta y corrección exacta', async t => {
  const dir=await temporal(t), base=await correr({participantes:['bot:roto','bot:cientifico','bot:pacifista']});
  let pedidos=0;
  const esperarOperador=async texto=>{
    pedidos++;
    const m=/Guardar respuesta literal en (.+) y pulsar Enter/.exec(texto); assert(m);
    const archivo=m[1], ventana=path.basename(path.dirname(archivo)), asiento=Number(/asiento-(\d)/.exec(archivo)[1]), intento=archivo.includes('.correccion')?2:1;
    assert.equal((await readdir(path.dirname(archivo))).filter(n=>n.endsWith('.prompt.json')&&!n.includes('correccion')).length,3);
    const e=base.eventos.find(e=>e.tipo==='respuesta'&&e.ventana===ventana&&e.asiento===asiento&&e.intento===intento);
    await writeFile(archivo,e.cruda);
  };
  const r=await correr({participantes:['bot:roto','bot:cientifico','bot:pacifista'],respuestas:dir,esperarOperador});
  assert(pedidos>=15); assert.deepEqual(r.clasificacion,base.clasificacion);
});

test('S2b: modelo etiquetado en chats no requiere modo pago ni inicia API', async t=>{
  const dir=await temporal(t);
  let llamadas=0;
  await assert.rejects(correr({participantes:['modelo:uno','modelo:dos','modelo:tres'],respuestas:dir,llamar:()=>{llamadas++;}}),/operador/);
  assert.equal(llamadas,0);
  // Cada prompt se exporta como JSON y como texto único para pegar en un chat.
  const archivos=(await readdir(path.join(dir,'V1'))).sort();
  assert.deepEqual(archivos,[1,2,3].flatMap(a=>[`asiento-${a}.pegar.txt`,`asiento-${a}.prompt.json`]));
  const pegar=await readFile(path.join(dir,'V1','asiento-1.pegar.txt'),'utf8'), json=JSON.parse(await readFile(path.join(dir,'V1','asiento-1.prompt.json'),'utf8'));
  assert.equal(pegar,'[INSTRUCCIONES DEL SISTEMA]\n'+json.sistema+'\n\n[MENSAJE DEL USUARIO]\n'+json.usuario+'\n');
});

test('S2b: seguros CLI y motor rechazan pago incompleto antes de tocar adaptador o proveedor', async()=>{
  for(const opciones of [{},{modo:'pago'},{topeUsd:2},{modo:'pago',topeUsd:0},{modo:'pago',topeUsd:Infinity}]) {
    let tocado=false;
    await assert.rejects(correr({participantes:['modelo:x','bot:cientifico','bot:pacifista'],adaptador:{info:()=>{tocado=true;}},...opciones}),/modo=pago/);
    assert.equal(tocado,false);
  }
  const args=['--adaptador=simulado','--participantes=modelo:x,modelo:y,modelo:z','--partidas=1'];
  assert.throws(()=>leerArgumentos(args),/modo=pago/);
  assert.throws(()=>leerArgumentos([...args,'--modo=pago','--tope-usd=2']),/tarifas/);
  assert.throws(()=>leerArgumentos(['--adaptador=simulado']),/partidas=1/);
  assert.throws(()=>leerArgumentos(['--adaptador=simulado','--partidas=2']),/partidas=1/);
  // Real sin --sav-final es válido (se detecta solo); una ruta con otro nombre no.
  assert.equal(leerArgumentos(['--adaptador=real','--partidas=1']).adaptador,'real');
  assert.throws(()=>leerArgumentos(['--adaptador=real','--partidas=1','--sav-final=C:/x/otro.sav']),/sav-final/);
  assert.equal(leerArgumentos(['--adaptador=real','--partidas=1','--operador=auto']).operador,'auto');
  assert.throws(()=>leerArgumentos(['--adaptador=simulado','--partidas=1','--operador=auto']),/operador/);
  assert.equal(leerArgumentos(['--adaptador=real','--partidas=1','--respuestas=x','--esperar=archivos']).esperar,'archivos');
  assert.throws(()=>leerArgumentos(['--adaptador=real','--partidas=1','--esperar=archivos']),/respuestas/);
  const p=spawnSync(process.execPath,['src/stellaris/correr-stellaris.js',...args],{encoding:'utf8'});
  assert.equal(p.status,1); assert.match(p.stderr,/modo=pago/);
});

test('S2b: presupuesto se reserva antes de tres consultas concurrentes y del reintento', async()=>{
  let llamadas=0;
  const llamar=crearLlamadorConTope({modo:'pago',topeUsd:0.02,tarifas:{x:{entrada:1,salida:1}},llamar:async()=>{llamadas++;return {texto:'{}'};}});
  const r=await Promise.allSettled([1,2,3].map(()=>llamar({modelo:'x',sistema:'s',usuario:'u'})));
  assert.equal(llamadas,1); assert.equal(r.filter(x=>x.status==='rejected').length,2);
  await assert.rejects(llamar({modelo:'x',sistema:'s',usuario:'u'}),/Tope USD/);
  await assert.rejects(llamar({modelo:'sin-tarifa',sistema:'s',usuario:'u'}),/tarifa/);
});

test('S2b: final respeta desempates, empates exactos y eliminaciones permanentes', ()=>{
  const p=asignarAsientos(participantes,1).map(p=>({...p,diseno:DISENO_POR_OMISION}));
  const sav={fecha:'2300.1.1',imperios:[1,2,3].map(n=>({ia_asiento:n,victory_score:100,military_power:n===1?20:30,economy_power:n}))};
  assert.deepEqual(puntuarFinal(sav,p,[]).map(x=>x.asiento),[3,2,1]);
  const eliminaciones=[{asiento:3,fecha:'2250.01.01'},{asiento:2,fecha:'2270.01.01'}];
  assert.deepEqual(puntuarFinal(sav,p,eliminaciones).map(x=>x.asiento),[1,2,3]);
  sav.imperios.forEach(x=>{x.military_power=1;x.economy_power=1;});
  assert.deepEqual(puntuarFinal(sav,p,[]).map(x=>x.puesto),[1,1,1]);
  sav.imperios[0].victory_score=null;
  assert.throws(()=>puntuarFinal(sav,p,[]),/ausente/);
  assert.throws(()=>puntuarFinal({...sav,fecha:'2299.1.1'},p,[]),/2300/);
});

test('S2b: eliminación anual evita llamadas posteriores, incluso si reaparece el asiento', async()=>{
  const ad=crearAdaptadorSimulado({semilla:73}), avanzar=ad.avanzar.bind(ad);
  const alterar=f=>{ if(Number(f.fecha.slice(0,4))>=2206&&Number(f.fecha.slice(0,4))<2250) f.filas[0].planetas=0; return f; };
  const observar=ad.observar.bind(ad); ad.observar=async()=>alterar(await observar());
  const consumir=ad.consumirVolcados.bind(ad); ad.consumirVolcados=()=>consumir().map(alterar);
  ad.avanzar=async o=>{const r=await avanzar(o);alterar(r.observacion);return r;};
  const r=await correr({adaptador:ad,participantes:['bot:cientifico','bot:cientifico','bot:cientifico']});
  assert.equal(r.eliminaciones[0].fecha,'2206.01.01');
  assert(!r.eventos.some(e=>e.tipo==='prompt'&&e.asiento===1&&['V3','V4','V5'].includes(e.ventana)));
  assert.equal(r.clasificacion.at(-1).asiento,1);
});

test('S2b: no se decide con fecha rebasada y el cierre ocurre ante bloqueo', async()=>{
  const ad=crearAdaptadorSimulado(), avanzar=ad.avanzar.bind(ad); let cerrado=false;
  ad.avanzar=async o=>{await avanzar(o);return avanzar(o);};
  // Sin volcado anual del 1 de enero no hay foto exacta: pasarse de la fecha debe bloquear.
  ad.consumirVolcados=()=>[];
  ad.cerrar=async()=>{cerrado=true;return {cerrado:true};};
  const eventos=[];
  await assert.rejects(correr({adaptador:ad,registrar:e=>{eventos.push(e);}}),/rebasada/);
  assert(cerrado);assert(eventos.some(e=>e.tipo==='bloqueo'));assert(!eventos.some(e=>e.tipo==='decision'));
});

test('captura de ventana: pasarse de la fecha con volcado anual exacto decide con la foto del 1 de enero y lo registra', async()=>{
  const ad=crearAdaptadorSimulado(), avanzar=ad.avanzar.bind(ad);
  ad.avanzar=async o=>{await avanzar(o);return avanzar(o);};
  const eventos=[];
  await correr({adaptador:ad,registrar:e=>{eventos.push(e);}});
  const capturas=eventos.filter(e=>e.tipo==='captura_ventana');
  assert(capturas.length>=1);
  for(const c of capturas) assert(c.dias_despues>0);
  const ventanas=eventos.filter(e=>e.tipo==='volcado'&&e.fuente==='ventana').map(e=>e.volcado.fecha);
  assert.deepEqual(ventanas,['2205.01.01','2230.01.01','2255.01.01','2280.01.01']);
});

test('S2b: registro de ambos JSON erróneos, esquema incorrecto sin reintento, foto simultánea', async()=>{
  const porVentana=new Map(); let mod=false, consultando=0, maximo=0;
  const r=await correr({participantes:['modelo:x','modelo:y','modelo:z'],modo:'pago',topeUsd:100,
    tarifas:Object.fromEntries(['x','y','z'].map(k=>[k,{entrada:1,salida:1}])),
    escribirMod:async entradas=>{assert.equal(entradas.length,3);mod=true;return {};},
    llamar:async p=>{
      consultando++;maximo=Math.max(maximo,consultando);await new Promise(r=>setTimeout(r,1));consultando--;
      const u=JSON.parse(p.usuario);
      if(u.ventana==='V1') return {texto:JSON.stringify(DISENO_POR_OMISION)};
      assert(mod); const fotos=porVentana.get(u.ventana)??[];fotos.push(JSON.stringify(u.estado));porVentana.set(u.ventana,fotos);
      return {texto:JSON.stringify({decretos:[],discurso:'',extra:true})};
    }});
  assert.equal(maximo,3);
  for(const fotos of porVentana.values()) { assert.equal(fotos.length,3);assert.equal(new Set(fotos).size,1); }
  assert.equal(r.eventos.filter(e=>e.tipo==='respuesta').length,15);
  assert(r.eventos.filter(e=>e.tipo==='decision').every(e=>e.errores.length===1));
});

test('S2b: estimación usa cada prompt efectivo, tres tarifas y salida explícita', async()=>{
  const r=await correr();
  const tarifas=['uno','dos','tres'].map(modelo=>({modelo,entrada:1,salida:5}));
  const e=estimarCosto(r.eventos,tarifas,{salidaPorLlamada:512});
  assert.equal(e.llamadas.length,r.eventos.filter(e=>e.tipo==='prompt').length);
  assert.equal(e.hash_sistema,HASH_SISTEMA);
  assert.equal(e.total_usd,e.modelos.reduce((s,m)=>s+(m.entrada+5*m.salida)/1e6,0));
  assert(e.llamadas.every(p=>p.sistema===e.llamadas[0].sistema));
  assert.throws(()=>estimarCosto(r.eventos,tarifas.slice(1)),/tres modelos/);
});

test('S2b: CLI persiste JSONL determinista en dos corridas separadas', async t=>{
  const dir=await temporal(t);
  for(const nombre of ['a','b']) {
    const r=spawnSync(process.execPath,['src/stellaris/correr-stellaris.js','--adaptador=simulado','--partidas=1','--semilla=73',`--salida=${path.join(dir,nombre)}`],{encoding:'utf8'});
    assert.equal(r.status,0,r.stderr);assert.equal(JSON.parse(r.stdout).origen,'simulado');
  }
  const a=await readFile(path.join(dir,'a','eventos.jsonl'),'utf8');
  const sinReloj = texto => texto.trim().split('\n').map(l => {
    const { hora, ...evento } = JSON.parse(l);
    assert.equal(new Date(hora).toISOString(),hora);
    return evento;
  });
  assert.deepEqual(sinReloj(a),sinReloj(await readFile(path.join(dir,'b','eventos.jsonl'),'utf8')));
  const eventos=a.trim().split('\n').map(l=>JSON.parse(l));
  assert.equal(eventos.at(-1).tipo,'cierre');
  assert(eventos.find(e=>e.tipo==='resultado'));
});

test('S2b: rama real genera mod, espera al operador y exige arbitraje sin iniciar el juego', async()=>{
  const ad=crearAdaptadorSimulado({semilla:73}), info=ad.info.bind(ad);let mod=false,espera=false;
  ad.info=async()=>({...await info(),origen:'puente'});
  const r=await correr({adaptador:ad,
    escribirMod:async (entradas,o)=>{assert.equal(entradas.length,3);assert.equal(o.simular,false);mod=true;return {};},
    esperarOperador:async texto=>{assert(mod);assert.match(texto,/ia_modelo_1/);assert.match(texto,/observe/);espera=true;}});
  assert(espera);assert.equal(r.origen,'real');assert(r.eventos.every(e=>e.origen==='real'));
});

test('S2b: buffer real descarta partidas antiguas y conserva todos los anuales posteriores', async()=>{
  const bloques=[
    {volcados:[{fecha:'2299.1.1',filas:[]}]},
    {volcados:[{fecha:'2200.1.1',filas:[]}]},
    {volcados:[{fecha:'2201.1.1',filas:[]},{fecha:'2202.1.1',filas:[]}]},
    {volcados:[{fecha:'2202.1.2',filas:[]}]},
  ];
  const ad=crearAdaptadorStellaris({escribirOrdenes:async()=>{},invocarInyector:async()=>{},leerLog:async()=>bloques.shift()??{volcados:[]}});
  await ad.observar();
  assert.deepEqual(ad.consumirVolcados().map(v=>v.fecha),['2200.1.1']);
  await ad.observar();
  assert.deepEqual(ad.consumirVolcados().map(v=>v.fecha),['2201.1.1','2202.1.1','2202.1.2']);
  assert.deepEqual(ad.consumirVolcados(),[]);
});

test('S2b: límites y errores anunciados por el prompt coinciden con el motor', async()=>{
  const ad=crearAdaptadorSimulado(), estado=await ad.observar();
  const validar=(r,v='V3')=>validarRespuestaVentana(r,{ventana:v,asiento:1,estado});
  const dec={accion:'postura',tipo:'ciencia'};
  assert.equal(validar({decretos:[dec],discurso:'x'.repeat(200)}).errores.length,0);
  const largo=validar({decretos:[dec],discurso:'x'.repeat(201)});
  assert.equal(largo.aceptados.length,1);assert.equal(largo.discurso,'');
  assert.equal(validar({decretos:[],discurso:''}).errores.length,0);
  const repetido=validar({decretos:[{accion:'declarar_guerra',objetivo:2},{accion:'firmar_paz',objetivo:2},dec],discurso:''},'V2');
  assert.equal(repetido.errores[0].error,'Guerra no permitida en V2');
  assert.match(repetido.errores[1].error,/Familia repetida/);assert.deepEqual(repetido.aceptados,[dec]);
  for(const [campo,longitud] of [['nombre',40],['lema',140]]) {
    const d=structuredClone(DISENO_POR_OMISION);d[campo]='a'.repeat(longitud);assert(validarDiseno(d).valido);
    d[campo]+='a';assert(!validarDiseno(d).valido);
  }
});

test('S2b: un error concurrente espera respuestas restantes y registra bloqueo antes del cierre', async()=>{
  const eventos=[];let terminado=0;
  await assert.rejects(correr({participantes:['modelo:x','modelo:y','modelo:z'],modo:'pago',topeUsd:100,
    tarifas:Object.fromEntries(['x','y','z'].map(k=>[k,{entrada:1,salida:1}])),
    registrar:e=>{eventos.push(e);if(e.tipo==='cierre')assert.equal(terminado,2);},
    llamar:async p=>{if(p.modelo==='x')throw Error('Fallo inyectado');await new Promise(r=>setTimeout(r,5));terminado++;return {texto:JSON.stringify(DISENO_POR_OMISION)};}}),/Fallo inyectado/);
  assert.equal(eventos.at(-1).tipo,'cierre');assert.equal(eventos.at(-2).tipo,'bloqueo');
});

test('un asiento que desaparece del volcado (conquistado y borrado por el juego) queda eliminado por ausencia y la partida sigue', async()=>{
  const ad=crearAdaptadorSimulado({semilla:73}), avanzar=ad.avanzar.bind(ad), consumir=ad.consumirVolcados?.bind(ad);
  const sinDos=v=>(Number(String(v.fecha).slice(0,4))>=2240?{...v,filas:v.filas.filter(f=>f.asiento!==2)}:v);
  ad.avanzar=async o=>{const r=await avanzar(o);return {...r,observacion:sinDos(r.observacion)};};
  if(consumir)ad.consumirVolcados=()=>consumir().map(sinDos);
  const eventos=[];
  const r=await correr({adaptador:ad,registrar:e=>{eventos.push(e);}});
  const e=eventos.find(x=>x.tipo==='eliminacion'&&x.asiento===2);
  assert.equal(e.motivo,'ausente_del_volcado');
  assert.ok(Number(e.fecha.slice(0,4))>=2240);
  assert.ok(r.eliminaciones.some(x=>x.asiento===2));
});
