import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validarDiseno, generarEntradaImperio, generarLocalizacion } from './diseno-imperio.js';
import { generarEscenario, generarInicializadores } from './escenario.js';

export const MOD_REPO = fileURLToPath(new URL('../../stellaris-puente/mod/iapuente/', import.meta.url));

// Preparar todo antes de escribir: un diseño inválido no deja un mod parcial.
// El array ya está asignado a asientos 1-3 por el motor; aquí no se sortea ni se llama modelos.
export function prepararMod(entradas) {
  if (!Array.isArray(entradas) || entradas.length !== 3) throw new Error('Se requieren exactamente 3 entradas { modelo, diseno }');
  const imperios = entradas.map((e, i) => {
    if (!e || typeof e !== 'object' || Array.isArray(e) || Object.keys(e).some(k => !['modelo', 'diseno'].includes(k)) || typeof e.modelo !== 'string' || !e.modelo.trim() || [...e.modelo].length > 80) throw new Error('Entrada ' + (i + 1) + ': modelo inválido');
    const r = validarDiseno(e.diseno);
    if (!r.valido) throw new Error('Asiento ' + (i + 1) + ': ' + r.errores.join('; '));
    return generarEntradaImperio(r.diseno, i + 1);
  }).join('\n');
  return {
    'prescripted_countries/ia_modelos.txt': '# Generado; solo claves del catálogo de diseño.\n' + imperios,
    'localisation/english/ia_puente_l_english.yml': generarLocalizacion(entradas),
    // El juego se juega en español (decisión del usuario, 24-11-2026): misma localización en l_spanish.
    'localisation/spanish/ia_puente_l_spanish.yml': generarLocalizacion(entradas, 'spanish'),
    'map/setup_scenarios/ia_arena.txt': generarEscenario(),
    'common/solar_system_initializers/ia_puente_initializers.txt': generarInicializadores(),
  };
}

export async function generarMod(entradas, { simular = false } = {}) {
  const archivos = prepararMod(entradas);
  if (!simular) {
    for (const [relativa, texto] of Object.entries(archivos)) {
      const destino = path.join(MOD_REPO, relativa);
      await mkdir(path.dirname(destino), { recursive: true });
      await writeFile(destino, texto, 'utf8');
    }
  }
  return archivos;
}

export async function principal(args) {
  let archivo, simular = false;
  for (const arg of args) {
    if (arg === '--simular' && !simular) simular = true;
    else if (arg.startsWith('--archivo=') && !archivo && arg.length > 10) archivo = arg.slice(10);
    else throw new Error('Uso: node src/stellaris/generar-mod.mjs --archivo=ruta.json [--simular]');
  }
  if (!archivo) throw new Error('Falta --archivo=ruta.json');
  const entradas = JSON.parse(await readFile(path.resolve(archivo), 'utf8'));
  const archivos = await generarMod(entradas, { simular });
  // Simular incluye los contenidos completos para que el operador pueda revisarlos.
  process.stdout.write(JSON.stringify({ simular, destino: MOD_REPO, archivos }, null, 2) + '\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2)).catch(e => { process.stderr.write(e.message + '\n'); process.exitCode = 1; });
}
