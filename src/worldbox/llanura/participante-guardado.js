import { accesoRespuestas } from '../era/respuestas/almacen.js';
import { extraerJson } from '../era/respuestas/extraer-json.js';
import { hash } from '../util.js';

// Participante de «llanura» que NO llama a ningun modelo: lee la respuesta que el usuario pego a mano de su chat (carpeta a/ o b/, mismo formato de archivos que era:
// etapa1.txt para la eleccion inicial, desarrollo-N.txt y guerra-N.txt para las intervenciones, y «.correccion» para la correccion). El orquestador no sabe la diferencia:
// usa `participante.decidir(ctx)` como con un bot, asi que la validacion, la correccion unica, la jugada por defecto y el log son los de siempre.
// Sin archivo: una eleccion inicial queda invalida (jugada por defecto + infraccion); una intervencion espera; una correccion repite lo anterior.
// En la etapa 1 no hay modo asistido: las intervenciones sin archivo son «esperar».
const RESPUESTA_ESPERAR = JSON.stringify({ actions: [{ action: 'esperar', parameters: {} }], reasoning_summary: '' });

// Clave estable de una llamada (la misma que las carpetas de era): etapa1, desarrollo-1.., guerra-1..
export const claveDeLlamadaLlanura = llamada => llamada.tipo === 'intervencion' ? `${llamada.fase}-${llamada.indice}` : 'etapa1';

export function participanteGuardadoLlanura({ id, almacen, modelo, registro = [] }) {
  const acceso = accesoRespuestas(almacen, id), ultimos = new Map();
  return { id, modelo, async decidir(ctx) {
    const clave = claveDeLlamadaLlanura(ctx.llamada), intento = ctx.correccion ? 1 : 0, r = acceso.obtener(clave, intento);
    const entrada = { participante: id, numero: ctx.llamada.numero, clave, intento, es_correccion: intento === 1, fuente: r ? (almacen.origen === 'conversacion' ? 'conversacion' : 'archivo') : 'ninguna', archivo: r?.archivo ?? null,
      prompt_hash: hash({ sistema: ctx.prompt.sistema, usuario: ctx.prompt.usuario }), sistema_hash: hash(ctx.prompt.sistema), respuesta_cruda: r?.crudo ?? r?.texto ?? null, extraccion: null, entregado: null };
    let entregado;
    if (!r) {
      entregado = intento ? (ultimos.get(clave) ?? '') : clave === 'etapa1' ? '' : RESPUESTA_ESPERAR;
      entrada.extraccion = { ok: false, avisos: [], error: { codigo: 'sin_respuesta', mensaje: `No hay respuesta guardada para ${clave}${intento ? ' (corrección)' : ''}.` } };
    } else {
      const ex = extraerJson(r.texto);
      entrada.extraccion = { ok: ex.ok, avisos: ex.avisos ?? [], ...(ex.ok ? { bloques: ex.bloques } : { error: ex.error }) };
      entregado = ex.ok ? ex.json : r.texto;
    }
    entrada.entregado = entregado;
    if (!intento) ultimos.set(clave, entregado);
    registro.push(entrada);
    return entregado;
  } };
}
