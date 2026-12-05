// Formato «llanura» (etapa 1) sobre WorldBox 0.51.2: terreno llano de un solo tipo por region. Todo el mundo se pone en UN tipo principal de suelo (incluso donde habia agua o
// montana), se pinta cada region SOLO con la superficie baja (tile_low) del bioma elegido y despues se levanta el muro delgado. Solo se usan APIs que ya usa EraJuego
// (MapAction.terraformMain / terraformTop, AssetManager.tiles / top_tiles / biome_library), verificadas en el binario y en vivo. La logica de regiones es pura (src/ControlLlanura.cs).
using System;
using System.Collections.Generic;

namespace PuenteWorldBox
{
    internal static class LlanuraJuego
    {
        public const string TipoPrincipal = "soil_low";
        public const string BiomaPorOmision = "biome_grass";   // «ninguno» en la eleccion inicial se pinta de pasto

        /// <summary>Pone el mismo tipo principal en TODAS las casillas (agua y montana incluidas) y les quita la superficie. Devuelve cuantas casillas cambiaron de tipo.</summary>
        public static int Aplanar(string tipoPrincipal)
        {
            TileType tt = AssetManager.tiles.get(tipoPrincipal);
            if (tt == null) throw new ErrorPuente(Codigos.SolicitudInvalida, "Tipo de suelo desconocido: " + tipoPrincipal + ".");
            int w = MapBox.width, h = MapBox.height, n = 0;
            for (int y = 0; y < h; y++)
                for (int x = 0; x < w; x++)
                {
                    WorldTile t = World.world.GetTile(x, y);
                    if (t == null) continue;
                    if (t.main_type != tt) { MapAction.terraformMain(t, tt, false); n++; }
                    if (t.top_type != null) { try { t.setTopTileType(null, true); } catch (Exception) { } }
                }
            return n;
        }

        public static int PintarRegion(int region, int n, string biomaId)
        {
            return PintarRegion(region, n, biomaId, RegionesLlanura.GrosorPorOmision);
        }

        /// <summary>Pinta con la superficie baja (tile_low) del bioma todas las casillas de la region (nunca tile_high, nunca el muro). Devuelve cuantas pinto.</summary>
        public static int PintarRegion(int region, int n, string biomaId, int grosor)
        {
            BiomeAsset b = AssetManager.biome_library.get(biomaId);
            if (b == null) throw new ErrorPuente(Codigos.SolicitudInvalida, "Bioma desconocido: " + biomaId + ".");
            TopTileType bajo = AssetManager.top_tiles.get(b.tile_low);
            if (bajo == null) throw new ErrorPuente(Codigos.NoSoportado, "El bioma " + biomaId + " no tiene superficie baja propia.");
            int w = MapBox.width, h = MapBox.height, pintadas = 0;
            for (int y = 0; y < h; y++)
                for (int x = 0; x < w; x++)
                {
                    if (RegionesLlanura.Region(n, w, h, OrientacionLlanura.Eje(EraJuego.Horizontal, x, y), OrientacionLlanura.Cruce(EraJuego.Horizontal, x, y), grosor) != region) continue;
                    WorldTile t = World.world.GetTile(x, y);
                    if (t == null) continue;
                    if (t.top_type != bajo) MapAction.terraformTop(t, bajo, false);
                    pintadas++;
                }
            return pintadas;
        }

        /// <summary>Levanta el muro delgado de montana en el centro (las casillas que RegionesLlanura da por muro). Devuelve cuantas casillas del muro hay.</summary>
        public static int PonerMuros(int n, int grosor)
        {
            if (n != 2) throw new ArgumentException("En la etapa 1 del formato llanura solo hay 2 regiones.");
            return EraJuego.PonerMuro(grosor, "mountains");
        }

        /// <summary>Casillas por tipo principal y superficie («soil_low|grass_low» -> n), para comprobar que el mundo es llano y de un solo tipo por region.</summary>
        public static Dictionary<string, int> Censo()
        {
            Dictionary<string, int> r = new Dictionary<string, int>();
            int w = MapBox.width, h = MapBox.height;
            for (int y = 0; y < h; y++)
                for (int x = 0; x < w; x++)
                {
                    WorldTile t = World.world.GetTile(x, y);
                    if (t == null) continue;
                    string clave = (t.main_type == null ? "-" : t.main_type.id) + "|" + (t.top_type == null ? "-" : t.top_type.id);
                    int v; r.TryGetValue(clave, out v); r[clave] = v + 1;
                }
            return r;
        }

        /// <summary>Censo de las casillas de UNA region (para comprobar un solo tipo de superficie por region).</summary>
        public static Dictionary<string, int> CensoRegion(int region, int n, int grosor)
        {
            Dictionary<string, int> r = new Dictionary<string, int>();
            int w = MapBox.width, h = MapBox.height;
            for (int y = 0; y < h; y++)
                for (int x = 0; x < w; x++)
                {
                    if (RegionesLlanura.Region(n, w, h, OrientacionLlanura.Eje(EraJuego.Horizontal, x, y), OrientacionLlanura.Cruce(EraJuego.Horizontal, x, y), grosor) != region) continue;
                    WorldTile t = World.world.GetTile(x, y);
                    if (t == null) continue;
                    string clave = (t.main_type == null ? "-" : t.main_type.id) + "|" + (t.top_type == null ? "-" : t.top_type.id);
                    int v; r.TryGetValue(clave, out v); r[clave] = v + 1;
                }
            return r;
        }
    }
}
