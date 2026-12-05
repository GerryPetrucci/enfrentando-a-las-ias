// La vista conserva cifras del volcado; nunca usa el nombre localizado del juego.
export function crearObservacion(volcado, participantes, vigentes = {}, eliminados = []) {
  if (!volcado || !Array.isArray(volcado.filas)) throw new Error('Volcado inválido');
  return {
    fecha: volcado.fecha,
    filas: participantes.map(p => {
      const filas = volcado.filas.filter(f => f.asiento === p.asiento);
      if (filas.length > 1) throw new Error('Asiento repetido en volcado');
      const f = filas[0];
      if (!f && !eliminados.some(e => e.asiento === p.asiento)) throw new Error('Asiento ausente sin eliminación confirmada: ' + p.asiento);
      return { asiento: p.asiento, nombre: p.diseno.nombre,
        ...Object.fromEntries(['planetas', 'tamano', 'naval', 'energia', 'minerales', 'aleaciones', 'energia_mes', 'guerra', 'tregua'].map(k => [k, f?.[k] ?? null])),
        decretos_vigentes: structuredClone(vigentes[p.asiento] ?? { postura: null, politica: {}, edictos: [] }),
        eliminado: eliminados.some(e => e.asiento === p.asiento) || f?.planetas === 0 };
    }),
  };
}

export function actualizarVigentes(vigentes, asiento, decreto) {
  const v = vigentes[asiento] ??= { postura: null, politica: {}, edictos: [] };
  if (decreto.accion === 'postura') v.postura = decreto.tipo;
  if (decreto.accion === 'politica') v.politica[decreto.grupo] = decreto.opcion;
  if (decreto.accion === 'edicto' && !v.edictos.includes(decreto.clave)) v.edictos.push(decreto.clave);
}
