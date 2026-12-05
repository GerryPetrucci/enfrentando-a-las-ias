// Diagnostico del sesgo de asiento con fuego mutuo (20-11-2026, docs/worldbox-llanura.md §8). SOLO LECTURA: no cambia el juego ni lo que ven los modelos
// (el orquestador lo guarda en el registro, fuera de la observacion). Tres medidas:
//   - muertes por causa de cada civilizacion (KingdomData.deaths_*, suma de su reino fundador y de los derivados; un reino muerto conserva su ultimo valor leido);
//   - casillas ardiendo y quemadas en cada mitad del mapa (la mitad de la region de indice 0 es U < ancho/2) y en la franja de la frontera;
//   - en Poder(): coordenadas de las gotas y su distancia media a la frontera (MundoWorldBox.cs).
using System;
using System.Collections.Generic;
using UnityEngine;

namespace PuenteWorldBox
{
    public sealed partial class MundoWorldBox
    {
        private const int FranjaFrontera = 10;   // casillas a cada lado de la mitad del mapa
        private static readonly string[] CausasMuerte = new string[] { "fuego", "armas", "divino", "natural", "hambre", "explosion", "otras" };
        private readonly Dictionary<long, long[]> muertesVistas = new Dictionary<long, long[]>();

        private static long[] MuertesDe(Kingdom k)
        {
            KingdomData d = k.data;
            if (d == null) return null;
            return new long[] { d.deaths_fire, d.deaths_weapon, d.deaths_divine, d.deaths_natural, d.deaths_hunger, d.deaths_explosion, d.deaths_other };
        }

        private Dictionary<string, object> MuertesDeFaccion(Faccion f)
        {
            long[] suma = new long[CausasMuerte.Length];
            List<Kingdom> todos = new List<Kingdom>();
            if (f.Reino != null) todos.Add(f.Reino);
            foreach (Kingdom k in f.Reinos) { if (k != null && !todos.Contains(k)) todos.Add(k); }
            foreach (Kingdom k in todos)
            {
                long id = IdDe(k);
                long[] m = null;
                try { m = MuertesDe(k); } catch (Exception) { m = null; }
                if (m != null && id >= 0) muertesVistas[id] = m;
                else if (m == null && id >= 0) muertesVistas.TryGetValue(id, out m);
                if (m == null) continue;
                for (int i = 0; i < suma.Length; i++) suma[i] += m[i];
            }
            Dictionary<string, object> r = new Dictionary<string, object>();
            for (int i = 0; i < CausasMuerte.Length; i++) r[CausasMuerte[i]] = suma[i];
            return r;
        }

        /// <summary>Distancia (en casillas, por el eje que cruza el muro) de una casilla a la mitad del mapa.</summary>
        private static int DistanciaFrontera(WorldTile t) { return Math.Abs(EraJuego.U(t) - MapBox.width / 2); }

        /// <summary>Faccion cuya region contiene la casilla (indice 0 = U menor que la mitad), o null.</summary>
        private string FaccionDeMitad(WorldTile t)
        {
            int indice = EraJuego.U(t) < MapBox.width / 2 ? 0 : 1;
            foreach (Faccion f in facciones) { if (f.Indice == indice) return f.Id; }
            return null;
        }

        private Dictionary<string, object> FuegoPorRegion()
        {
            Dictionary<string, int> ardiendo = new Dictionary<string, int>(), quemadas = new Dictionary<string, int>();
            int frontera = 0, fronteraQuemadas = 0;
            foreach (Faccion f in facciones) { ardiendo[f.Id] = 0; quemadas[f.Id] = 0; }
            for (int x = 0; x < MapBox.width; x++)
            {
                for (int y = 0; y < MapBox.height; y++)
                {
                    WorldTile t = World.world.GetTile(x, y);
                    if (t == null) continue;
                    bool fuego = t.isOnFire(), quemada = t.burned_stages > 0;
                    if (!fuego && !quemada) continue;
                    string id = FaccionDeMitad(t);
                    bool enFrontera = DistanciaFrontera(t) < FranjaFrontera;
                    if (fuego) { if (id != null) ardiendo[id]++; if (enFrontera) frontera++; }
                    if (quemada) { if (id != null) quemadas[id]++; if (enFrontera) fronteraQuemadas++; }
                }
            }
            Dictionary<string, object> r = new Dictionary<string, object>();
            foreach (Faccion f in facciones) { r["ardiendo_" + f.Id] = ardiendo[f.Id]; r["quemadas_" + f.Id] = quemadas[f.Id]; }
            r["ardiendo_frontera"] = frontera; r["quemadas_frontera"] = fronteraQuemadas;
            return r;
        }

        // Un fuego dura segundos y el orquestador solo consulta cada ~20 s de mundo: el puente cuenta el fuego cada 0,5 s reales (solo en llanura) y guarda,
        // por escenario, el pico y el acumulado (suma de muestras) de casillas ardiendo de cada lado y de la franja de la frontera.
        private float fuegoProximo;
        private int fuegoEscenario = -1;   // contadorEscenarios del escenario medido (el reloj del mundo vuelve a 0 en cada escenario: no sirve para detectar uno nuevo)
        private readonly Dictionary<string, long> fuegoPico = new Dictionary<string, long>(), fuegoAcum = new Dictionary<string, long>();
        private void EraVigilarFuego()
        {
            if (eraCfg == null || !eraCfg.Llanura) return;
            float ahora = Time.unscaledTime;
            if (ahora < fuegoProximo) return;
            fuegoProximo = ahora + 0.5f;
            if (fuegoEscenario != contadorEscenarios) { fuegoEscenario = contadorEscenarios; fuegoPico.Clear(); fuegoAcum.Clear(); }
            Dictionary<string, object> c = FuegoPorRegion();
            List<string> claves = new List<string>();
            foreach (Faccion f in facciones) claves.Add("ardiendo_" + f.Id);
            claves.Add("ardiendo_frontera");
            foreach (string k in claves)
            {
                long v = Convert.ToInt64(c[k]), p, a;
                fuegoPico.TryGetValue(k, out p); fuegoAcum.TryGetValue(k, out a);
                fuegoPico[k] = Math.Max(p, v); fuegoAcum[k] = a + v;
            }
        }

        /// <summary>Bloque «diagnostico» de GET /v1/era/estado: {muertes: {faccion: {causa: n}}, fuego: {ardiendo_f1, quemadas_f1, ..., pico_ardiendo_f1, acum_ardiendo_f1, ...}}.</summary>
        private Dictionary<string, object> DiagnosticoEra()
        {
            Dictionary<string, object> muertes = new Dictionary<string, object>();
            foreach (Faccion f in facciones) { try { muertes[f.Id] = MuertesDeFaccion(f); } catch (Exception) { } }
            Dictionary<string, object> r = new Dictionary<string, object>();
            r["muertes"] = muertes;
            try
            {
                Dictionary<string, object> fuego = FuegoPorRegion();
                if (fuegoEscenario == contadorEscenarios)
                {
                    foreach (KeyValuePair<string, long> kv in fuegoPico) fuego["pico_" + kv.Key] = kv.Value;
                    foreach (KeyValuePair<string, long> kv in fuegoAcum) fuego["acum_" + kv.Key] = kv.Value;
                }
                r["fuego"] = fuego;
            }
            catch (Exception) { }
            return r;
        }

        /// <summary>Texto «x,y;x,y» con las casillas de las gotas y su distancia media a la frontera (para el efecto de Poder).</summary>
        private static void DescribirBlancos(List<Actor> objetivos, Dictionary<string, object> efecto)
        {
            List<string> partes = new List<string>();
            double suma = 0; int n = 0;
            foreach (Actor a in objetivos)
            {
                WorldTile t = a.current_tile;
                if (t == null) continue;
                partes.Add(t.x + "," + t.y);
                suma += DistanciaFrontera(t); n++;
            }
            efecto["blancos"] = string.Join(";", partes.ToArray());
            if (n > 0) efecto["blancos_dist_frontera"] = Math.Round(suma / n, 1);
        }
    }
}
