import { crearRng } from '../../rng.js';
import { copiar, exigir, entero, hash, ErrorArena, PROTOCOLO, SEMILLA_MAX } from '../util.js';
import { ACCIONES_REAL } from '../reglas.js';
import { CATALOGO_ERA, biomaCompatible } from '../era/reglas-era.js';
import { normalizarEstadoEra } from '../era/observacion-era.js';

// Adaptador SIMULADO del formato «llanura» (pruebas, ensayos y bots sin abrir WorldBox) para 2 a 4 civilizaciones. NO reproduce WorldBox: es un modelo
// grueso de crecimiento, muro y guerra con la forma de las respuestas del puente (docs/worldbox-protocolo.md). Todo lleva origen «simulado».
// Determinista: misma semilla + mismas ordenes = mismo resultado.
// sim: { letalidad (0.12), eliminaciones: [{ id, anio }] }  -> la civilizacion `id` muere al llegar al ano `anio` (para probar eliminaciones sin guerra).
const VELOCIDADES = ['x1', 'x2', 'x3', 'x4', 'x5', 'x10', 'x15', 'x20', 'x40'];
const RECURSO_DE = { mineral_stone: 'stone', mineral_metals: 'common_metals', mineral_silver: 'silver', mineral_gold: 'gold', mineral_gems: 'gems', mineral_mythril: 'mythril', mineral_adamantine: 'adamantine', mineral_bones: 'bones' };
const par = (a, b) => [a, b].sort().join('|');

export function crearAdaptadorLlanuraSimulado({ sim = {} } = {}) {
  let mundo = null, rng, escenarioN = 0;
  const listo = () => exigir(mundo, 'no_listo');
  const f = id => { listo(); const x = mundo.facs.find(y => y.id === id); exigir(x, 'solicitud_invalida'); return x; };
  const anio = () => 1 + Math.floor(mundo.t / 60);
  const evento = (tipo, extra = {}) => { mundo.eventos.push({ i: mundo.eventos.length, tipo, anio: anio(), t_juego_s: Math.round(mundo.t * 10) / 10, t_real_s: Math.round(mundo.tReal * 10) / 10, ...extra }); };
  const recalcular = x => {
    x.ciudades = x.vivo ? Math.min(10, 1 + Math.floor(x.pob / 150)) : 0;
    x.territorio = x.vivo ? 12 + 4 * (x.ciudades - 1) + Math.floor(x.pob / 25) : 0;
    x.edificios = x.vivo ? Math.floor(x.pob * 0.9) + 1 : 0;
    x.ejercito = x.vivo ? Math.floor(x.pob * 0.18) : 0;
  };
  const resumen = x => ({ id: x.id, vivo: x.vivo, especie: x.especie, poblacion: x.pob, ciudades: x.ciudades, territorio: x.territorio, recursos: 0, objetivos: x.ciudades, cooldowns: {}, ejercito: x.ejercito, edificios: x.edificios });
  const vivas = () => mundo.facs.filter(x => x.vivo);
  const morir = x => { x.pob = 0; x.vivo = false; x.eliminadaEn = anio(); recalcular(x); evento('civilizacion_eliminada', { faccion: x.id }); };
  function pasoAnio() {
    mundo.t += 60;
    for (const x of vivas()) {
      const ciudadesAntes = x.ciudades, K = 80 * x.ciudades + 6 * x.territorio;
      x.pob = Math.max(1, x.pob + Math.round(x.pob * 0.05 * Math.max(0, 1 - x.pob / K) * (0.9 + 0.2 * rng())) + (x.pob < 20 ? 1 : 0));
      if (x.depositos > 0 && mundo.t / 60 % 2 === 0) { x.depositos--; x.almacen[RECURSO_DE[x.mineral]]++; }
      recalcular(x);
      if (x.ciudades > ciudadesAntes) evento('ciudad_fundada', { faccion: x.id });
    }
    if (!mundo.muro) {
      const letalidad = sim.letalidad ?? 0.12;
      for (const clave of mundo.guerras) {
        const [a, b] = clave.split('|').map(id => mundo.facs.find(x => x.id === id));
        if (!a.vivo || !b.vivo) continue;
        const golpe = x => Math.round(x.ejercito * letalidad * (0.8 + 0.4 * rng()));
        const da = golpe(b), db = golpe(a);
        a.pob = Math.max(0, a.pob - da); b.pob = Math.max(0, b.pob - db);
        for (const x of [a, b]) { if (x.pob === 0) morir(x); else recalcular(x); }
      }
    }
    for (const e of sim.eliminaciones ?? []) { const x = mundo.facs.find(y => y.id === e.id); if (x?.vivo && anio() >= e.anio) morir(x); }
  }
  return {
    async info() {
      return { protocolo: PROTOCOLO, origen: 'simulado', puente: { nombre: 'simulador-llanura', version: 'llanura-1.0' }, juego: { nombre: 'WorldBox (llanura simulada)', version: 'simulado' }, estado: 'listo',
        capacidades: { reiniciar: true, semilla: true, avanzar: true, terminal: true, multi_faccion: true, era: true, era_velocidad: true, camara: true, interfaz: true },
        acciones: Object.entries(ACCIONES_REAL).map(([nombre, a]) => ({ nombre, descripcion: a.texto, verificada: true, parametros: copiar(a.parametros) })),
        limites: { max_segundos_avance: 120, max_acciones_por_turno: 3 } };
    },
    async reiniciarEscenario({ semilla, tamano_mapa = 192, facciones, opciones = {} }) {
      const ll = opciones.llanura;
      exigir(opciones.era === undefined && ll !== undefined && typeof ll === 'object', 'solicitud_invalida');
      exigir(entero(semilla, 0, SEMILLA_MAX) && entero(tamano_mapa, 16, 10000) && tamano_mapa % 16 === 0 && Array.isArray(facciones) && facciones.length >= 2 && facciones.length <= 4 && ll.regiones === facciones.length && new Set(facciones.map(x => x.id)).size === facciones.length, 'solicitud_invalida');
      const razas = new Set(CATALOGO_ERA.razas.map(r => r.id));
      for (const x of facciones) exigir(typeof x.id === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(x.id) && razas.has(x.especie ?? 'human'), 'solicitud_invalida');
      for (const [id, bioma] of Object.entries(ll.biomas ?? {})) {
        const fac = facciones.find(x => x.id === id);
        exigir(fac && CATALOGO_ERA.biomas.some(b => b.id === bioma), 'solicitud_invalida');
        if (!biomaCompatible(fac.especie ?? 'human', bioma)) throw new ErrorArena('error_interno'); // el juego real: «no se encontraron sitios validos»
      }
      for (const m of ll.minerales ?? []) exigir(RECURSO_DE[m.mineral] && facciones.some(x => x.id === m.faccion) && entero(m.cantidad, 1, 24), 'solicitud_invalida');
      const vel = opciones.velocidad ?? 'x5';
      exigir(VELOCIDADES.includes(vel), 'solicitud_invalida');
      rng = crearRng(semilla); escenarioN++;
      const facs = facciones.map((x, region) => {
        const m = (ll.minerales ?? []).find(y => y.faccion === x.id);
        const nueva = { id: x.id, region, especie: x.especie ?? 'human', bioma: ll.biomas?.[x.id] ?? null, mineral: m?.mineral ?? null, depositos: m?.cantidad ?? 0, pob: opciones.unidades_iniciales ?? 4, vivo: true, eliminadaEn: null,
          almacen: Object.fromEntries(Object.values(RECURSO_DE).concat('wood', 'leather').map(k => [k, 0])), creadas: 0, poderes: 0, donado: 0 };
        recalcular(nueva); return nueva;
      });
      mundo = { semilla, facs, regiones: facciones.length, t: 0, tReal: 0, vel, muro: ll.muro != null, guerras: new Set(), eventos: [], leyes: ll.leyes ?? {}, edad: ll.edad ?? 'age_hope' };
      evento('era_iniciada', { facciones: facs.length, muro: mundo.muro, formato: 'llanura' });
      if (mundo.muro) evento('muro_puesto');
      return { escenario_id: `llanura-sim-${escenarioN}`, hash_mundo: hash({ semilla, escenarioN, razas: facs.map(x => x.especie) }), semilla_usada: semilla,
        mundo: { ancho: tamano_mapa, alto: tamano_mapa, plantilla: opciones.plantilla ?? 'boring_plains', tamano: 'small', velocidad: vel, unidades_iniciales: opciones.unidades_iniciales ?? 4 },
        facciones: facs.map(x => ({ id: x.id, especie: x.especie, calidad_sitio: 400 })), era: { preparacion: { formato: 'llanura', regiones: facs.length, biomas: ll.biomas ?? {}, muro: ll.muro ?? null, depositos: facs.map(x => ({ faccion: x.id, mineral: x.mineral, cantidad: x.depositos })) } } };
    },
    async observar(id) { const x = f(id); return { origen: 'simulado', turno_juego: Math.floor(mundo.t / 60), tiempo_juego_s: mundo.t, faccion: resumen(x), rivales: mundo.facs.filter(y => y.id !== id).map(resumen), mundo: { tamano_mapa: 576, libres: 100 } }; },
    async ejecutar({ faccion, accion, parametros }) {
      const x = f(faccion);
      if (!x.vivo) return { resultado: 'rechazada', codigo: 'eliminado' };
      const objetivo = () => mundo.facs.find(y => y.id === parametros.objetivo && y.id !== x.id && y.vivo);
      if (accion === 'crear_unidades') {
        const n = Math.min(parametros.cantidad, 10 - x.creadas); x.creadas += n; x.pob += n; recalcular(x);
        return { resultado: n > 0 ? 'ejecutada' : 'sin_efecto', codigo: n === parametros.cantidad ? 'ok' : 'parcial', efecto: { pedidas: parametros.cantidad, creadas: n } };
      }
      if (accion === 'donar_recursos') { x.donado += parametros.cantidad; x.almacen[parametros.recurso] = (x.almacen[parametros.recurso] ?? 0) + parametros.cantidad; return { resultado: 'ejecutada', codigo: 'ok', efecto: { donados: parametros.cantidad } }; }
      if (accion === 'bendecir') { x.poderes++; x.pob += parametros.gotas; recalcular(x); return { resultado: 'ejecutada', codigo: 'ok', efecto: { gotas: parametros.gotas } }; }
      if (accion === 'maldecir' || accion === 'incendiar') {
        const o = objetivo(); if (!o) return { resultado: 'rechazada', codigo: 'objetivo_invalido' };
        x.poderes++; o.pob = Math.max(1, o.pob - parametros.gotas * 2); recalcular(o); return { resultado: 'ejecutada', codigo: 'ok', efecto: { gotas: parametros.gotas } };
      }
      if (accion === 'declarar_guerra') {
        const o = objetivo(); if (!o) return { resultado: 'rechazada', codigo: 'objetivo_invalido' };
        const clave = par(x.id, o.id);
        if (mundo.guerras.has(clave)) return { resultado: 'rechazada', codigo: 'ya_en_guerra' };
        mundo.guerras.add(clave); evento('guerra_declarada', { faccion_a: x.id, faccion_b: o.id, guerra_civil: false });
        return { resultado: 'ejecutada', codigo: 'ok', efecto: { objetivo: o.id, en_guerra_despues: true } };
      }
      return { resultado: 'rechazada', codigo: 'accion_desconocida' };
    },
    async avanzar({ segundos_juego = 60 } = {}) {
      listo(); exigir(Number.isFinite(segundos_juego) && segundos_juego > 0 && segundos_juego <= 120);
      const factor = Number(/^x(\d+)$/.exec(mundo.vel)[1]);
      mundo.tReal += segundos_juego / (1.2 * factor);
      const fin = mundo.t + segundos_juego;
      while (Math.floor(fin / 60) > Math.floor(mundo.t / 60) && vivas().length > 1) pasoAnio();
      if (vivas().length > 1) mundo.t = Math.max(mundo.t, fin);
      return { tiempo_juego_s: mundo.t, terminal: vivas().length <= 1 };
    },
    async estadoTerminal() { listo(); const terminal = vivas().length <= 1; return { terminal, razon: terminal ? 'supervivencia' : 'ninguna', resumen_por_faccion: mundo.facs.map(resumen) }; },
    async cerrar() { mundo = null; return { cerrado: true }; },
    async camara(datos) { sim.presentacion?.push(['camara', datos]); return { hecho: true }; },
    async interfaz(datos) { sim.presentacion?.push(['interfaz', datos]); return { hecho: true }; },
    era: {
      async estado(desde = 0) { return normalizarEstadoEra(this._crudo.estado(desde)); },
      // Respuesta CRUDA con la forma del puente (la usan los servidores falsos de las pruebas HTTP).
      _crudo: {
        estado(desde = 0) {
          listo();
          const civs = mundo.facs.map(x => ({ faccion: x.id, region: x.region, especie: x.especie, vivo: x.vivo, eliminada_en_anio: x.eliminadaEn, poblacion: x.pob, ciudades: x.ciudades, territorio: x.territorio, ejercito: x.ejercito, edificios: x.edificios, almacen: copiar(x.almacen),
            rey: {}, reinos: [{ nombre: `Reino ${x.id}`, id: 0, vivo: x.vivo, original: true, poblacion: x.pob }], rasgos_era: {}, rasgos_mantenidos: {} }));
          return { hay_era: true, version: 1, formato: 'llanura', regiones: mundo.regiones, anio: anio(), tiempo_juego_s: mundo.t, tiempo_real_s: mundo.tReal, edad: { id: mundo.edad, pausada: true }, muro: { puesto: mundo.muro }, civilizaciones: civs, reinos_sin_origen: [],
            leyes: mundo.leyes, eventos: mundo.eventos.filter(e => e.i >= desde), siguiente_evento: mundo.eventos.length, depositos: mundo.facs.map(x => ({ faccion: x.id, mineral: x.mineral, colocado: true, presente: x.depositos > 0 })) };
        },
      },
      async muro({ operacion }) { listo(); exigir(['quitar', 'poner'].includes(operacion)); mundo.muro = operacion === 'poner'; evento(mundo.muro ? 'muro_puesto' : 'muro_quitado'); return { muro_puesto: mundo.muro }; },
      async velocidad({ velocidad }) { listo(); exigir(VELOCIDADES.includes(velocidad)); const anterior = mundo.vel; mundo.vel = velocidad; evento('velocidad_cambiada', { de: anterior, a: velocidad }); return { velocidad }; },
    },
    // Solo pruebas: inspeccion del mundo simulado.
    _mundo: () => mundo,
  };
}
