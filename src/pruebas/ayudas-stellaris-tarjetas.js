// Ayudas de src/pruebas/stellaris-tarjetas.test.js: la partida de muestra (recorte de un ensayo real, sin respuestas de modelos: los discursos son «Decision de prueba»)
// y un «peor caso» con los textos al limite de las reglas (nombre de 40 caracteres, lema de 140, discursos de 200, tres decretos de nombre largo, errores, guerra y tregua)
// para comprobar en el navegador que nada se sale de la zona segura.

import { fileURLToPath } from 'node:url';
import { leerEventos, modeloTarjetasStellaris } from '../../herramientas/stellaris-tarjetas.mjs';

export const RUTA_MUESTRA = fileURLToPath(new URL('./stellaris-tarjetas-muestra.jsonl', import.meta.url));
export const eventosMuestra = () => leerEventos(RUTA_MUESTRA);
export const modeloMuestra = (opciones = {}) => modeloTarjetasStellaris({ eventos: eventosMuestra(), ...opciones });

const repetir = (texto, largo) => { let t = ''; while ([...t].length < largo) t += `${texto} `; return [...t.trim()].slice(0, largo).join('').trim(); };

export function modeloPeorCaso() {
  const m = structuredClone(modeloMuestra({ modelos: ['Claude Sonnet 4.5', 'Gemini 2.5 Flash-Lite', 'DeepSeek V3.2 Exp'] }));
  const nombres = ['Gran Hegemonía de los Siete Soles Rojos', 'Mancomunidad Libre de Kepler y Andrómeda', 'Supercalifragilisticoespialidosamente'];
  m.asientos.forEach((a, i) => {
    a.imperio.nombre = nombres[i];
    a.imperio.lema = repetir('Nuestros mundos miran al horizonte y ninguna estrella quedará sin nombre ni bandera.', 140);
    a.imperio.eticas = ['Espiritualista fanático', 'Xenófobo', i === 2 ? 'Igualitaria' : 'Militarista'].slice(0, 3);
    a.imperio.civicos = ['Arquitectura funcional', 'Burocracia eficiente'];
    a.imperio.especie = 'Vorlonianos del Borde';
    a.imperio.clase = 'Moluscoide';
    a.imperio.rasgos = ['Aprenden Rápido', 'Con talento'];
    a.imperio.omision = i === 1;
  });
  for (const v of m.ventanas) {
    v.lados = v.lados.map((l) => ({
      asiento: l.asiento, eliminado: false,
      decretos: [
        { accion: 'postura', familia: 'postura', nombre: 'Constructores de federación', objetivo: null, estado: 'aplicada' },
        { accion: 'edicto', familia: 'edicto', nombre: 'Subsidios de investigación', objetivo: null, estado: 'no_aplicada' },
        { accion: 'declarar_guerra', familia: 'diplomacia', nombre: 'Declarar la guerra', objetivo: (l.asiento % 3) + 1, estado: 'sin_confirmar' },
      ],
      errores: ['Familia repetida: postura', 'Máximo 3 decretos por ventana', 'Objetivo ausente o eliminado'],
      discurso: repetir('Que tiemblen las estrellas: nuestra flota no descansará hasta que la galaxia entera conozca el nombre de nuestro imperio y su gloria.', 200),
      marcador: { colonias: 123, flota: 4567, energia: 1234567.8, guerra: [(l.asiento % 3) + 1], tregua: [((l.asiento + 1) % 3) + 1] },
    }));
  }
  m.resultado.filas[2] = { ...m.resultado.filas[2], eliminado: true, fecha_eliminacion: '2291.07.14', puntos: null };
  return m;
}
