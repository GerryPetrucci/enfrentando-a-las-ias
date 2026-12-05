// Instala el descriptor externo y conserva los demás mods y opciones.
import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MOD = fileURLToPath(new URL('./mod/iapuente/', import.meta.url));
export async function instalarMod({ documentos = path.join(process.env.USERPROFILE ?? '', 'OneDrive', 'Documents', 'Paradox Interactive', 'Stellaris'), simular = false } = {}) {
  const carpeta = path.resolve(documentos);
  const destino = path.join(carpeta, 'mod', 'iapuente.mod');
  const carga = path.join(carpeta, 'dlc_load.json');
  let configuracion = {};
  try { configuracion = JSON.parse(await readFile(carga, 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (!configuracion || typeof configuracion !== 'object' || Array.isArray(configuracion) ||
      (configuracion.enabled_mods !== undefined && (!Array.isArray(configuracion.enabled_mods) || !configuracion.enabled_mods.every(x => typeof x === 'string')))) {
    throw new Error('dlc_load.json inválido: no se modifica');
  }
  const descriptor = await readFile(path.join(MOD, 'descriptor.mod'), 'utf8');
  const texto = descriptor.trimEnd() + '\npath="' + MOD.replaceAll('\\', '/').replace(/\/$/, '') + '"\n';
  const mods = configuracion.enabled_mods ?? [];
  const fusion = { ...configuracion, enabled_mods: mods.includes('mod/iapuente.mod') ? mods : [...mods, 'mod/iapuente.mod'] };
  const plan = { simular, documentos: carpeta, escrituras: [
    { archivo: destino, contenido: texto },
    { archivo: carga, contenido: JSON.stringify(fusion, null, 2) + '\n' },
  ] };
  if (!simular) {
    await mkdir(path.dirname(destino), { recursive: true });
    for (const { archivo, contenido } of plan.escrituras) {
      const temporal = archivo + '.iapuente.tmp';
      await writeFile(temporal, contenido, 'utf8');
      await rename(temporal, archivo);
    }
  }
  return plan;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const opciones = {};
    for (const arg of process.argv.slice(2)) {
      if (arg === '--simular') opciones.simular = true;
      else if (arg.startsWith('--documentos=') && arg.length > 13) opciones.documentos = arg.slice(13);
      else throw new Error('Argumento desconocido: ' + arg);
    }
    console.log(JSON.stringify(await instalarMod(opciones), null, 2));
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
