// Vista local del espectador. No es una accion del protocolo ni cambia reglas/estado.
// API verificada en Assembly-CSharp 0.51.2: getVisibleBuildings(), render_data.scales,
// Building.asset, BuildingAsset.flora_type/building_type, QuantumSpriteAsset.draw_call.
using System;
using System.Collections.Generic;
using System.Reflection;
using UnityEngine;
using UnityEngine.UI;

namespace PuenteWorldBox
{
    public sealed partial class VistaReinos : MonoBehaviour
    {
        public MundoWorldBox Mundo;
        private GameObject raiz;
        private RectTransform panel, contenido;
        private Text titulo, estado;
        private Font fuente;
        private bool expandida = true, arboles = true, plantas = true, edificios = true;
        private float proximaLectura;
        private int revision = -1;
        private double ultimoTiempo = -1;
        private readonly Dictionary<long, Fila> filas = new Dictionary<long, Fila>();
        private readonly Dictionary<string, QuantumSpriteUpdater> originales = new Dictionary<string, QuantumSpriteUpdater>();
        private readonly Dictionary<string, QuantumSpriteUpdater> envolturas = new Dictionary<string, QuantumSpriteUpdater>();
        private static readonly FieldInfo CampoAsset = typeof(Building).GetField("asset", BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic);
        private int[] indices = new int[0];
        private Vector3[] escalas = new Vector3[0];
        private bool errorVisual;
        private readonly NitidezEdificios nitidez = new NitidezEdificios();
        private static readonly Color Noche = new Color32(16, 16, 20, 245), Panel = new Color32(23, 23, 28, 255), Oro = new Color32(224, 178, 92, 255), Hueso = new Color32(242, 240, 237, 255);

        private sealed class Fila
        {
            public long Id;
            public string Nombre;
            public Color Color;
            public bool Vivo;
            public int Poblacion, Ejercito, Ciudades, Edificios, Territorio;
        }

        private void Start() { CrearPanel(); }

        // ---- x40 con Ctrl + rueda del raton (solo comodidad del espectador; no es una accion del protocolo ni cambia reglas) ----
        // El juego (Config.nextWorldSpeed -> WorldTimeScaleAsset.getNext, inspeccion estatica 0.51.2) deja la ULTIMA velocidad de su lista (x40) fuera de la rueda salvo con DebugConfig.debug_enabled.
        // Aqui, si con Ctrl pulsado giras la rueda y la velocidad era la anterior a x40 y NO cambio en ese cuadro (el juego no pudo subir), se pasa a x40. Bajar desde x40 lo hace el propio juego.
        // Funciona igual venga la rueda hacia arriba o hacia abajo: solo actua cuando el juego se quedo donde estaba.
        private string velocidadPrevia;
        private static string VelocidadActual() { WorldTimeScaleAsset a = Config.time_scale_asset; return a == null ? null : a.id; }
        private void LateUpdate()
        {
            try
            {
                string ahora = VelocidadActual();
                bool ctrl = UnityEngine.Input.GetKey(KeyCode.LeftControl) || UnityEngine.Input.GetKey(KeyCode.RightControl);
                if (ctrl && ahora != null && ahora == velocidadPrevia && Math.Abs(UnityEngine.Input.mouseScrollDelta.y) > 0.01f && AssetManager.time_scales != null)
                {
                    List<WorldTimeScaleAsset> lista = AssetManager.time_scales.list;
                    if (lista.Count >= 2 && lista[lista.Count - 1].id == "x40" && lista[lista.Count - 2].id == ahora) Config.setWorldSpeed("x40", false);
                }
            }
            catch (Exception e) { UnityEngine.Debug.LogWarning("[PuenteWorldBox] Rueda hasta x40 desactivada: " + e.GetType().Name); }
            velocidadPrevia = VelocidadActual();
        }
        private void Update()
        {
            if (raiz == null || Time.realtimeSinceStartup < proximaLectura) return;
            proximaLectura = Time.realtimeSinceStartup + 0.5f;
            try
            {
                if (!Juego.Cargado) { estado.text = "Esperando un mundo…"; anioTexto.text = ""; return; }
                nitidez.Actualizar();
                InstalarFiltros();
                int nuevaRevision = Mundo == null ? 0 : Mundo.RevisionVista;
                double tiempo = Juego.TiempoMundo();
                if (nuevaRevision != revision || tiempo < ultimoTiempo - 1) { filas.Clear(); revision = nuevaRevision; }
                ultimoTiempo = tiempo;
                foreach (Fila f in filas.Values) { f.Vivo = false; f.Poblacion = f.Ejercito = f.Ciudades = f.Edificios = f.Territorio = 0; }
                foreach (Kingdom k in World.world.kingdoms.list)
                {
                    if (k == null || !k.isCiv() || !Juego.Vivo(k)) continue;
                    long id = k.id;
                    Fila f; if (!filas.TryGetValue(id, out f)) { f = new Fila(); f.Id = id; filas[id] = f; }
                    f.Nombre = k.name; f.Vivo = true; f.Color = k.getColor().getColorMain32();
                    f.Poblacion = k.getPopulationPeople(); f.Ejercito = k.countTotalWarriors();
                    f.Ciudades = k.countCities(); f.Edificios = k.countBuildings(); f.Territorio = k.countZones();
                }
                // La tarjeta es una vista del estado actual, no el registro
                // historico del juego: una escision reunificada no sigue
                // apareciendo como un tercer reino eliminado.
                List<long> eliminados = new List<long>();
                foreach (KeyValuePair<long, Fila> par in filas) if (!par.Value.Vivo) eliminados.Add(par.Key);
                foreach (long id in eliminados) filas.Remove(id);
                List<Fila> ordenadas = new List<Fila>(filas.Values);
                ordenadas.Sort(delegate(Fila a, Fila b) { int c = b.Vivo.CompareTo(a.Vivo); if (c == 0) c = b.Poblacion.CompareTo(a.Poblacion); return c != 0 ? c : a.Id.CompareTo(b.Id); });
                int vivos = 0; foreach (Fila f in ordenadas) if (f.Vivo) vivos++;
                string vel = VelocidadActual();
                estado.text = vivos + (vivos == 1 ? " vivo · " : " vivos · ") + (Juego.Pausado ? "En pausa" : "En marcha") + (vel != null ? " · " + vel : "") + (errorVisual ? " · filtro no disponible" : "");
                int anio = Mundo == null ? 0 : Mundo.AnioVista;
                anioTexto.text = anio > 0 ? "AÑO " + anio : "";
                if (panelTarjetas != null) panelTarjetas.gameObject.SetActive(true);
                Pintar(ordenadas);
            }
            catch (Exception e) { estado.text = "Vista no disponible: " + e.GetType().Name; }
        }
        private void InstalarFiltros()
        {
            if (errorVisual || CampoAsset == null || AssetManager.quantum_sprites == null) return;
            foreach (string id in new string[] { "draw_buildings", "shadows_buildings", "buildings_light_windows" })
            {
                QuantumSpriteAsset asset = AssetManager.quantum_sprites.get(id);
                if (asset == null || asset.draw_call == null || envolturas.ContainsKey(id)) continue;
                QuantumSpriteUpdater original = asset.draw_call;
                QuantumSpriteUpdater envoltura = delegate(QuantumSpriteAsset p) { DibujarFiltrado(p, original); };
                originales[id] = original; envolturas[id] = envoltura; asset.draw_call = envoltura;
            }
        }
        private bool Ocultar(BuildingAsset a)
        {
            if (a == null) return false;
            if (a.flora_type == FloraType.Tree || a.building_type == BuildingType.Building_Tree) return !arboles;
            if (a.flora_type == FloraType.Plant || a.flora_type == FloraType.Fungi || a.building_type == BuildingType.Building_Plant || a.building_type == BuildingType.Building_Fruits || a.building_type == BuildingType.Building_Wheat) return !plantas;
            return a.building_type == BuildingType.Building_Civ && !edificios;
        }
        private void DibujarFiltrado(QuantumSpriteAsset p, QuantumSpriteUpdater original)
        {
            if (errorVisual || (arboles && plantas && edificios) || !Juego.Cargado) { original(p); return; }
            BuildingRenderData datos = World.world.buildings.render_data;
            Building[] visibles = World.world.buildings.getVisibleBuildings();
            int n = Math.Min(World.world.buildings.countVisibleBuildings(), Math.Min(visibles.Length, datos.scales.Length));
            if (indices.Length < n) { indices = new int[n]; escalas = new Vector3[n]; }
            int ocultas = 0;
            try
            {
                for (int i = 0; i < n; i++)
                {
                    if (visibles[i] == null || !Ocultar((BuildingAsset)CampoAsset.GetValue(visibles[i]))) continue;
                    indices[ocultas] = i; escalas[ocultas] = datos.scales[i]; ocultas++;
                    datos.scales[i] = Vector3.zero;
                }
            }
            catch (Exception e)
            {
                // Si cambia el API, vuelve a la vista original, sin inundar la consola.
                for (int i = 0; i < ocultas; i++) datos.scales[indices[i]] = escalas[i];
                ocultas = 0; errorVisual = true;
                UnityEngine.Debug.LogWarning("[PuenteWorldBox] Filtro visual desactivado: " + e.GetType().Name);
            }
            try { original(p); }
            finally { for (int i = 0; i < ocultas; i++) datos.scales[indices[i]] = escalas[i]; }
        }
        public void Restaurar()
        {
            foreach (KeyValuePair<string, QuantumSpriteUpdater> kv in originales)
            {
                QuantumSpriteAsset asset = AssetManager.quantum_sprites == null ? null : AssetManager.quantum_sprites.get(kv.Key);
                if (asset != null && asset.draw_call == envolturas[kv.Key]) asset.draw_call = kv.Value;
            }
            originales.Clear(); envolturas.Clear();
            nitidez.Restaurar();
            if (raiz != null) Destroy(raiz);
            LiberarDiseno();
        }
        private void OnDestroy() { Restaurar(); }
    }
}
