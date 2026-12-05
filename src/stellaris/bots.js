import { DISENO_POR_OMISION } from './diseno-imperio.js';

export const NOMBRES_BOTS = ['cientifico', 'conquistador', 'pacifista', 'roto'];
export function responderBot(nombre, { ventana, asiento, estado, intento = 1 }) {
  if (!NOMBRES_BOTS.includes(nombre)) throw new Error('Bot desconocido: ' + nombre);
  if (nombre === 'roto') {
    if (ventana === 'V1' || ventana === 'V2') return '{JSON roto';
    return JSON.stringify({ decretos: [{ accion: 'postura', tipo: 'ciencia' }, { accion: 'postura', tipo: 'conquista' }, { accion: 'edicto', clave: 'inventado' }, { accion: 'edicto', clave: 'mineria' }], discurso: 'Error deliberado' });
  }
  if (ventana === 'V1') {
    const diseno = structuredClone(DISENO_POR_OMISION);
    diseno.nombre = { cientifico: 'Liga Sabia', conquistador: 'Corona Estelar', pacifista: 'Union Serena' }[nombre];
    if (nombre === 'conquistador') Object.assign(diseno, { etica: ['militarista_fanatica', 'autoritaria'], autoridad: 'imperial', civicos: ['cultura_guerrera', 'gremios_mineros'] });
    if (nombre === 'pacifista') Object.assign(diseno, { etica: ['pacifista', 'igualitaria', 'xenofila'], autoridad: 'democratica', civicos: ['fundacion_idealista', 'ambientalismo'] });
    return JSON.stringify(diseno);
  }
  const propio = estado.filas.find(f => f.asiento === asiento);
  const decretos = [{ accion: 'postura', tipo: nombre === 'conquistador' ? 'conquista' : 'ciencia' },
    { accion: 'edicto', clave: nombre === 'conquistador' ? 'mineria' : 'investigacion' }];
  const objetivo = estado.filas.find(f => f.asiento !== asiento && !f.eliminado && !(propio.guerra ?? []).includes(f.asiento) && !(propio.tregua ?? []).includes(f.asiento));
  if (nombre === 'conquistador' && ventana !== 'V2' && objetivo) decretos.push({ accion: 'declarar_guerra', objetivo: objetivo.asiento });
  else if (nombre === 'pacifista' && propio.guerra?.length) decretos.push({ accion: 'firmar_paz', objetivo: propio.guerra[0] });
  else decretos.push({ accion: 'politica', grupo: nombre === 'pacifista' ? 'guerra' : 'economia', opcion: nombre === 'pacifista' ? 'ninguna' : 'militar' });
  return JSON.stringify({ decretos, discurso: 'Decision de prueba ' + ventana });
}
