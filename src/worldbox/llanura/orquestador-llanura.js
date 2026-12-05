import { randomUUID } from 'node:crypto';
import { comprobarAdaptador, normalizarTerminal } from '../adaptador.js';
import { ESPERAR, registrarUso, validarAccion, validarRespuesta } from '../contrato-acciones.js';
import { crearTelemetria } from '../telemetria.js';
import { conTiempo, copiar, entero, exigir, hash, normalizarError, ErrorArena, ERRORES_TECNICOS } from '../util.js';
import { ACCIONES_REAL } from '../reglas.js';
import { canonico } from '../util.js';
import { resumenCivilizacion } from '../era/observacion-era.js';
import { crearLineaTiempo, describirEventoJuego } from '../era/linea-tiempo.js';
import { CATALOGO_ERA, INTERVENCION, NINGUNO, PRESUPUESTO_PUNTOS, accionesIntervencion, eleccionPorDefecto, idJuegoRaza, limiteEtapa, nombreAccionEtapa, opcionesControlEra, reglasEtapa } from '../era/reglas-era.js';
import { PROMPT_VERSION_LLANURA, RULES_VERSION_LLANURA, calendarioLlanura, evaluarInicio, resolverPartidaLlanura, totalLlamadasLlanura, validarPartidaLlanura } from './reglas-llanura.js';
import { construirPromptLlanura, construirSistemaLlanura } from './prompt-llanura.js';
import { clasificarLlanura, puntuarLlanura } from './puntaje-llanura.js';

const CORTES = ['presupuesto', 'presupuesto_excedido', 'limite_tokens', 'tarifa_requerida'];
const BIOMA_NINGUNO = 'biome_grass'; // «ninguno» se pinta como pasto (prompt-llanura.js)

// Ciclo del formato «llanura» (docs/worldbox-llanura.md): eleccion inicial a ciegas -> mundo llano con muro -> anos -> intervenciones de desarrollo ->
// caida del muro y guerra por regla -> intervenciones de guerra -> fin. Una eliminacion NO termina la partida mientras sigan vivas 2 o mas civilizaciones.
// Nada rompe la partida: una respuesta invalida recibe UNA correccion y despues la jugada por defecto; un fallo tecnico pierde la llamada sin infraccion.
// Una partida cortada por presupuesto, tokens, tiempo o puente termina `completo:false` con su ultimo estado confirmado.
// Presentacion para grabar (camara lejos, interfaz oculta, preludio con cuenta atras, espera final): minima, la usa el plan de video por tramos (privado/planes/
// worldbox-video-por-tramos-plan-2026-11-18.md). Sin `presentacion` no se toca nada. Los marcadores visuales de la capa de OBS siguen siendo la etapa 4.
export async function correrLlanura({ adaptador, participantes, pasarela, semilla = 1, partida: partidaEntrada, presupuesto = 0, maxTokens = 1_000_000, maxTiempoMs, timeoutMs,
  competitionId = randomUUID(), runId = randomUUID(), telemetria, ahora = Date.now, observador, presentacion, reinos, lineaTiempo, cat = CATALOGO_ERA, timeoutAvanceMs, guerraDesde, muestreoAnios = 10, primero = null } = {}) {
  const p = resolverPartidaLlanura({ ...partidaEntrada, maxTiempoMs: maxTiempoMs ?? partidaEntrada?.maxTiempoMs, timeoutMs: timeoutMs ?? partidaEntrada?.timeoutMs });
  validarPartidaLlanura(p);
  exigir(Array.isArray(participantes) && participantes.length >= 2 && participantes.length <= 4 && participantes.length === p.regiones && new Set(participantes.map(x => x?.id)).size === participantes.length, 'argumento_invalido');
  exigir(participantes.every(x => /^[a-zA-Z0-9_-]{1,40}$/.test(x.id) && typeof x.modelo === 'string' && (typeof x.decidir === 'function' || pasarela)), 'argumento_invalido');
  // muestreoAnios: cada cuantos anios se registra el estado (por omision 10; 1 para estudiar la guerra corta de cerca). Solo el registro: no cambia el juego ni el prompt.
  exigir(entero(muestreoAnios, 1, 100), 'argumento_invalido');
  // primero: diagnostico del sesgo de asiento (20-11-2026). Fija que asiento ejecuta primero en TODAS las intervenciones; null = rotacion normal.
  exigir(primero === null || participantes.some(x => x?.id === primero), 'argumento_invalido');
  exigir(entero(semilla, 0, 2147483647) && Number.isFinite(presupuesto) && presupuesto >= 0 && entero(maxTokens, 1, 1e9) && entero(p.maxTiempoMs, 1, 86_400_000) && entero(p.timeoutMs, 1, 3_600_000), 'argumento_invalido');
  const log = telemetria ?? await crearTelemetria();
  const linea = lineaTiempo ?? crearLineaTiempo({ ahora });
  // Las llamadas de un hito corren a la vez: el registro se escribe SIEMPRE en orden (una cola), para que el archivo y la lista en memoria coincidan.
  let colaLog = Promise.resolve();
  const reg = e => { const q = colaLog.then(() => log.registrar(e)); colaLog = q.catch(() => {}); return q; };
  const inicioMs = ahora();
  const pausas = { ms: 0 };   // esperas de la presentacion (preludio, espera final): no cuentan contra el tiempo maximo
  const transcurrido = () => ahora() - inicioMs - pausas.ms;
  const sinContar = async fn => { const t0 = ahora(); try { return await fn(); } finally { pausas.ms += Math.max(0, ahora() - t0); } };
  const pres = presentacion ?? null, dormir = pres?.dormir ?? (ms => new Promise(r => setTimeout(r, ms)));
  const plazo = () => Math.max(1, Math.min(p.timeoutMs, p.maxTiempoMs - transcurrido()));
  const llamarAdaptador = (fn, ms) => conTiempo(fn, ms ?? plazo());
  const ids = participantes.map(x => x.id), otros = id => ids.filter(x => x !== id);
  const nombreModelo = id => observador?.nombre?.(id) ?? id;
  const calendario = calendarioLlanura(p), total = totalLlamadasLlanura(p);
  const penal = Object.fromEntries(ids.map(id => [id, 0])), usos = Object.fromEntries(ids.map(id => [id, {}]));
  const elec = Object.fromEntries(ids.map(id => [id, { raza: null, mineral: null, bioma: null }]));
  let info, estadoJuego = null, costo = 0, tokens = 0, corte = null, iniciado = false, completo = false, razon = 'limite_anios', desde = 0, guerraDeclarada = false, guerraActiva = false, pazVista = false;
  let velocidadActual = null, fasePartida = 'desarrollo', hayMuro = true, anioCaida = null, anunciadasReales = new Set(), ultimoSnapshot = 0, ultimosPuntos = {};
  const eliminaciones = [], anomalias = [];
  const sistema = construirSistemaLlanura(p, cat), sistemaHash = hash(sistema);
  const retocar = async (clave, datos) => { if (!pres || info?.capacidades?.[clave] !== true || typeof adaptador[clave] !== 'function') return; try { await conTiempo(() => adaptador[clave](datos), Math.min(p.timeoutMs, 10000)); } catch { /* sin camara o interfaz se graba igual */ } };
  const avisar = async e => { if (!observador?.emitir) return; try { await observador.emitir({ puntos: puntosActuales(), elegidos: elec, ...e }); } catch { /* el observador nunca detiene la partida */ } };

  const vistaCivs = () => estadoJuego?.civilizaciones.map(c => ({ ...c })) ?? [];
  // Diagnostico del puente (muertes por causa, fuego por mitad): solo al registro, nunca a la observacion del modelo.
  const diagnostico = () => (estadoJuego?.diagnostico ? { diagnostico: copiar(estadoJuego.diagnostico) } : {});
  const puntosActuales = () => estadoJuego ? puntuarLlanura(vistaCivs(), penal) : {};
  const clasificar = () => clasificarLlanura({ civs: vistaCivs(), eliminaciones, infracciones: penal });
  async function refrescar() {
    const antes = estadoJuego, previos = ultimosPuntos;
    const e = await llamarAdaptador(() => adaptador.era.estado(desde));
    exigir(e.hay_era && e.civilizaciones.length === ids.length && ids.every(id => e.civilizaciones.some(c => c.id === id)), 'respuesta_invalida');
    estadoJuego = e; desde = e.siguiente_evento;
    for (const ev of e.eventos) registrarEventoJuego(ev);
    // Una civilizacion que estaba viva y ya no lo esta: se anota UNA vez, con los puntos que tenia justo antes y su puesto definitivo.
    const caidas = antes ? e.civilizaciones.filter(c => !c.vivo && antes.civilizaciones.find(a => a.id === c.id)?.vivo) : [];
    for (const c of caidas) eliminaciones.push({ id: c.id, anio: e.anio, puntos_previos: previos[c.id] ?? 0 });
    if (caidas.length) {
      const filas = clasificar();
      for (const c of caidas) {
        const fila = filas.find(f => f.id === c.id);
        await reg({ tipo: 'civilizacion_eliminada', competition_id: competitionId, run_id: runId, id: c.id, anio: e.anio, puesto: fila.puesto, causa: guerraDeclarada ? 'guerra' : 'antes_de_la_guerra', puntos_previos: previos[c.id] ?? 0 });
      }
    }
    ultimosPuntos = puntosActuales();
    return e;
  }
  function registrarEventoJuego(ev) {
    if (ev.tipo === 'guerra_declarada' && ev.faccion_a && ev.faccion_b && ev.faccion_a !== ev.faccion_b) { guerraActiva = true; pazVista = false; }
    if (ev.tipo === 'guerra_terminada') { pazVista = true; guerraActiva = false; }
    const d = describirEventoJuego(ev, id => nombreModelo(id));
    if (d) linea.registrar({ ...d, anio: ev.anio, t_juego_s: ev.t_juego_s, evento_juego: ev.tipo });
    if (ev.tipo === 'muro_puesto') hayMuro = true; if (ev.tipo === 'muro_quitado') hayMuro = false;
  }

  // ------------------------------------------------------------ una llamada a un participante (con UNA correccion)
  async function pedir(participante, llamada, datos, reglas, maxAcc, evaluar) {
    let correccion = null, ultimo = null;
    for (let intento = 0; intento <= 1; intento++) {
      const prompt = construirPromptLlanura(p, { ...datos, correccion }, cat);
      const inicioLlamada = ahora();
      let r;
      if (participante.decidir) {
        try { r = { texto: await conTiempo(signal => participante.decidir({ llamada, presupuesto: datos.presupuesto, observation: { tu: datos.tu, rivales: datos.rivales, observacion: datos.observacion }, correccion, acciones: reglas, rival_id: otros(participante.id)[0], rivales_ids: otros(participante.id), prompt, signal }), plazo()) }; }
        catch (e) { r = { texto: '', error_type: normalizarError(e).codigo }; }
        r = { request_id: randomUUID(), latency_ms: Math.max(0, ahora() - inicioLlamada), input_tokens: 0, output_tokens: 0, cost: 0, cost_source: 'reportado', retry_count: 0, ...r };
      } else r = await pasarela.decidir({ modelo: participante.modelo, sistema: prompt.sistema, usuario: prompt.usuario, maxAcciones: maxAcc, razonamiento: participante.razonamiento ?? null, limiteMs: plazo(), limiteTokens: maxTokens - tokens });
      costo += r.cost; tokens += r.input_tokens + r.output_tokens;
      const v = validarRespuesta(r.texto, { maxAcciones: maxAcc });
      const error = r.error_type ?? null;
      let errores = [], evaluacion = null;
      const cortePropio = CORTES.includes(error) ? error : costo > presupuesto + 1e-12 ? 'presupuesto_excedido' : tokens > maxTokens ? 'limite_tokens' : transcurrido() >= p.maxTiempoMs ? 'limite_tiempo' : null;
      if (error && (ERRORES_TECNICOS.has(error) || cortePropio)) errores = [];
      else if (error || !v.ok) errores = [{ codigo: error ?? v.error, detalle: 'La respuesta no es un JSON válido con actions (arreglo) y reasoning_summary (cadena de hasta 240 caracteres), o fue cortada.' }];
      else { evaluacion = evaluar(v.acciones); errores = evaluacion.errores; }
      const tecnico = (error && ERRORES_TECNICOS.has(error)) || cortePropio;
      const ok = !tecnico && errores.length === 0;
      const sinCorreccion = { ...datos }; delete sinCorreccion.correccion;
      await reg({ tipo: 'decision', competition_id: competitionId, run_id: runId, turn_number: llamada.numero, participant_id: participante.id, model_id: participante.modelo, prompt_version: PROMPT_VERSION_LLANURA, rules_version: RULES_VERSION_LLANURA,
        observation_hash: hash(sinCorreccion), observation: copiar(sinCorreccion), request_id: r.request_id, latency_ms: r.latency_ms, action_raw: typeof r.texto === 'string' ? r.texto : (JSON.stringify(r.texto) ?? ''),
        action_validated: ok || evaluacion ? (evaluacion?.validadas ?? []) : [ESPERAR], execution_result: [{ resultado: ok ? 'aceptada' : 'rechazada', codigo: ok ? 'ok' : (errores[0]?.codigo ?? error ?? 'tecnico') }], input_tokens: r.input_tokens, output_tokens: r.output_tokens, cost: r.cost,
        cost_source: r.cost_source, score_delta: 0, world_snapshot_ref: hash(vistaCivs().map(resumenCivilizacion)), error_type: tecnico ? (cortePropio ?? error) : (errores[0]?.codigo ?? null), retry_count: r.retry_count, timestamp: new Date(ahora()).toISOString(),
        sistema_hash: sistemaHash, prompt_hash: hash({ sistema: prompt.sistema, usuario: prompt.usuario }), llamada, intento, correccion: correccion !== null, errores, intentos: r.intentos ?? [], razonamiento_efectivo: r.razonamiento_efectivo ?? null, anio: estadoJuego?.anio ?? 1 });
      ultimo = { r, v, errores, evaluacion, tecnico, corte: cortePropio, error, ok };
      if (cortePropio) { corte ??= cortePropio; return ultimo; }
      if (ok || tecnico || intento === 1) return ultimo;
      correccion = { intento_anterior: String(r.texto ?? '').slice(0, 1500), errores: errores.slice(0, 12) };
    }
    return ultimo;
  }
  const hitoBase = (numero, tipo, extra = {}) => ({ numero, de: total, tipo, ...extra });
  const textoCorto = acciones => observador?.texto?.(acciones) ?? acciones.map(a => a.action).join(', ');

  // ------------------------------------------------------------ eleccion inicial (a ciegas y simultanea)
  const evaluarEleccionInicial = acciones => {
    const reglas = reglasEtapa(1, cat);
    if (acciones.length !== 1) return { errores: [{ codigo: 'numero_de_acciones', detalle: 'Debe ser UNA sola acción.' }], validadas: [] };
    const val = validarAccion(acciones[0], { acciones: reglas, turno: 1, puntos: 0 });
    if (!val.ok || acciones[0].action !== nombreAccionEstapa1) return { errores: [{ codigo: val.ok ? 'accion_no_permitida' : val.error, detalle: `La acción debe ser ${nombreAccionEstapa1} con exactamente los parámetros de su esquema y valores de las listas.` }], validadas: [] };
    const ev = evaluarInicio(acciones[0].parameters, cat);
    return { errores: ev.errores, validadas: [acciones[0]], eleccion: ev.eleccion, costo: ev.costo };
  };
  const nombreAccionEstapa1 = nombreAccionEtapa(1);
  async function eleccionInicial() {
    const llamada = hitoBase(1, 'eleccion', { fase: 'inicio' });
    await avisar({ fase: 'pensando', pensando: ids, llamada, fase_era: 'inicio', etapa: 'Elección inicial' });
    const datos = { llamada, anio: 0, presupuesto: { puntos_eleccion: limiteEtapa(1) }, tu: null, rivales: [], observacion: null };
    const res = await Promise.all(participantes.map(x => pedir(x, llamada, datos, reglasEtapa(1, cat), 1, evaluarEleccionInicial)));
    const resultado = {};
    participantes.forEach((x, i) => {
      const r = res[i];
      let eleccion, acciones;
      if (r.ok) { eleccion = r.evaluacion.eleccion; acciones = r.evaluacion.validadas; }
      else {
        // Jugada por defecto: determinista. Cada elemento invalido cuenta una infraccion; un fallo tecnico, ninguna.
        const params = r.v?.ok && r.v.acciones?.[0]?.action === nombreAccionEstapa1 ? r.v.acciones[0].parameters : null;
        eleccion = eleccionPorDefecto(1, params, cat);
        if (!r.tecnico) penal[x.id] += Math.max(1, r.errores.length);
        acciones = [{ action: nombreAccionEstapa1, parameters: { raza: eleccion.raza, mineral: eleccion.mineral, bioma: eleccion.bioma ?? NINGUNO } }];
      }
      Object.assign(elec[x.id], eleccion);
      resultado[x.id] = { eleccion, acciones, razon: r.ok ? r.v.reasoning_summary : '', error: r.ok ? null : (r.tecnico ? (r.corte ?? r.error) : r.errores[0]?.codigo) };
    });
    return resultado;
  }
  async function mostrarDecisiones(resultado, numero, tipo, extra = {}) {
    for (const x of participantes) {
      const r = resultado[x.id];
      if (!r) continue;
      await avisar({ fase: 'decidio', activo: x.id, acciones: r.acciones, razon: r.razon, error: r.error, llamada: hitoBase(numero, tipo, extra), estado: estadoJuego ?? undefined });
      linea.registrar({ tipo: 'llamada', importancia: 'alta', anio: estadoJuego?.anio ?? 1, t_juego_s: estadoJuego?.tiempo_juego_s ?? 0, modelo: x.id, llamada: numero, descripcion: `${nombreModelo(x.id)}: ${textoCorto(r.acciones)}`, frase: r.razon });
    }
  }

  // ------------------------------------------------------------ intervenciones
  const reglasIntervencion = fase => accionesIntervencion(fase, { anunciadas: anunciadasReales }).filter(a => a.nombre !== 'rasgo_extra'); // en llanura no hay rasgos
  function presupuestoIntervencion(id) {
    const u = usos[id];
    return { puntos_accion: INTERVENCION.puntosAccion, max_acciones: INTERVENCION.maxAcciones, unidades_restantes: INTERVENCION.topes.unidades - (u.crear_unidades?.acumulado ?? 0), poderes_restantes: INTERVENCION.topes.poderes - (u['grupo:poderes']?.veces ?? 0),
      donado_restante: INTERVENCION.topes.donado - (u.donar_recursos?.acumulado ?? 0) };
  }
  const conEleccion = c => ({ ...resumenCivilizacion(c), eleccion: { raza: elec[c.id].raza, mineral: elec[c.id].mineral, bioma: elec[c.id].bioma ?? NINGUNO } });
  function datosIntervencion(id, llamada) {
    const mia = estadoJuego.civilizaciones.find(c => c.id === id), puntos = puntosActuales();
    return { llamada, anio: estadoJuego.anio, presupuesto: presupuestoIntervencion(id),
      tu: { ...conEleccion(mia), almacen: mia.almacen, depositos_de_mineral_que_quedan: estadoJuego.depositos.filter(d => d.faccion === id && d.presente).length },
      rivales: otros(id).map(o => conEleccion(estadoJuego.civilizaciones.find(c => c.id === o))),
      observacion: { muro: { puesto: estadoJuego.muro.puesto, anio_en_que_cae: p.anioMuro }, guerra_declarada: guerraDeclarada, anio_limite: p.anioLimite, puntaje: { tu: puntos[id], rivales: Object.fromEntries(otros(id).map(o => [o, puntos[o]])) } } };
  }
  const evaluarIntervencion = (id, fase) => acciones => {
    const reglas = reglasIntervencion(fase), errores = [], validadas = [], uso = copiar(usos[id]);
    const rivalesVivos = estadoJuego.civilizaciones.filter(c => c.id !== id && c.vivo).map(c => c.id);
    let puntos = INTERVENCION.puntosAccion;
    acciones.forEach((a, i) => {
      const val = validarAccion(a, { acciones: reglas, turno: 1, cooldowns: {}, puntos, usos: uso, rivalesVivos });
      if (!val.ok) { errores.push({ codigo: val.error, detalle: `Acción ${i + 1} (${a?.action ?? '?'}): ${val.error}.`, indice: i }); validadas.push(copiar(ESPERAR)); return; }
      puntos -= val.regla.puntos; registrarUso(uso, val.regla, a.parameters); validadas.push(copiar(a));
    });
    return { errores, validadas };
  };
  async function intervencion(h, numero) {
    const fase = h.fase;
    // Si la partida ya se decidio (una sola civilizacion viva o ninguna) no se llama a nadie: la intervencion se omite y queda registrada.
    if (estadoJuego.civilizaciones.filter(c => c.vivo).length < 2) {
      await reg({ tipo: 'intervencion_omitida', competition_id: competitionId, run_id: runId, llamada: numero, fase, indice: h.indice, motivo: 'partida_decidida', anio: estadoJuego.anio });
      linea.registrar({ tipo: 'intervencion_omitida', importancia: 'baja', anio: estadoJuego.anio, t_juego_s: estadoJuego.tiempo_juego_s, descripcion: `Se omite la intervención ${h.indice} de ${fase}: la partida ya está decidida` });
      return false;
    }
    const llamada = hitoBase(numero, 'intervencion', { fase, indice: h.indice, de_fase: h.de });
    await avisar({ fase: 'pensando', pensando: ids, llamada, fase_era: fase, etapa: `${fase === 'guerra' ? 'Guerra' : 'Desarrollo'} · intervención ${h.indice} de ${h.de}`, estado: estadoJuego });
    const vivos = participantes.filter(x => estadoJuego.civilizaciones.find(c => c.id === x.id)?.vivo);
    const res = await Promise.all(vivos.map(x => pedir(x, llamada, datosIntervencion(x.id, llamada), reglasIntervencion(fase), INTERVENCION.maxAcciones, evaluarIntervencion(x.id, fase))));
    const resultado = {};
    vivos.forEach((x, i) => {
      const r = res[i];
      let acciones, errorFinal = null;
      if (r.ok) acciones = r.evaluacion.validadas;
      else if (r.evaluacion) { acciones = r.evaluacion.validadas; penal[x.id] += r.errores.length; errorFinal = r.errores[0]?.codigo; }
      else { acciones = [copiar(ESPERAR)]; if (!r.tecnico) penal[x.id] += 1; errorFinal = r.tecnico ? (r.corte ?? r.error) : r.errores[0]?.codigo; }
      resultado[x.id] = { acciones, razon: r.v?.ok ? r.v.reasoning_summary : '', error: errorFinal };
    });
    // Ejecucion, un participante tras otro (el orden rota con el numero de intervencion; con `primero`, diagnostico, ese asiento abre siempre si sigue vivo).
    const giro = primero && vivos.some(v => v.id === primero) ? vivos.findIndex(v => v.id === primero) : numero % vivos.length;
    const orden = [...vivos.slice(giro), ...vivos.slice(0, giro)];
    for (const x of orden) {
      const ejecuciones = [];
      for (const a of resultado[x.id].acciones) {
        if (a.action === 'esperar') { ejecuciones.push({ resultado: 'sin_efecto', codigo: 'esperar' }); continue; }
        try {
          const e = await llamarAdaptador(() => adaptador.ejecutar({ faccion: x.id, accion: a.action, parametros: a.parameters }));
          const regla = reglasIntervencion(fase).find(y => y.nombre === a.action);
          if (e.resultado === 'rechazada') penal[x.id] += 1;
          else registrarUso(usos[x.id], regla, a.parameters, { ejecutada: e.resultado === 'ejecutada', efecto: e.efecto ?? null });
          ejecuciones.push(e);
        } catch (err) {
          const codigo = normalizarError(err).codigo;
          if (codigo !== 'solicitud_invalida') throw err;
          penal[x.id] += 1; ejecuciones.push({ resultado: 'rechazada', codigo });
        }
      }
      resultado[x.id].ejecuciones = ejecuciones;
      await reg({ tipo: 'intervencion', competition_id: competitionId, run_id: runId, llamada: numero, participant_id: x.id, fase, acciones: resultado[x.id].acciones, ejecuciones, usos: copiar(usos[x.id]), anio: estadoJuego.anio });
    }
    await refrescar();
    await mostrarDecisiones(resultado, numero, 'intervencion', { fase, indice: h.indice, de_fase: h.de });
    return true;
  }

  // ------------------------------------------------------------ velocidad, muro y guerra
  async function velocidad(v, motivo) {
    if (velocidadActual === v) return;
    if (info.capacidades.era_velocidad && typeof adaptador.era.velocidad === 'function') { await llamarAdaptador(() => adaptador.era.velocidad({ velocidad: v })); velocidadActual = v; await reg({ tipo: 'velocidad', competition_id: competitionId, run_id: runId, velocidad: v, motivo, anio: estadoJuego?.anio ?? 1 }); }
    else anomalias.push({ tipo: 'velocidad_fija', detalle: 'El puente no cambia la velocidad en vivo: toda la partida va a la del escenario.' });
  }
  // Guerra entre todas las parejas de civilizaciones vivas (con 2 civilizaciones, la unica pareja). Cada pareja se intenta en los dos sentidos.
  async function declararGuerra(motivo) {
    const intentos = [], vivas = estadoJuego.civilizaciones.filter(c => c.vivo).map(c => c.id);
    let alguna = false;
    for (let i = 0; i < vivas.length; i++) for (let j = i + 1; j < vivas.length; j++) {
      // `guerraDesde` (id de una civilizacion) elige quien declara primero; por omision, el primero de la lista (f1). Medido el 19-11-2026: quien declara parece perder (el de abajo ganaba 9 de 10).
      const parejas = [[vivas[i], vivas[j]], [vivas[j], vivas[i]]];
      if (guerraDesde === vivas[j]) parejas.reverse();
      for (const [a, b] of parejas) {
        let e;
        try { e = await llamarAdaptador(() => adaptador.ejecutar({ faccion: a, accion: 'declarar_guerra', parametros: { objetivo: b } })); }
        catch (err) { e = { resultado: 'rechazada', codigo: normalizarError(err).codigo }; }
        intentos.push({ desde: a, hacia: b, resultado: e.resultado, codigo: e.codigo });
        if (e.resultado === 'ejecutada' || e.codigo === 'ya_en_guerra') { alguna = true; break; }
      }
    }
    if (alguna) { guerraDeclarada = true; guerraActiva = true; pazVista = false; }
    await reg({ tipo: 'guerra', competition_id: competitionId, run_id: runId, motivo, intentos, declarada: guerraDeclarada, anio: estadoJuego.anio });
    if (!guerraDeclarada) anomalias.push({ tipo: 'guerra_no_declarada', anio: estadoJuego.anio, intentos });
    return guerraDeclarada;
  }
  async function caidaDelMuro() {
    const m = await llamarAdaptador(() => adaptador.era.muro({ operacion: 'quitar' }));
    await reg({ tipo: 'muro', competition_id: competitionId, run_id: runId, muro_puesto: m.muro_puesto, anio: estadoJuego.anio });
    anioCaida = estadoJuego.anio; fasePartida = 'guerra';
    await velocidad(p.velocidadGuerra, 'guerra');
    await refrescar();
    const declarada = await declararGuerra('caida_del_muro');
    await refrescar();
    await avisar({ fase: 'turno', fase_era: 'guerra', etapa: 'Guerra', guerra: declarada, evento: declarada ? 'Cae el muro y empieza la guerra.' : 'Cae el muro.', estado: estadoJuego });
  }

  // ------------------------------------------------------------ partida
  let terminal = null;
  try {
    info = await llamarAdaptador(() => comprobarAdaptador(adaptador));
    exigir(info.capacidades.era === true && adaptador.era && typeof adaptador.era.estado === 'function' && typeof adaptador.era.muro === 'function', 'no_soportado');
    exigir(p.segundosAvance <= info.limites.max_segundos_avance && p.segundosAvanceGuerra <= info.limites.max_segundos_avance, 'no_soportado');
    // Solo existen las acciones que el puente anuncia verificadas con EXACTAMENTE el esquema del reglamento.
    anunciadasReales = new Set(info.acciones.filter(a => ['crear_unidades', 'donar_recursos', 'bendecir', 'maldecir', 'incendiar', 'declarar_guerra'].includes(a.nombre) && canonico(a.parametros) === canonico(ACCIONES_REAL[a.nombre].parametros)).map(a => a.nombre));
    exigir(anunciadasReales.has('declarar_guerra'), 'no_soportado');
    await avisar({ fase: 'preparando', fase_era: 'inicio', etapa: 'Preparando', llamada: null, estado: undefined });

    const r1 = await eleccionInicial();
    if (corte) throw Object.assign(new Error(corte), { corte: true });
    await reg({ tipo: 'eleccion', competition_id: competitionId, run_id: runId, elecciones: Object.fromEntries(ids.map(id => [id, r1[id].eleccion])) });

    // Mundo llano: una region por civilizacion, pintada con su bioma, con muro y vigilante. Si el juego no encuentra sitio, se vuelve a generar hasta `intentosMundo`.
    const llanura = { regiones: p.regiones, orientacion: p.orientacion, biomas: Object.fromEntries(ids.map(id => [id, elec[id].bioma ?? BIOMA_NINGUNO])), muro: { ancho: p.muroAncho }, ...opcionesControlEra(p), leyes: p.leyes, edad: p.edad, pausar_edades: true,
      ...(reinos?.facciones?.length ? { facciones: reinos.facciones } : {}), ...(reinos?.sinCapaReinos ? { mapa_reinos: false } : {}),
      minerales: ids.map(id => ({ faccion: id, mineral: elec[id].mineral, cantidad: p.cantidadMinerales, radio: p.radioMinerales })) };
    const opciones = { velocidad: p.velocidadDesarrollo, plantilla: 'boring_plains', unidades_iniciales: p.unidadesIniciales, llanura };
    const especiePara = id => info.origen === 'puente' ? idJuegoRaza(elec[id].raza, cat) : elec[id].raza;
    let reinicio, ultimoError;
    for (let i = 0; i < p.intentosMundo && !reinicio; i++) {
      try { reinicio = await llamarAdaptador(() => adaptador.reiniciarEscenario({ semilla, tamano_mapa: p.tamanoMapa, facciones: participantes.map(x => ({ id: x.id, especie: especiePara(x.id) })), opciones })); }
      catch (e) { ultimoError = normalizarError(e); if (ultimoError.codigo !== 'error_interno') throw ultimoError; }
    }
    if (!reinicio) throw ultimoError;
    iniciado = true; velocidadActual = reinicio.mundo?.velocidad ?? p.velocidadDesarrollo;
    exigir(reinicio.mundo?.velocidad === undefined || reinicio.mundo.velocidad === p.velocidadDesarrollo, 'configuracion_no_aplicada');
    exigir(ids.every(id => reinicio.facciones.find(f => f.id === id)?.especie === undefined || reinicio.facciones.find(f => f.id === id).especie === especiePara(id)), 'configuracion_no_aplicada');
    await refrescar();
    const calidad = Object.fromEntries(reinicio.facciones.filter(f => f.calidad_sitio !== undefined).map(f => [f.id, f.calidad_sitio]));
    await reg({ tipo: 'inicio', competition_id: competitionId, run_id: runId, origen: info.origen, determinista: info.determinista === true, formato: 'llanura',
      escenario: { escenario_id: reinicio.escenario_id, hash_mundo: reinicio.hash_mundo, semilla_pedida: semilla, semilla_usada: reinicio.semilla_usada, ...(Object.keys(calidad).length ? { calidad_sitio: calidad } : {}), ...(reinicio.mundo ? { mundo: reinicio.mundo } : {}), ...(reinicio.era ? { era: reinicio.era } : {}) },
      participantes: participantes.map(x => ({ id: x.id, modelo: x.modelo, raza: elec[x.id].raza })), snapshot: vistaCivs(),
      config: { semilla, partida: p, calendario, llamadas: total, presupuesto_puntos: PRESUPUESTO_PUNTOS, intervencion: INTERVENCION, catalogo_version: cat.catalogo_version, catalogo_hash: hash(cat), sistema_hash: sistemaHash, rules_version: RULES_VERSION_LLANURA, prompt_version: PROMPT_VERSION_LLANURA,
        presupuesto, maxTokens, adaptador: info, acciones_reales: [...anunciadasReales], parametros_modelo: pasarela?.configuracion ?? null, muestreo_anios: muestreoAnios, primero } });
    // Generar un mundo reinicia la interfaz del juego pero deja puesta la bandera «oculta»: se muestra y se oculta de nuevo (docs/worldbox-grabacion.md).
    if (pres && !pres.interfazVisible) { await retocar('interfaz', { visible: true }); await sinContar(() => dormir(pres.pausaInterfazMs ?? 300)); await retocar('interfaz', { visible: false }); }
    // Plano fijo del tablero completo (modo «mapa» del puente), no la camara que sigue a un rey: las dos regiones y el muro se ven siempre.
    if (pres?.zooms) await retocar('camara', { modo: 'mapa', zoom: pres.zooms.lejos });
    linea.registrar({ tipo: 'fundacion_previa', importancia: 'baja', anio: 1, t_juego_s: 0, descripcion: 'Mundo generado (antes de la grabación)' });
    if (pres?.preludio) { try { await sinContar(() => pres.preludio({ listo: () => linea.marcarInicio() })); } catch { /* sin preludio se graba igual */ } }
    if (!linea.iniciada()) linea.marcarInicio();
    await avisar({ fase: 'turno', fase_era: 'inicio', etapa: 'Elección inicial', velocidad: velocidadActual, estado: estadoJuego, evento: 'Empieza la partida.' });
    await mostrarDecisiones(r1, 1, 'eleccion', { fase: 'inicio' });

    // Anos, hitos y fin.
    let siguiente = 0, numero = 1;
    const hitos = calendario.filter(h => h.tipo !== 'eleccion');
    while (true) {
      if (transcurrido() >= p.maxTiempoMs) { razon = 'limite_tiempo'; break; }
      // Si la partida ya se decidio (menos de 2 vivas) no queda nada que preguntar ni muro que tirar: se sale al cierre de abajo.
      while (siguiente < hitos.length && estadoJuego.anio >= hitos[siguiente].anio && estadoJuego.civilizaciones.filter(c => c.vivo).length >= 2) {
        const h = hitos[siguiente++];
        if (h.tipo === 'muro') { await caidaDelMuro(); continue; }
        numero++;
        fasePartida = h.fase;
        if (!(await intervencion(h, numero))) numero--;
        if (corte) break;
      }
      if (corte) { razon = corte; break; }
      if (estadoJuego.anio >= p.anioLimite) { razon = 'limite_anios'; completo = true; break; }
      // Termina cuando queda UNA viva (gana) o ninguna (sin ganador); con 2 o mas vivas sigue aunque haya habido eliminaciones.
      if (estadoJuego.civilizaciones.filter(c => c.vivo).length <= 1) { terminal = normalizarTerminal(await llamarAdaptador(() => adaptador.estadoTerminal())); razon = 'eliminacion'; completo = true; break; }
      // Si una guerra termino en paz, el motor la vuelve a declarar (la guerra es regla, no azar).
      if (p.renovarGuerra && pazVista && guerraDeclarada && !hayMuro && estadoJuego.anio < p.anioLimite) { pazVista = false; await declararGuerra('renovar_paz'); }
      const avance = await llamarAdaptador(() => adaptador.avanzar({ segundos_juego: fasePartida === 'guerra' ? p.segundosAvanceGuerra : p.segundosAvance }), Math.max(1, Math.min(timeoutAvanceMs ?? pres?.timeoutAvanceMs ?? p.timeoutMs, p.maxTiempoMs - transcurrido())));
      await refrescar();
      if (estadoJuego.anio - ultimoSnapshot >= muestreoAnios || avance.terminal) {
        ultimoSnapshot = estadoJuego.anio;
        await reg({ tipo: 'anio', competition_id: competitionId, run_id: runId, anio: estadoJuego.anio, tiempo_juego_s: estadoJuego.tiempo_juego_s, tiempo_real_s: estadoJuego.tiempo_real_s, civilizaciones: vistaCivs().map(resumenCivilizacion), puntos: puntosActuales(), muro: estadoJuego.muro.puesto, velocidad: velocidadActual, ...diagnostico() });
      }
      await avisar({ fase: 'turno', fase_era: fasePartida, etapa: fasePartida === 'guerra' ? 'Guerra' : 'Desarrollo', estado: estadoJuego, velocidad: velocidadActual, guerra: guerraActiva });
    }
    if (!terminal) { try { terminal = normalizarTerminal(await llamarAdaptador(() => adaptador.estadoTerminal())); } catch { /* se usa el estado de la era */ } }
  } catch (e) {
    if (!iniciado) throw e.corte ? new ErrorArena(corte) : normalizarError(e);
    razon = e.corte ? corte : `puente_${normalizarError(e).codigo}`;
    await reg({ tipo: 'puente_fallo', codigo: normalizarError(e).codigo, anio: estadoJuego?.anio ?? null, fase: fasePartida, diagnostico: e.diagnostico ?? null });
  } finally {
    if (iniciado) await avisar({ fase: 'fin', ranking: vistaCivs().length ? clasificar() : [], estado: estadoJuego ?? undefined });
    if (iniciado && pres) { await sinContar(() => dormir(pres.finMs ?? 0)); await retocar('camara', { liberar: true }); await retocar('interfaz', { visible: true }); }
    try { await conTiempo(() => adaptador.cerrar(), p.timeoutMs); } catch { if (iniciado) await reg({ tipo: 'cierre_error', codigo: 'cierre_fallido' }); }
  }
  // ---- cierre: clasificacion, ganador y linea de tiempo ----
  const filas = vistaCivs(), clasificacion = filas.length ? clasificar() : [], puntos = filas.length ? puntuarLlanura(filas, penal) : {};
  const ganador = clasificacion.find(c => c.estado === 'ganadora')?.id ?? (razon === 'limite_anios' && clasificacion[0]?.puesto === 1 && clasificacion[1]?.puesto !== 1 ? clasificacion[0].id : null);
  if (estadoJuego) linea.registrar({ tipo: 'fin', importancia: 'alta', anio: estadoJuego.anio, t_juego_s: estadoJuego.tiempo_juego_s, descripcion: ganador ? `Gana ${nombreModelo(ganador)}` : 'La partida termina sin ganador único', razon });
  await reg({ tipo: 'fin', competition_id: competitionId, run_id: runId, formato: 'llanura', completo, razon, anio: estadoJuego?.anio ?? 0, ganador, snapshot: filas.map(resumenCivilizacion), infracciones: { ...penal }, puntos,
    clasificacion: clasificacion.map(c => ({ ...c })), eliminaciones: eliminaciones.map(e => ({ ...e })), terminal: terminal ? { terminal: terminal.terminal, razon: terminal.razon } : null, elecciones: copiar(elec), consumo: { costo, tokens }, anomalias, anio_caida_muro: anioCaida, ...diagnostico() });
  return { eventos: log.eventos, linea, ganador, razon, completo, clasificacion, puntos, eliminaciones };
}
