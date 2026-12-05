import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { crearRng } from '../rng.js';
import { PARAMETROS } from '../parametros.js';
import { llamarReal } from '../worldbox/pasarela.js';
import { CALENDARIO, RULES_VERSION, validarRespuestaVentana } from './reglas-decretos.js';
import { resolverDiseno } from './diseno-imperio.js';
import { leerRespuesta, esRespuestaDecretos } from './respuesta.js';
import { generarMod } from './generar-mod.mjs';
import { construirPrompt, PROMPT_VERSION, HASH_SISTEMA } from './prompt-decretos.js';
import { crearObservacion, actualizarVigentes } from './observacion.js';
import { responderBot, NOMBRES_BOTS } from './bots.js';

export function validarParticipantes(participantes) {
  if (!Array.isArray(participantes) || participantes.length !== 3 || participantes.some(p => typeof p !== 'string' || !/^(bot|modelo):[^\s,]+$/.test(p))) throw new Error('Se requieren exactamente tres participantes bot:nombre o modelo:id');
  for (const p of participantes) if (p.startsWith('bot:') && !NOMBRES_BOTS.includes(p.slice(4))) throw new Error('Bot desconocido: ' + p);
}
export function exigirPago({ participantes, respuestas, modo, topeUsd }) {
  validarParticipantes(participantes);
  if (!respuestas && participantes.some(p => p.startsWith('modelo:')) && (modo !== 'pago' || !Number.isFinite(topeUsd) || topeUsd <= 0)) throw new Error('Modelos reales requieren --modo=pago y --tope-usd positivo');
}
export function asignarAsientos(participantes, semilla) {
  validarParticipantes(participantes);
  const rng = crearRng(semilla), lista = [...participantes];
  for (let i = lista.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [lista[i], lista[j]] = [lista[j], lista[i]]; }
  return lista.map((modelo, i) => ({ asiento: i + 1, modelo }));
}
const fechaCanonica = s => {
  if (!/^\d{4}\.\d{1,2}\.\d{1,2}$/.test(s ?? '')) throw new Error('Fecha inválida: ' + s);
  const [a,m,d] = s.split('.').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) throw new Error('Fecha inválida');
  return `${a}.${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')}`;
};

// Incluso ante un fallo se espera la entrega de las otras consultas antes de cerrar E/S.
async function consultarTodos(trabajos) {
  const resultados = await Promise.allSettled(trabajos);
  const fallo = resultados.find(r => r.status === 'rejected');
  if (fallo) throw fallo.reason;
  return resultados.map(r => r.value);
}

export function puntuarFinal(arbitro, participantes, eliminaciones) {
  if (fechaCanonica(arbitro?.fecha) !== '2300.01.01') throw new Error('El SAV final debe ser de 2300.01.01');
  if (!Array.isArray(arbitro.imperios)) throw new Error('Sin imperios en SAV');
  const valores = participantes.map(p => {
    const eliminado = eliminaciones.find(e => e.asiento === p.asiento);
    const candidatos = arbitro.imperios.filter(f => f.ia_asiento === p.asiento);
    if (candidatos.length > 1) throw new Error('Asiento duplicado en SAV');
    const f = candidatos[0];
    if (!eliminado && (!f || !['victory_score', 'military_power', 'economy_power'].every(k => Number.isFinite(f[k])))) throw new Error('Puntuación final ausente para asiento ' + p.asiento);
    return { asiento: p.asiento, modelo: p.modelo, nombre: p.diseno.nombre, eliminado: Boolean(eliminado),
      fecha_eliminacion: eliminado?.fecha ?? null, victory_score: f?.victory_score ?? null,
      military_power: f?.military_power ?? null, economy_power: f?.economy_power ?? null };
  });
  const comparar = (a,b) => {
    if (a.eliminado !== b.eliminado) return a.eliminado ? 1 : -1;
    if (a.eliminado) return b.fecha_eliminacion.localeCompare(a.fecha_eliminacion);
    return b.victory_score - a.victory_score || b.military_power - a.military_power || b.economy_power - a.economy_power;
  };
  valores.sort(comparar);
  valores.forEach((v,i) => { v.puesto = i && comparar(valores[i-1],v) === 0 ? valores[i-1].puesto : i + 1; });
  return valores;
}

// El proveedor no se inicia hasta validar modo, tope y reservar cada llamada.
// Tope de salida = el del proyecto (src/parametros.js, 16 000): max_tokens incluye el razonamiento oculto y con 4000 «10 de las
// 12 llamadas inválidas eran respuestas cortadas» (S4-B2). La reserva de gasto sigue siendo conservadora.
export function crearLlamadorConTope({ modo, topeUsd, tarifas, llamar = llamarReal, maxTokens = PARAMETROS.maxTokens }) {
  if (modo !== 'pago' || !Number.isFinite(topeUsd) || topeUsd <= 0) throw new Error('Se exige --modo=pago y --tope-usd positivo');
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > PARAMETROS.maxTokens) throw new Error(`Tope de salida inválido (1-${PARAMETROS.maxTokens})`);
  let reservado = 0;
  return async ({ modelo, sistema, usuario }) => {
    const t = tarifas?.[modelo];
    if (!t || !['entrada','salida'].every(k => Number.isFinite(t[k]) && t[k] >= 0)) throw new Error('Falta tarifa válida para ' + modelo);
    // Se conserva la reserva completa incluso en fallos: no se reutiliza crédito incierto.
    const reserva = ((Buffer.byteLength(sistema + usuario) + 256) * t.entrada + maxTokens * t.salida) / 1e6;
    if (reservado + reserva > topeUsd) throw new Error('Tope USD insuficiente antes de llamar');
    reservado += reserva;
    const r = await llamar({ modelo, sistema, usuario, modo, maxTokens, reintentos: 0 });
    return { ...r, reserva_usd: reserva, reservado_usd: reservado };
  };
}

export async function correrDecretos(opciones) {
  const { adaptador, participantes: ids, semilla = 1, partidas, respuestas, esperarOperador,
    registrar = async () => {}, escribirMod = generarMod, tarifas, modo, topeUsd } = opciones;
  if (partidas !== 1) throw new Error('Se exige --partidas=1 explícito; solo una partida');
  if (!Number.isSafeInteger(semilla) || semilla < 0 || semilla > 0xffffffff) throw new Error('Semilla inválida: entero uint32');
  exigirPago({ participantes: ids, respuestas, modo, topeUsd });
  const info = await adaptador.info(), origen = info.origen === 'simulado' ? 'simulado' : 'real';
  const eventos = [], participantes = asignarAsientos(ids, semilla), historial = [], vigentes = {}, eliminaciones = [];
  const rngOrden = crearRng(semilla ^ 0x51f15e), giro = Math.floor(rngOrden() * 3);
  const registrarEvento = async (tipo, datos) => {
    const e = { secuencia: eventos.length, tipo, ...datos, origen, hora: new Date().toISOString() };
    eventos.push(e); await registrar(e); return e;
  };
  let llamar;
  if (!respuestas && ids.some(p => p.startsWith('modelo:'))) llamar = crearLlamadorConTope({ modo, topeUsd, tarifas, llamar: opciones.llamar, maxTokens: opciones.maxTokens });
  const exigirOperador = async texto => { if (!esperarOperador) throw new Error('Intervención del operador requerida: ' + texto); await esperarOperador(texto); };
  const ruta = (ventana, asiento, intento, extension) => path.join(respuestas, ventana, `asiento-${asiento}${intento === 2 ? '.correccion' : ''}.${extension}`);
  async function exportar(ventana, asiento, intento, prompt) {
    const archivo = ruta(ventana, asiento, intento, 'prompt.json');
    await mkdir(path.dirname(archivo), { recursive: true });
    const texto = JSON.stringify(prompt, null, 2) + '\n';
    // Nunca sobrescribir un prompt de otra semilla/foto con respuestas ya preparadas.
    try { const anterior = await readFile(archivo, 'utf8'); if (anterior !== texto) throw new Error('Prompt guardado incompatible: ' + archivo); }
    catch (e) { if (e.code !== 'ENOENT') throw e; await writeFile(archivo, texto, { flag: 'wx' }); }
    // Texto único para pegar en un chat (los chats no tienen campo de sistema). Mismo contenido que verá la API:
    // sistema + mensaje del usuario, sin instrucciones añadidas. Se regenera siempre: es derivado del JSON.
    await writeFile(ruta(ventana, asiento, intento, 'pegar.txt'),
      '[INSTRUCCIONES DEL SISTEMA]\n' + prompt.sistema + '\n\n[MENSAJE DEL USUARIO]\n' + prompt.usuario + '\n');
  }
  async function consultar(p, ventana, estado, intento = 1, error = null) {
    const prompt = construirPrompt({ ventana, asiento: p.asiento, estado, historial, error });
    await registrarEvento('prompt', { ventana, asiento: p.asiento, intento, ...prompt });
    let cruda;
    if (respuestas) {
      await exportar(ventana, p.asiento, intento, prompt);
      const archivo = ruta(ventana, p.asiento, intento, 'txt');
      try { cruda = await readFile(archivo, 'utf8'); }
      catch (e) {
        if (e.code !== 'ENOENT') throw e;
        await exigirOperador(`Guardar respuesta literal en ${archivo} y pulsar Enter (prompt junto al archivo).`);
        cruda = await readFile(archivo, 'utf8');
      }
    } else if (p.modelo.startsWith('bot:')) cruda = responderBot(p.modelo.slice(4), { ventana, asiento: p.asiento, estado, intento });
    else {
      exigirPago({ participantes: ids, modo, topeUsd });
      const r = await llamar({ modelo: p.modelo.slice(7), ...prompt });
      cruda = r.texto;
      await registrarEvento('uso', { ventana, asiento: p.asiento, intento, uso: r.uso ?? null, finishReason: r.finishReason ?? null, reserva_usd: r.reserva_usd, reservado_usd: r.reservado_usd });
    }
    if (typeof cruda !== 'string') throw new Error('Proveedor sin texto de respuesta');
    await registrarEvento('respuesta', { ventana, asiento: p.asiento, intento, cruda });
    return cruda;
  }
  async function registrarFoto(foto, fuente) {
    const fecha = fechaCanonica(foto.fecha);
    await registrarEvento('volcado', { fuente, volcado: foto });
    const vistos = new Set();
    for (const f of foto.filas) {
      if (![1,2,3].includes(f.asiento) || vistos.has(f.asiento) || !Number.isFinite(f.planetas) || f.planetas < 0) throw new Error('Volcado inválido: asiento o planetas');
      vistos.add(f.asiento);
      if (f.planetas === 0 && !eliminaciones.some(e => e.asiento === f.asiento)) {
        const e = { asiento: f.asiento, fecha }; eliminaciones.push(e);
        await registrarEvento('eliminacion', e);
      }
    }
    // Ausencia = eliminación (probado en vivo 24-11: el asiento 1 conquistó al 2 y el juego borró el país antes del volcado
    // anual, sin fila de cero planetas). El volcado lista todo país con bandera de asiento y cada línea es única (n=), así
    // que un asiento que falta ya no existe.
    for (const p of participantes) if (!vistos.has(p.asiento) && !eliminaciones.some(e => e.asiento === p.asiento)) {
      const e = { asiento: p.asiento, fecha, motivo: 'ausente_del_volcado' }; eliminaciones.push(e);
      await registrarEvento('eliminacion', e);
    }
  }
  async function drenarAnuales() {
    const anuales = await adaptador.consumirVolcados?.() ?? [];
    for (const v of anuales) await registrarFoto(v, 'anual_o_pedido');
    return anuales;
  }
  // Ritmo medido (días de juego por segundo real) que se conserva entre ventanas.
  const ritmos = {};
  // Calendario de Stellaris: meses de 30 días, años de 360.
  const dias = f => { const [a, m, d] = fechaCanonica(f).split('.').map(Number); return a * 360 + (m - 1) * 30 + (d - 1); };
  // Captura de ventana (23-11, el juego no tiene efecto de pausa): avance rápido a velocidad 5 y tramo final lento a
  // velocidad 3; la foto de la ventana es el volcado anual del mod escrito el 1 de enero exacto. La pausa real cae unos
  // días después y se registra en «captura_ventana». El ritmo (días por segundo) se mide en cada paso.
  // Tramos (24-11, tras medir capturas de 52-154 días): velocidad 5 si faltan más de 120 días, 3 hasta 15 días y 1 al
  // final; cada paso cubre como máximo la mitad de lo que falta según el ritmo medido de ESA velocidad (incluye la
  // latencia de la pausa por consola). Todas las órdenes de los tres asientos se aplican en la MISMA pausa: el retraso
  // es idéntico para los tres.
  // Ritmos iniciales medidos en vivo (24-11, avance cronometrado): v5 ≈ 74-190 días/s, v3 ≈ 5, v1 ≈ 2.
  const TRAMOS = [{ velocidad: 5, desde: 120, ritmo: 190, max: 30 }, { velocidad: 3, desde: 15, ritmo: 5, max: 10 }, { velocidad: 1, desde: 0, ritmo: 2, max: 5 }];
  async function avanzarHasta(fecha, actual) {
    let foto = actual;
    for (let n = 0; ; n++) {
      const f = fechaCanonica(foto.fecha);
      if (f === fecha) return foto;
      // No decide con una foto tardía ni atribuye al 1 de enero un estado posterior.
      if (f > fecha) throw new Error(`Fecha de ventana rebasada: ${foto.fecha}; se esperaba ${fecha}. Ajustar/reanudar manualmente desde un guardado anterior.`);
      if (n >= (opciones.maxAvances ?? 100000)) throw new Error('Límite de avances sin alcanzar fecha ' + fecha);
      const faltan = dias(fecha) - dias(f);
      const tramo = TRAMOS.find(t => faltan > t.desde) ?? TRAMOS.at(-1);
      const clave = 'v' + tramo.velocidad;
      const ritmo = ritmos[clave] ?? opciones['ritmoDias' + tramo.velocidad] ?? tramo.ritmo;
      // A 3 días o menos el paso cruza el 1 de enero a propósito (con un día de margen) para no acercarse sin llegar.
      const objetivo = faltan <= 3 ? faltan + 1 : faltan * 0.5;
      const segundos = opciones.segundosAvance ?? Math.min(tramo.max, Math.max(0.2, objetivo / ritmo));
      const r = await adaptador.avanzar({ segundos_reales: segundos, velocidad: tramo.velocidad });
      const anuales = await drenarAnuales();
      const nueva = r.observacion;
      await registrarFoto(nueva, 'avance');
      const avance = dias(nueva.fecha) - dias(f);
      if (avance > 0 && !opciones.segundosAvance) ritmos[clave] = avance / segundos;
      const exacto = anuales.find(v => fechaCanonica(v.fecha) === fecha);
      if (exacto && fechaCanonica(nueva.fecha) > fecha) {
        const tarde = dias(nueva.fecha) - dias(fecha);
        await registrarEvento('captura_ventana', { fecha, fecha_pausa: fechaCanonica(nueva.fecha), dias_despues: tarde });
        // S4-I4: el prompt dice «normalmente de 0 a 2 dias»; si se pasa de 10 queda constancia para auditar la ventana.
        if (tarde > 10) await registrarEvento('captura_tardia', { fecha, dias_despues: tarde, limite_aviso: 10 });
        return exacto;
      }
      foto = nueva;
    }
  }
  try {
    await registrarEvento('inicio', { rules_version: RULES_VERSION, prompt_version: PROMPT_VERSION, hash_sistema: HASH_SISTEMA,
      semilla, participantes: structuredClone(participantes), giro_inicial: giro, info,
      configuracion: { partidas, modo: modo ?? null, tope_usd: topeUsd ?? null, respuestas: Boolean(respuestas), max_tokens: opciones.maxTokens ?? PARAMETROS.maxTokens, tarifas: tarifas ?? null } });
    // Exportar todos los prompts de una ventana antes de leer una respuesta.
    async function prepararVentana(ventana, estado, vivos) {
      if (respuestas) for (const p of vivos) await exportar(ventana, p.asiento, 1, construirPrompt({ ventana, asiento: p.asiento, estado, historial }));
    }
    await prepararVentana('V1', null, participantes);
    const disenos = await consultarTodos(participantes.map(async p => {
      const intentos = [await consultar(p, 'V1', null)];
      let r = resolverDiseno(intentos);
      if (r.reintentar) {
        await registrarEvento('errores', { ventana: 'V1', asiento: p.asiento, intento: 1, errores: r.errores[0] });
        intentos.push(await consultar(p, 'V1', null, 2, r.errores[0].join('; ')));
        r = resolverDiseno(intentos);
      }
      return r;
    }));
    for (const [i,r] of disenos.entries()) {
      participantes[i].diseno = r.diseno;
      await registrarEvento('diseno', { asiento: i+1, ...r });
    }
    const mod = await escribirMod(participantes.map(p => ({ modelo: p.modelo, diseno: p.diseno })), { simular: origen === 'simulado' });
    await registrarEvento('mod', { simular: origen === 'simulado', archivos: mod });
    if (origen === 'real') await exigirOperador('Mod generado. Crear ia_arena, elegir ia_modelo_1, iniciar y ejecutar observe desde el día 1. Pulsar Enter con el juego listo.');
    let foto = await adaptador.observar();
    // S4-I5: sin los tres asientos vivos al inicio la arena está mal preparada; no se debe seguir ni dar a nadie por
    // «eliminado» el 2200.01.01 en silencio.
    const filasIniciales = new Map(foto.filas.map(f => [f.asiento, f]));
    if (![1, 2, 3].every(a => (filasIniciales.get(a)?.planetas ?? 0) >= 1)) throw new Error('Al inicio deben existir los tres asientos con al menos un planeta: arena mal preparada (filas: ' + foto.filas.map(f => `${f.asiento}:${f.planetas}`).join(', ') + ')');
    await drenarAnuales(); await registrarFoto(foto, 'inicio');
    if (fechaCanonica(foto.fecha) !== '2200.01.01') throw new Error('La partida debe comenzar el 2200.01.01');
    for (const [indice, v] of CALENDARIO.slice(1,5).entries()) {
      // avanzarHasta deja el juego en pausa y devuelve la foto del 1 de enero exacto (volcado anual del mod).
      foto = await avanzarHasta(v.fecha, foto);
      await registrarFoto(foto, 'ventana');
      if (fechaCanonica(foto.fecha) !== v.fecha) throw new Error('La foto pausada no corresponde a la ventana');
      const estado = crearObservacion(foto, participantes, vigentes, eliminaciones);
      const vivos = participantes.filter(p => !eliminaciones.some(e => e.asiento === p.asiento));
      await prepararVentana(v.ventana, estado, vivos);
      const decisiones = await consultarTodos(vivos.map(async p => {
        let cruda = await consultar(p, v.ventana, estado);
        // Lectura tolerante (S4-B1): se registra qué se ignoró (valla, texto alrededor...) para auditarlo.
        const lectura = leerRespuesta(cruda, esRespuestaDecretos);
        const legible = lectura.ok;
        if (legible && lectura.avisos.length) await registrarEvento('avisos_lectura', { ventana: v.ventana, asiento: p.asiento, avisos: lectura.avisos });
        if (!legible) {
          await registrarEvento('errores', { ventana: v.ventana, asiento: p.asiento, intento: 1, errores: ['JSON ilegible'] });
          cruda = await consultar(p, v.ventana, estado, 2, 'JSON ilegible');
        }
        return { ventana: v.ventana, asiento: p.asiento, ...validarRespuestaVentana(cruda, { ventana: v.ventana, asiento: p.asiento, estado }) };
      }));
      for (const r of decisiones) { historial.push(structuredClone(r)); await registrarEvento('decision', r); }
      const inicio = (giro + indice) % 3, orden = [0,1,2].map(n => (inicio+n)%3+1);
      await registrarEvento('orden_aplicacion', { ventana: v.ventana, orden });
      for (const asiento of [1, 2, 3]) (vigentes[asiento] ??= { postura: null, politica: {}, edictos: [] }).no_aplicados = [];
      for (const asiento of orden) for (const decreto of decisiones.find(r => r.asiento === asiento)?.aceptados ?? []) {
        const { accion, ...valores } = decreto;
        const orden = { accion, parametros: { ...valores, [accion === 'declarar_guerra' ? 'atacante' : 'asiento']: asiento } };
        await registrarEvento('orden_solicitada', { ventana: v.ventana, asiento, orden });
        const resultado = await adaptador.ejecutar(orden);
        // Solo cuenta como vigente lo que el juego CONFIRMÓ (S4-I7). Lo no aplicado y lo que no llegó a confirmarse
        // (la línea IA_DEC no apareció a tiempo) se muestran aparte y no penalizan al modelo.
        if (resultado?.resultado === 'aplicada' && resultado.confirmada === true) actualizarVigentes(vigentes, asiento, decreto);
        else {
          (vigentes[asiento] ??= { postura: null, politica: {}, edictos: [] }).no_aplicados.push(structuredClone(decreto));
          if (resultado?.resultado !== 'no_aplicada') await registrarEvento('orden_sin_confirmar', { ventana: v.ventana, asiento, orden, resultado });
        }
        await registrarEvento('orden_aplicada', { ventana: v.ventana, asiento, orden, resultado });
      }
    }
    foto = await avanzarHasta('2300.01.01', foto);
    const terminal = await adaptador.estadoTerminal();
    await registrarEvento('arbitro', { archivo: opciones.archivoSav ?? terminal.archivo ?? null, terminal });
    const clasificacion = puntuarFinal(terminal.arbitro, participantes, eliminaciones);
    await registrarEvento('resultado', { fecha: '2300.01.01', clasificacion, eliminaciones });
    return { origen, participantes, clasificacion, eliminaciones, eventos };
  } catch (e) {
    await registrarEvento('bloqueo', { error: e.message });
    throw e;
  } finally {
    try { await registrarEvento('cierre', { resultado: await adaptador.cerrar() }); }
    catch (e) { await registrarEvento('cierre_error', { error: e.message }); }
  }
}
