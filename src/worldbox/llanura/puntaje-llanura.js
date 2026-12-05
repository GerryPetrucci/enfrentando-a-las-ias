import { PESOS_ERA, puntuarEra } from '../era/reglas-era.js';
import { ranking } from '../puntuacion.js';

// Puntaje de llanura: la formula de `era` con cuotas entre las civilizaciones VIVAS (0,40 poblacion, 0,20 territorio, 0,10 ciudades, 0,15 edificios,
// 0,15 ejercito; menos 1 por infraccion). Una eliminada puntua 0 menos sus infracciones.
export const puntuarLlanura = (civs, infracciones = {}) => puntuarEra(civs, infracciones, PESOS_ERA);

const porId = (a, b) => a < b ? -1 : a > b ? 1 : 0;

// Clasificacion final de N civilizaciones (diseno, seccion 7).
// civs: [{id, vivo, poblacion, territorio, ciudades, edificios, ejercito}]; eliminaciones: [{id, anio, puntos_previos}] en el orden en que ocurrieron.
// 1) Una sola viva: 1.o aunque tenga menos puntos (estado 'ganadora'). Varias vivas: por puntos > poblacion > territorio; si no, comparten puesto ('viva').
// 2) Las eliminadas ocupan los puestos siguientes en orden inverso de eliminacion: la ultima en caer es la mejor de ellas. Mismo ano: mas puntos_previos primero;
//    si empatan, comparten puesto. Si mueren TODAS a la vez (ninguna viva), la ultima caida comparte el puesto 1 y no hay ganadora.
// El empate comparte numero de puesto y el siguiente salta, como en una clasificacion deportiva.
export function clasificarLlanura({ civs, eliminaciones = [], infracciones = {} }) {
  const puntos = puntuarLlanura(civs, infracciones);
  const vivas = civs.filter(c => c.vivo);
  const salida = [];
  if (vivas.length > 0) {
    const orden = ranking(vivas.map(c => ({ ...c, participant_id: c.id, puntos: puntos[c.id] })), { supervivencia: vivas.length === 1 });
    for (const f of orden) salida.push({ id: f.id, puesto: f.puesto, puntos: puntos[f.id], estado: vivas.length === 1 ? 'ganadora' : 'viva' });
  }
  const registro = id => eliminaciones.find(e => e.id === id);
  const anioDe = id => registro(id)?.anio ?? -1; // sin registro: se asume la primera en caer (ultimo lugar)
  const previosDe = id => registro(id)?.puntos_previos ?? 0;
  const eliminadas = civs.filter(c => !c.vivo).map(c => c.id);
  const anios = [...new Set(eliminadas.map(anioDe))].sort((a, b) => b - a);
  const tandas = []; // cada tanda: ids que comparten puesto, de la mejor a la peor
  anios.forEach((anio, i) => {
    const grupo = eliminadas.filter(id => anioDe(id) === anio).sort((a, b) => previosDe(b) - previosDe(a) || porId(a, b));
    if (vivas.length === 0 && i === 0) { tandas.push(grupo); return; } // extincion simultanea
    for (const id of grupo) {
      const ultima = tandas.at(-1);
      if (ultima && anioDe(ultima[0]) === anio && previosDe(ultima[0]) === previosDe(id) && !(vivas.length === 0 && tandas.length === 1)) ultima.push(id);
      else tandas.push([id]);
    }
  });
  for (const tanda of tandas) {
    const puesto = salida.length + 1;
    for (const id of tanda) salida.push({ id, puesto, puntos: puntos[id], estado: 'eliminada', ...(anioDe(id) >= 0 ? { anio_eliminacion: anioDe(id) } : {}) });
  }
  return salida;
}
