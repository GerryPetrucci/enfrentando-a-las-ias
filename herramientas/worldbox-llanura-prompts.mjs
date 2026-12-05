#!/usr/bin/env node
// Genera los textos que PEGAS A MANO en el chat de cada modelo (formato «llanura»). Sin juego, sin API, sin token.
//
//   node herramientas/worldbox-llanura-prompts.mjs                         escribe en respuestas-llanura/prompts/ :
//        1-eleccion-inicial.txt   UN solo mensaje: el texto de sistema + la llamada 1 (raza, mineral y bioma)
//        sistema.txt              el texto de sistema solo
//        manifiesto.json          hashes, versiones y tokens estimados (la partida los compara con lo que de verdad usa)
//   Guarda la respuesta de cada modelo TAL CUAL en <tu carpeta>/a/etapa1.txt y <tu carpeta>/b/etapa1.txt, y juega con:
//        node src/worldbox/llanura/correr-llanura.js --respuestas=<tu carpeta> --modelo-a=NOMBRE --modelo-b=NOMBRE
//   Las intervenciones (desarrollo-N.txt, guerra-N.txt) son opcionales: sin archivo, ese modelo espera. No hay modo asistido en la etapa 1.
//
// Opciones: --salida=carpeta  y el calendario de la partida si lo cambias (--anio-muro, --intervenciones, ...): el texto de sistema depende de
// ellos, asi que usa los MISMOS valores al generar los prompts y al jugar.
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hash } from '../src/worldbox/util.js';
import { CATALOGO_ERA, PRESUPUESTO_PUNTOS } from '../src/worldbox/era/reglas-era.js';
import { RECORDATORIO_FORMATO } from '../src/worldbox/era/respuestas/participante-guardado.js';
import { estimarTokens, hashTexto } from '../src/worldbox/era/respuestas/prompts.js';
import { PROMPT_VERSION_LLANURA, RULES_VERSION_LLANURA, totalLlamadasLlanura, validarPartidaLlanura } from '../src/worldbox/llanura/reglas-llanura.js';
import { construirSistemaLlanura, construirUsuarioLlanura } from '../src/worldbox/llanura/prompt-llanura.js';
import { partidaLlanuraDesdeCli } from '../src/worldbox/llanura/correr-llanura.js';
import { leerArgumentos } from './worldbox-era-verificar.mjs';

const SEPARADOR = '--------------------------------------------------------------------------------';

// Texto de sistema, mensaje completo de la llamada 1 y manifiesto. El sistema y el usuario son EXACTAMENTE los que el motor le daria a un modelo por API.
export function generarPromptsLlanura(partida, cat = CATALOGO_ERA) {
  const sistema = construirSistemaLlanura(partida, cat);
  const usuario = construirUsuarioLlanura({ llamada: { numero: 1, de: totalLlamadasLlanura(partida), tipo: 'eleccion', fase: 'inicio' }, anio: 0, presupuesto: { puntos_eleccion: PRESUPUESTO_PUNTOS.etapa1 }, tu: null, rivales: [], observacion: null });
  const borradorCompleto = [sistema, SEPARADOR, 'MENSAJE DE ESTA LLAMADA (JSON):', usuario, RECORDATORIO_FORMATO].join('\n\n');
  const archivos = { 'sistema.txt': sistema, '1-eleccion-inicial.txt': borradorCompleto };
  const manifiesto = {
    version: 1, tipo: 'manifiesto-prompts-llanura', rules_version: RULES_VERSION_LLANURA, prompt_version: PROMPT_VERSION_LLANURA, catalogo_version: cat.catalogo_version, sistema_hash: hash(sistema),
    escenario: { regiones: partida.regiones, tamano_mapa: partida.tamanoMapa, velocidad_desarrollo: partida.velocidadDesarrollo, velocidad_guerra: partida.velocidadGuerra, anio_muro: partida.anioMuro, anio_limite: partida.anioLimite,
      intervenciones_desarrollo: partida.intervencionesDesarrollo, intervenciones_guerra: partida.intervencionesGuerra, ancho_muro: partida.muroAncho, minerales: partida.cantidadMinerales, unidades_iniciales: partida.unidadesIniciales },
    archivos: Object.fromEntries(Object.entries(archivos).map(([n, t]) => [n, { sha256: hashTexto(t), caracteres: t.length, tokens_estimados: estimarTokens(t) }])),
    nota_tokens: 'Estimación con 3,5 bytes por token (no medida con ningún tokenizador). El texto de sistema se pega UNA vez por chat.',
  };
  return { sistema, borradorCompleto, archivos, manifiesto };
}

export async function main(args = process.argv.slice(2), salidaTexto = t => console.log(t)) {
  const o = leerArgumentos(args);
  const partida = partidaLlanuraDesdeCli({ ...o, salida: undefined });
  validarPartidaLlanura(partida);
  const carpeta = resolve(o.salida ?? 'respuestas-llanura/prompts');
  const { archivos, manifiesto } = generarPromptsLlanura(partida);
  await mkdir(carpeta, { recursive: true });
  for (const [nombre, texto] of Object.entries(archivos)) await writeFile(join(carpeta, nombre), texto, 'utf8');
  await writeFile(join(carpeta, 'manifiesto.json'), JSON.stringify(manifiesto, null, 2) + '\n', 'utf8');
  salidaTexto([`Prompts escritos en ${carpeta}`, ...Object.entries(manifiesto.archivos).map(([n, a]) => `  ${n.padEnd(26)} ${String(a.caracteres).padStart(7)} caracteres  ~${a.tokens_estimados} tokens (estimado)`),
    '', 'Abre un chat NUEVO con cada modelo, pega el contenido COMPLETO de 1-eleccion-inicial.txt y guarda su respuesta tal cual en:',
    '  <tu carpeta>/a/etapa1.txt   (modelo A)   y   <tu carpeta>/b/etapa1.txt   (modelo B)',
    'Luego: node src/worldbox/llanura/correr-llanura.js --respuestas=<tu carpeta> --modelo-a=NOMBRE --modelo-b=NOMBRE'].join('\n'));
  return 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then(c => { process.exitCode = c; }).catch(e => { console.error(`worldbox-llanura-prompts: ${e.codigo ?? e.message}`); process.exitCode = 2; });
}
