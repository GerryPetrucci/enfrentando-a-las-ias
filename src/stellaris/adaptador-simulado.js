import { crearRng } from '../rng.js';
import { describirDecreto } from './reglas-decretos.js';
import { actualizarVigentes } from './observacion.js';

// Mundo de juguete: estas fórmulas NO imitan Stellaris ni predicen su balance.
export function crearAdaptadorSimulado({ semilla = 1 } = {}) {
  const rng = crearRng(semilla);
  let ano = 2200, cerrado = false;
  let filas = [1, 2, 3].map(asiento => ({ asiento, planetas: 3, tamano: 30, naval: 10,
    energia: 200, minerales: 200, aleaciones: 100, energia_mes: 4, guerra: [], tregua: [] }));
  const vigentes = {}, treguas = new Map();
  let pendientes = [];
  const exigirAbierto = () => { if (cerrado) throw new Error('Adaptador cerrado'); };
  const foto = () => ({ origen: 'simulado', fecha: `${ano}.01.01`, filas: structuredClone(filas) });
  const anotar = () => pendientes.push(foto());
  function paso() {
    ano++;
    for (const [pareja, hasta] of treguas) if (hasta <= ano) treguas.delete(pareja);
    for (const f of filas) {
      f.tregua = filas.filter(g => g.asiento !== f.asiento && treguas.has([f.asiento, g.asiento].sort().join('-'))).map(g => g.asiento);
      if (f.planetas === 0) continue;
      const v = vigentes[f.asiento];
      f.energia_mes = f.planetas * 2 - f.guerra.length * 3;
      f.energia += f.energia_mes * 12;
      f.minerales += 12 + (v?.edictos.includes('mineria') ? 12 : 0);
      f.aleaciones += v?.politica.economia === 'militar' ? 8 : 4;
      f.naval += v?.postura === 'conquista' ? 3 : 1;
      if (!f.guerra.length && rng() < 0.06) f.planetas++;
      f.tamano = f.planetas * 10;
    }
    for (const a of filas) for (const b of filas) {
      if (a.asiento >= b.asiento || !a.guerra.includes(b.asiento) || !a.planetas || !b.planetas) continue;
      if (rng() < 0.25) {
        const perdedor = a.naval + rng() * 20 < b.naval ? a : b;
        const ganador = perdedor === a ? b : a;
        perdedor.planetas--; ganador.planetas++;
      }
    }
    for (const f of filas) {
      f.tamano = f.planetas * 10;
      f.guerra = f.guerra.filter(n => f.planetas > 0 && filas.find(g => g.asiento === n).planetas > 0);
    }
    anotar();
  }
  return {
    async info() { return { origen: 'simulado', determinista: true, protocolo: 'stellaris-1', capacidades: { semilla: true, terminal: true } }; },
    async reiniciarEscenario() { throw new Error('Crear una instancia nueva con la misma semilla para repetir'); },
    async observar() { exigirAbierto(); return foto(); },
    consumirVolcados() { const r = pendientes; pendientes = []; return r; },
    async ejecutar(ordenes) {
      exigirAbierto();
      for (const { accion, parametros: p } of Array.isArray(ordenes) ? ordenes : [ordenes]) {
        const asiento = p?.asiento ?? p?.atacante;
        const { asiento: ignorado, atacante: ignorado2, ...valores } = p ?? {};
        const decreto = { accion, ...valores };
        describirDecreto(decreto);
        const f = filas.find(f => f.asiento === asiento), g = filas.find(f => f.asiento === p.objetivo);
        if (!f?.planetas) throw new Error('Asiento ausente o eliminado');
        if (accion === 'declarar_guerra') {
          if (!g?.planetas || g === f) throw new Error('Objetivo inválido');
          if (!f.guerra.includes(g.asiento)) f.guerra.push(g.asiento);
          if (!g.guerra.includes(f.asiento)) g.guerra.push(f.asiento);
        } else if (accion === 'firmar_paz') {
          f.guerra = f.guerra.filter(n => n !== g.asiento);
          g.guerra = g.guerra.filter(n => n !== f.asiento);
          treguas.set([f.asiento, g.asiento].sort().join('-'), ano + 10);
          f.tregua = [...new Set([...f.tregua, g.asiento])];
          g.tregua = [...new Set([...g.tregua, f.asiento])];
        } else actualizarVigentes(vigentes, asiento, decreto);
      }
      return { origen: 'simulado', resultado: 'aplicada', confirmada: true };
    },
    async avanzar({ segundos_reales, velocidad = 5 } = {}) {
      exigirAbierto();
      if (!Number.isFinite(segundos_reales) || segundos_reales <= 0 || segundos_reales > 60 || ![1, 2, 3, 4, 5].includes(velocidad)) throw new Error('Avance inválido');
      // Una llamada es un año de juguete, independiente del tiempo real solicitado.
      paso();
      return { origen: 'simulado', observacion: foto() };
    },
    async estadoTerminal() {
      exigirAbierto();
      return { origen: 'simulado', terminal: ano >= 2300, soportado: true,
        archivo: 'autosave_2300.01.01.sav', arbitro: { fecha: `${ano}.01.01`, imperios: filas.map(f => ({
          ia_asiento: f.asiento, victory_score: f.planetas * 100 + f.aleaciones + f.naval,
          military_power: f.naval * 10, economy_power: f.planetas * 20 + f.minerales / 100,
        })) } };
    },
    async cerrar() { cerrado = true; return { origen: 'simulado', cerrado: true }; },
  };
}
