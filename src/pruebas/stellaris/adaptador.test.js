import { tmpdir } from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, appendFile, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { crearAdaptadorStellaris, METODOS } from '../../stellaris/adaptador-stellaris.js';
import { crearLectorLog } from '../../stellaris/lector-log.js';

function banco(opciones = {}) {
  const archivos = [], llamadas = [], esperas = [];
  let ms = 0, lectura = 0;
  const dependencias = {
    escribirOrdenes: async texto => { archivos.push(texto); },
    invocarInyector: async x => { llamadas.push(x); },
    leerLog: async () => ({ volcados: ++lectura % 2 === 0 ? [{ fecha: '2203.7.1', filas: [{ asiento: 1 }] }] : [] }),
    leerSav: async () => ({ fecha: '2203.7.1', imperios: [{ ia_asiento: 1, victory_score: 10 }] }),
    reloj: { ahora: () => ms, dormir: async n => { esperas.push(n); ms += n; } },
    ...opciones,
  };
  return { a: crearAdaptadorStellaris(dependencias), archivos, llamadas, esperas };
}
test('ejecutar espera la confirmación IA_DEC del juego: aplicada, no_aplicada o sin confirmar', async () => {
  const dec = estado => ({ volcados: [], decisiones: [{ fecha: '2230.1.1', campos: { accion: 'politica', asiento: '2', estado } }] });
  for (const estado of ['aplicada', 'no_aplicada']) {
    let n = 0;
    const { a } = banco({ leerLog: async () => (++n === 1 ? { volcados: [] } : dec(estado)) });
    const r = await a.ejecutar({ accion: 'politica', parametros: { asiento: 2, grupo: 'economia', opcion: 'militar' } });
    assert.deepEqual([r.resultado, r.confirmada], [estado, true]);
  }
  // Sin línea de confirmación dentro del plazo: queda enviada y sin confirmar (no se inventa el resultado).
  const { a } = banco({ leerLog: async () => ({ volcados: [] }), esperaMs: 200 });
  const r = await a.ejecutar({ accion: 'edicto', parametros: { asiento: 1, clave: 'investigacion' } });
  assert.deepEqual([r.resultado, r.confirmada], ['enviada', false]);
  // Pausar no espera confirmación de decreto.
  assert.equal((await banco().a.ejecutar({ accion: 'pausar' })).resultado, 'enviada');
});

test('interfaz completa; solo guerra verificada; reinicio manual y terminal desconocido', async () => {
  const { a } = banco();
  assert.ok(METODOS.every(m => typeof a[m] === 'function'));
  const info = await a.info();
  assert.deepEqual(info.acciones.map(x => [x.nombre, x.verificada]), [['declarar_guerra', true]]);
  assert.equal(info.determinista, false);
  await assert.rejects(a.reiniciarEscenario(), /manual/);
  const terminal = await a.estadoTerminal();
  assert.equal(terminal.terminal, null);
  assert.equal(terminal.arbitro.imperios[0].victory_score, 10);
});
test('nada inválido llega al escritor ni al inyector; no se afirma efecto confirmado', async () => {
  const { a, archivos, llamadas } = banco();
  await assert.rejects(a.ejecutar([{ accion: 'pausar' }, { accion: 'observe' }]), /lista blanca/);
  await assert.rejects(a.ejecutar({ accion: 'declarar_guerra', parametros: { atacante: 0, objetivo: 2 } }), /Asientos/);
  assert.equal(archivos.length, 0);
  assert.equal(llamadas.length, 0);
  const r = await a.ejecutar({ accion: 'declarar_guerra', parametros: { atacante: 1, objetivo: 2 } });
  assert.equal(r.confirmada, false);
  assert.deepEqual(llamadas[0], { accion: 'consola', texto: 'run ia_ordenes.txt' });
});
test('observar espera un volcado nuevo y completo, no devuelve el anterior', async () => {
  let n = 0;
  const { a } = banco({ leerLog: async () => ({ volcados: ++n === 1 ? [{ fecha: '2200.1.1' }] : n === 3 ? [{ fecha: '2201.1.1', filas: [] }] : [] }) });
  assert.equal((await a.observar()).fecha, '2201.1.1');
});
test('ausencia de volcado termina con error acotado', async () => {
  const { a, esperas } = banco({ leerLog: async () => ({ volcados: [] }), esperaMs: 100 });
  await assert.rejects(a.observar(), /Sin volcado nuevo/);
  assert.deepEqual(esperas, [50, 50]);
});
test('avance cronometrado: velocidad en pausa, avance del inyector y vuelta a pausa; cerrar impide más órdenes', async () => {
  const { a, archivos, llamadas } = banco();
  assert.equal((await a.avanzar({ segundos_reales: 2, velocidad: 4 })).observacion.fecha, '2203.7.1');
  assert.equal(archivos[0], 'game_paused true\ngame_speed 4');
  assert.deepEqual(llamadas[1], { accion: 'avanzar', texto: '2' });
  assert.equal(archivos[1], 'game_paused true');
  await a.cerrar();
  await assert.rejects(a.ejecutar({ accion: 'reanudar' }), /cerrado/);
  assert.equal((await a.info()).estado, 'cerrado');
});
test('fallo del avance intenta pausar; fallos del inyector se propagan sin éxito ficticio', async () => {
  const { a, archivos } = banco({ invocarInyector: async x => { if (x.accion === 'avanzar') throw new Error('avance roto'); } });
  await assert.rejects(a.avanzar({ segundos_reales: 1 }), /avance roto/);
  assert.equal(archivos.at(-1), 'game_paused true');
  const b = banco({ invocarInyector: async () => { throw new Error('NO_PRIMER_PLANO'); } });
  await assert.rejects(b.a.ejecutar({ accion: 'pausar' }), /NO_PRIMER_PLANO/);
});
test('serializa escritura y run para que órdenes concurrentes no se sobrescriban', async () => {
  const pasos = [];
  const { a } = banco({
    escribirOrdenes: async x => { pasos.push(x); await Promise.resolve(); },
    invocarInyector: async x => { pasos.push(x.texto); },
  });
  await Promise.all([a.ejecutar({ accion: 'pausar' }), a.ejecutar({ accion: 'reanudar' })]);
  assert.deepEqual(pasos, ['game_paused true', 'run ia_ordenes.txt', 'game_paused false', 'run ia_ordenes.txt']);
});
test('ciclo con archivos reales de muestra e inyector simulado: pausar, leer, guerra, avanzar', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 's1-prueba-ciclo-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const archivoLog = path.join(dir, 'game.log'), archivoRun = path.join(dir, 'ia_ordenes.txt');
  const prefijo = '[2203.7.1] Log effect, file:  line: 1. ';
  await writeFile(archivoLog, '');
  let tiempo = 0;
  const a = crearAdaptadorStellaris({
    escribirOrdenes: texto => writeFile(archivoRun, texto),
    invocarInyector: async ({ accion, texto }) => {
      if (accion === 'avanzar') return;
      assert.equal(texto, 'run ia_ordenes.txt');
      const run = await readFile(archivoRun, 'utf8');
      if (run.includes('IA_VOLCADO_INICIO')) await appendFile(archivoLog,
        prefijo + 'IA_VOLCADO_INICIO fecha=2203.7.1\n' + prefijo +
        'IA_ESTADO asiento=1 planetas=1 tamano=20 naval=3 energia=100 minerales=50 aleaciones=25 energia_mes=2\n' +
        prefijo + 'IA_VOLCADO_FIN\n');
      if (run.includes('declare_war')) await appendFile(archivoLog, prefijo + 'IA_DEC A_EN_GUERRA=si\n');
    },
    leerLog: crearLectorLog(archivoLog), leerSav: async () => ({ fecha: '2203.7.1', imperios: [] }),
    reloj: { ahora: () => tiempo, dormir: async n => { tiempo += n; } },
  });
  assert.equal((await a.observar()).filas[0].energia, 100);
  await a.ejecutar({ accion: 'declarar_guerra', parametros: { atacante: 1, objetivo: 2 } });
  assert.equal((await a.avanzar({ segundos_reales: 1 })).observacion.filas[0].asiento, 1);
  assert.match(await readFile(archivoLog, 'utf8'), /IA_DEC A_EN_GUERRA=si/);
  await a.cerrar();
});
