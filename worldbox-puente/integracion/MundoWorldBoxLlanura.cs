// Formato «llanura» (etapa 1) sobre el mundo real: preparacion del terreno, reparto de lados del vigilante y campos propios del estado.
// Reutiliza el flujo de la era (sitios espejo, minerales, vigilante, unico reino, leyes, edad y estado); solo cambia el terreno (llano, un tipo por region)
// y la decision de que lado es de quien (RegionesLlanura / VigilanteLlanura en vez de «izquierda / derecha»).
using System;
using System.Collections.Generic;

namespace PuenteWorldBox
{
    public sealed partial class MundoWorldBox
    {
        private readonly Dictionary<string, int> llanuraEliminadas = new Dictionary<string, int>();   // faccion -> anio en que quedo eliminada

        /// <summary>Mundo llano: aplana, pinta cada region con su bioma (pasto si no pidio ninguno), rehace la flora de forma simetrica, pone el muro delgado y mide el resultado.</summary>
        private Dictionary<string, object> LlanuraPreparar(EraConfig cfg, IList<string> ids)
        {
            Dictionary<string, object> r = new Dictionary<string, object>();
            List<ItemFlora> flora = EraJuego.InstantaneaFlora();
            r["fauna_eliminada"] = cfg.LimpiarFauna ? EraJuego.LimpiarFauna() : 0;
            string b0, b1;
            cfg.Biomas.TryGetValue(ids[0], out b0); cfg.Biomas.TryGetValue(ids[1], out b1);
            b0 = b0 ?? LlanuraJuego.BiomaPorOmision; b1 = b1 ?? LlanuraJuego.BiomaPorOmision;
            int grosor = cfg.MuroAncho, w = MapBox.width, h = MapBox.height;
            int aplanadas = LlanuraJuego.Aplanar(LlanuraJuego.TipoPrincipal);
            int p0 = LlanuraJuego.PintarRegion(0, 2, b0, grosor), p1 = LlanuraJuego.PintarRegion(1, 2, b1, grosor);
            // La flora de la plantilla se rehace en las mismas posiciones espejadas, con las especies de cada bioma: salida igual para las dos regiones.
            EraJuego.QuitarFlora();
            int[] f = EraJuego.RehacerFloraSimetrica(flora, b0, b1);
            Juego.Estabilizar();
            int n = LlanuraJuego.PonerMuros(2, grosor);
            r["formato"] = "llanura";
            r["orientacion"] = cfg.Horizontal ? OrientacionLlanura.HorizontalId : OrientacionLlanura.Vertical;   // horizontal: «izquierda» = arriba (menor y), «derecha» = abajo; x0/x1 del muro son filas
            r["regiones"] = Json.Objeto("n", 2, "izquierda", b0, "derecha", b1, "casillas_izquierda", p0, "casillas_derecha", p1, "aplanadas", aplanadas);
            r["biomas"] = Json.Objeto("izquierda", b0, "derecha", b1, "casillas_izquierda", p0, "casillas_derecha", p1);
            r["flora"] = Json.Objeto("colocados", f[0], "descartados", f[1], "origen_izquierda", flora.Count);
            r["muro"] = Json.Objeto("x0", EraJuego.MuroX0, "x1", EraJuego.MuroX1, "ancho", grosor, "tipo", cfg.MuroTipo, "experimental", false, "casillas", n);
            r["censo"] = Json.Objeto("izquierda", ComoObjeto(LlanuraJuego.CensoRegion(0, 2, grosor)), "derecha", ComoObjeto(LlanuraJuego.CensoRegion(1, 2, grosor)), "mapa", ComoObjeto(LlanuraJuego.Censo()), "ancho", w, "alto", h);
            return r;
        }

        private static Dictionary<string, object> ComoObjeto(Dictionary<string, int> censo)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            foreach (KeyValuePair<string, int> kv in censo) d[kv.Key] = kv.Value;
            return d;
        }

        /// <summary>Que lado es una casilla para la civilizacion `civ` (= su region). Llanura: por regiones; era: por columnas del muro (x0..x1).</summary>
        private LadoMuro LadoDe(int civ, WorldTile t, int x0, int x1)
        {
            if (eraCfg != null && eraCfg.Llanura) return VigilanteLlanura.Evaluar(civ, 2, MapBox.width, MapBox.height, EraJuego.U(t), EraJuego.V(t), x1 - x0 + 1);
            return VigilanteMuro.Evaluar(civ, t.x, x0, x1);
        }

        /// <summary>Anota que una civilizacion quedo eliminada (anio de la era) para el estado de llanura.</summary>
        private void LlanuraAnotarEliminada(string faccion)
        {
            if (eraCfg == null || !eraCfg.Llanura || llanuraEliminadas.ContainsKey(faccion)) return;
            llanuraEliminadas[faccion] = AnioDe(Math.Max(0.0, Juego.TiempoMundo() - t0Escenario));
        }
    }
}
