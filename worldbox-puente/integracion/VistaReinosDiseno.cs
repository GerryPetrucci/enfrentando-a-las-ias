// Presentacion del espectador: paleta de web/sitio.css, Barlow Condensed e Inter locales.
// Rectangulos redondeados generados en codigo; sin servicios, imagenes remotas ni cambios de simulacion.
using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.TextCore.Text;
using UnityEngine.TextCore.LowLevel;

namespace PuenteWorldBox
{
    public sealed partial class VistaReinos
    {
        private Sprite redondeado, pastilla, bordeRedondeado, esquinaVentana;
        private ArrastrarVistaReinos arrastre;
        private FontAsset interMarca, barlowMarca;
        private RectTransform cuerpo, panelTarjetas;
        private Text cantidadReinos, anioTexto;
        private GameObject iconoMinimizar, iconoDesplegar;
        private readonly List<UnityEngine.Object> recursosDiseno = new List<UnityEngine.Object>();
        private readonly List<TarjetaReino> tarjetasDiseno = new List<TarjetaReino>();
        private static readonly Color Borde = new Color32(42, 42, 51, 255), Suave = new Color32(154, 154, 166, 255), Verde = new Color32(95, 168, 119, 255);
        private sealed class TarjetaReino
        {
            public GameObject Raiz;
            public Text Nombre, Estado, Poblacion, Ejercito, Ciudades, Edificios, Territorio;
            public Image Color, Insignia;
        }
        private Sprite CrearRedondeado(int radio, bool soloBorde = false)
        {
            const int lado = 80;
            Texture2D textura = new Texture2D(lado, lado, TextureFormat.RGBA32, false);
            textura.name = "VistaReinos_rounded_" + radio; textura.filterMode = FilterMode.Bilinear; textura.wrapMode = TextureWrapMode.Clamp;
            Color[] pixeles = new Color[lado * lado];
            for (int y = 0; y < lado; y++) for (int x = 0; x < lado; x++)
            {
                float qx = Mathf.Abs(x + 0.5f - lado / 2f) - (lado / 2f - radio);
                float qy = Mathf.Abs(y + 0.5f - lado / 2f) - (lado / 2f - radio);
                float distancia = Mathf.Sqrt(Mathf.Pow(Mathf.Max(qx, 0), 2) + Mathf.Pow(Mathf.Max(qy, 0), 2)) + Mathf.Min(Mathf.Max(qx, qy), 0) - radio;
                float alpha = Mathf.Clamp01(0.5f - distancia);
                if (soloBorde) alpha -= Mathf.Clamp01(0.5f - distancia - 1.25f);
                pixeles[y * lado + x] = new Color(1, 1, 1, alpha);
            }
            textura.SetPixels(pixeles); textura.Apply(false, true);
            Sprite sprite = Sprite.Create(textura, new Rect(0, 0, lado, lado), new Vector2(0.5f, 0.5f), 100, 0, SpriteMeshType.FullRect, new Vector4(radio, radio, radio, radio));
            recursosDiseno.Add(sprite); recursosDiseno.Add(textura); return sprite;
        }
        private Sprite CargarIcono(string archivo)
        {
            string ruta = Path.Combine(Application.streamingAssetsPath, "mods/PuenteWorldBox-recursos/" + archivo);
            if (!File.Exists(ruta)) return null;
            Texture2D textura = new Texture2D(2, 2, TextureFormat.RGBA32, false);
            textura.name = "VistaReinos_" + archivo; textura.filterMode = FilterMode.Bilinear; textura.wrapMode = TextureWrapMode.Clamp;
            if (!textura.LoadImage(File.ReadAllBytes(ruta))) { Destroy(textura); return null; }
            Sprite sprite = Sprite.Create(textura, new Rect(0, 0, textura.width, textura.height), new Vector2(0.5f, 0.5f), 100);
            recursosDiseno.Add(sprite); recursosDiseno.Add(textura); return sprite;
        }
        private FontAsset FuenteLocal(string archivo)
        {
            string ruta = Path.Combine(Application.streamingAssetsPath, "mods/PuenteWorldBox-recursos/" + archivo);
            if (!File.Exists(ruta)) return null;
            // TextCore carga TTF directamente en el reproductor. Font(string ruta)
            // no produce glifos utilizables en este build; no depende de fuentes del SO.
            FontAsset f = FontAsset.CreateFontAsset(ruta, 0, 96, 2, GlyphRenderMode.SMOOTH_HINTED, 2048, 2048);
            string caracteres = ""; for (int c = 32; c < 256; c++) caracteres += (char)c;
            f.TryAddCharacters(caracteres + "−↓↑…");
            recursosDiseno.Add(f.atlasTexture); recursosDiseno.Add(f.material); recursosDiseno.Add(f);
            UnityEngine.Debug.Log("[PuenteWorldBox] Tipografía local: " + f.faceInfo.familyName + " " + f.faceInfo.styleName);
            return f;
        }
        private RectTransform Caja(string nombre, Transform padre, float x, float y, float ancho, float alto, Color? fondo)
        {
            GameObject g = new GameObject(nombre, typeof(RectTransform)); g.transform.SetParent(padre, false);
            RectTransform r = (RectTransform)g.transform; r.anchorMin = r.anchorMax = new Vector2(0, 1); r.pivot = new Vector2(0, 1);
            r.anchoredPosition = new Vector2(x, -y); r.sizeDelta = new Vector2(ancho, alto);
            if (fondo.HasValue) { Image i = g.AddComponent<Image>(); i.color = fondo.Value; }
            return r;
        }
        private RectTransform Redonda(string nombre, Transform padre, float x, float y, float ancho, float alto, Color color, bool capsula = false)
        {
            RectTransform r = Caja(nombre, padre, x, y, ancho, alto, color);
            Image i = r.GetComponent<Image>(); i.sprite = capsula && ancho == alto ? pastilla : redondeado; i.type = Image.Type.Sliced;
            if (capsula && ancho != alto) i.pixelsPerUnitMultiplier = 36f / alto;
            return r;
        }
        private void Marco(RectTransform padre)
        {
            RectTransform r = Caja("Marco", padre, 0, 0, 0, 0, new Color32(65, 65, 77, 180));
            r.anchorMin = Vector2.zero; r.anchorMax = Vector2.one; r.offsetMin = r.offsetMax = Vector2.zero;
            Image imagen = r.GetComponent<Image>(); imagen.sprite = bordeRedondeado; imagen.type = Image.Type.Sliced; imagen.raycastTarget = false;
        }
        private Text Texto(Transform padre, string texto, float x, float y, float ancho, float alto, int tamano, Color color, bool condensada = false)
        {
            RectTransform r = Caja("Texto", padre, x, y, ancho, alto, null);
            TextoMarca t = r.gameObject.AddComponent<TextoMarca>(); t.font = fuente;
            t.FuenteMarca = condensada ? barlowMarca : interMarca;
            t.fontSize = tamano; t.color = color; t.text = texto; t.raycastTarget = false; t.supportRichText = false;
            t.horizontalOverflow = HorizontalWrapMode.Wrap; t.verticalOverflow = VerticalWrapMode.Truncate;
            return t;
        }
        private void Interruptor(string nombre, float y, Action<bool> cambiar)
        {
            RectTransform fila = Caja(nombre, cuerpo, 30, y, 344, 40, new Color(0, 0, 0, 0));
            Text etiqueta = Texto(fila, nombre, 0, 0, 270, 40, 15, Hueso); etiqueta.alignment = TextAnchor.MiddleLeft;
            RectTransform carril = Redonda("Carril", fila, 294, 7, 46, 26, Oro, true);
            RectTransform bola = Redonda("Deslizador", carril, 23, 3, 20, 20, Noche, true);
            bola.GetComponent<Image>().raycastTarget = false;
            Toggle toggle = fila.gameObject.AddComponent<Toggle>(); toggle.targetGraphic = fila.GetComponent<Image>();
            toggle.transition = Selectable.Transition.None; toggle.isOn = true;
            AnimarInterruptor animar = carril.gameObject.AddComponent<AnimarInterruptor>(); animar.Bola = bola;
            animar.Carril = carril.GetComponent<Image>(); animar.ImagenBola = bola.GetComponent<Image>();
            animar.Encendido = Oro; animar.Apagado = new Color32(57, 57, 69, 255); animar.Objetivo = true;
            toggle.onValueChanged.AddListener(delegate(bool valor) { animar.Objetivo = valor; cambiar(valor); });
        }
        private void CrearPanel()
        {
            redondeado = CrearRedondeado(18); pastilla = CrearRedondeado(40); bordeRedondeado = CrearRedondeado(18, true); esquinaVentana = CrearRedondeado(5);
            fuente = Resources.GetBuiltinResource<Font>("Arial.ttf");
            interMarca = FuenteLocal("Inter.ttf"); barlowMarca = FuenteLocal("BarlowCondensed-Bold.ttf");
            raiz = new GameObject("EnfrentandoALasIAs_Vista", typeof(RectTransform), typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            raiz.transform.SetParent(transform, false);
            Canvas canvas = raiz.GetComponent<Canvas>(); canvas.renderMode = RenderMode.ScreenSpaceOverlay; canvas.sortingOrder = 30000;
            CanvasScaler scaler = raiz.GetComponent<CanvasScaler>(); scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1920, 1080); scaler.matchWidthOrHeight = 1;
            // Igual que .caja del navegador: rgba(16,16,20,.84), sin capas opacas debajo.
            panel = Redonda("Visibilidad", raiz.transform, 0, 0, 404, 226, new Color32(16, 16, 20, 214));
            panel.anchorMin = panel.anchorMax = Vector2.one;
            panel.anchoredPosition = new Vector2(-424, -24);
            Marco(panel);
            RectTransform ojo = Caja("Ojo", panel, 20, 12, 42, 26, Color.white);
            Image imagenOjo = ojo.GetComponent<Image>(); imagenOjo.sprite = CargarIcono("ojo-visibilidad.png"); imagenOjo.raycastTarget = false;
            titulo = Texto(panel, "VISIBILIDAD", 74, 12, 206, 28, 18, Hueso, true);
            RectTransform contador = Redonda("Cantidad", panel, 270, 47, 42, 28, new Color32(51, 43, 30, 255), true);
            cantidadReinos = Texto(contador, "0", 0, 0, 42, 28, 20, Oro, true); cantidadReinos.alignment = TextAnchor.MiddleCenter;
            RectTransform plegar = Redonda("Plegar", panel, 352, 8, 44, 30, new Color32(40, 40, 50, 210));
            plegar.GetComponent<Image>().sprite = esquinaVentana;
            iconoMinimizar = Caja("Minimizar", plegar, 16, 17, 12, 2, Hueso).gameObject;
            iconoMinimizar.GetComponent<Image>().raycastTarget = false;
            RectTransform desplegar = Caja("Desplegar", plegar, 16, 10, 12, 10, null);
            foreach (RectTransform borde in new RectTransform[] {
                Caja("Superior", desplegar, 0, 0, 12, 2, Hueso), Caja("Inferior", desplegar, 0, 8, 12, 2, Hueso),
                Caja("Izquierdo", desplegar, 0, 0, 2, 10, Hueso), Caja("Derecho", desplegar, 10, 0, 2, 10, Hueso) }) borde.GetComponent<Image>().raycastTarget = false;
            iconoDesplegar = desplegar.gameObject; iconoDesplegar.SetActive(false);
            Button boton = plegar.gameObject.AddComponent<Button>(); boton.targetGraphic = plegar.GetComponent<Image>();
            boton.onClick.AddListener(delegate { expandida = !expandida; AplicarExpansion(); });
            RectTransform cabecera = Redonda("Arrastrar", panel, 304, 8, 44, 30, new Color32(40, 40, 50, 210));
            cabecera.GetComponent<Image>().sprite = esquinaVentana;
            arrastre = cabecera.gameObject.AddComponent<ArrastrarVistaReinos>(); arrastre.Panel = panel; arrastre.Canvas = canvas;
            for (int fila = 0; fila < 3; fila++) for (int columna = 0; columna < 2; columna++)
                Redonda("Agarre", cabecera, 17 + columna * 6, 7.5f + fila * 6, 3, 3, Hueso, true).GetComponent<Image>().raycastTarget = false;
            contador.gameObject.SetActive(false);
            cuerpo = Caja("Cuerpo", panel, 0, 48, 404, 178, null);
            Redonda("Controles", cuerpo, 16, 0, 372, 124, new Color32(23, 23, 28, 48));
            Interruptor("Árboles", 2, delegate(bool v) { arboles = v; });
            Interruptor("Plantas y hongos", 42, delegate(bool v) { plantas = v; });
            Interruptor("Edificios", 82, delegate(bool v) { edificios = v; });
            Texto(cuerpo, "Solo cambia lo que ves; no elimina recursos.", 23, 139, 360, 20, 11, Suave);

            // Es hija del panel móvil: los dos cuadros conservan siempre el hueco
            // entre ellos, incluso si cambia la resolución o se arrastra la vista.
            panelTarjetas = Redonda("Estadisticas", panel, 0, 246, 404, 372, new Color32(16, 16, 20, 214));
            Marco(panelTarjetas);
            Texto(panelTarjetas, "REINOS EN JUEGO", 22, 17, 170, 22, 14, Oro, true);
            // El año va a la derecha, en oro y grande (el espectador y quien edita lo leen de un vistazo); el estado queda a su izquierda.
            // Estado y velocidad («2 vivos · En marcha · x5») en una sola linea pequeña: la velocidad se lee sin quitarle protagonismo al año.
            estado = Texto(panelTarjetas, "Esperando un mundo…", 128, 17, 162, 20, 11, Suave);
            estado.alignment = TextAnchor.MiddleRight;
            anioTexto = Texto(panelTarjetas, "", 292, 13, 96, 28, 20, Oro, true);
            anioTexto.alignment = TextAnchor.MiddleRight;
            RectTransform ventana = Caja("Lista", panelTarjetas, 16, 52, 372, 304, null);
            ScrollRect scroll = ventana.gameObject.AddComponent<ScrollRect>(); scroll.horizontal = false;
            scroll.movementType = ScrollRect.MovementType.Clamped; scroll.scrollSensitivity = 40;
            RectTransform recorte = Caja("Recorte", ventana, 0, 0, 372, 304, new Color(1, 1, 1, 0));
            recorte.gameObject.AddComponent<RectMask2D>();
            contenido = Caja("Contenido", recorte, 0, 0, 372, 0, null); scroll.viewport = recorte; scroll.content = contenido;
        }
        private void AplicarExpansion()
        {
            panel.sizeDelta = new Vector2(404, expandida ? 226 : 50);
            cuerpo.gameObject.SetActive(expandida);
            panelTarjetas.anchoredPosition = new Vector2(0, expandida ? -246 : -70);
            iconoMinimizar.SetActive(expandida); iconoDesplegar.SetActive(!expandida);
            if (arrastre != null) arrastre.Ajustar();
        }
        private TarjetaReino NuevaTarjeta(int indice)
        {
            TarjetaReino t = new TarjetaReino();
            float ancho = 372, alto = 142, x = 0, y = indice * 152;
            RectTransform caja = Redonda("Reino", contenido, x, y, ancho, alto, new Color32(23, 23, 28, 48));
            Marco(caja);
            t.Raiz = caja.gameObject;
            // Marco uniforme, opaco y ajeno al color del reino: un negro puro
            // conserva la misma silueta y separacion que cualquier color claro.
            RectTransform recorte = Redonda("Recorte de identidad", caja, 0, 0, ancho, alto, Color.white);
            recorte.GetComponent<Image>().raycastTarget = false;
            recorte.gameObject.AddComponent<Mask>().showMaskGraphic = false;
            Caja("Contraste", recorte, 0, 0, 16, alto, new Color32(154, 154, 166, 255)).GetComponent<Image>().raycastTarget = false;
            t.Color = Caja("Identidad", recorte, 3, 0, 10, alto, Oro).GetComponent<Image>(); t.Color.raycastTarget = false;
            t.Nombre = Texto(caja, "", 29, 11, 240, 30, 23, Hueso, true);
            RectTransform insignia = Redonda("Estado", caja, 294, 15, 62, 23, new Color32(29, 49, 38, 255), true);
            t.Insignia = insignia.GetComponent<Image>(); t.Insignia.raycastTarget = false;
            t.Estado = Texto(insignia, "Vivo", 0, 0, 62, 23, 10, Verde); t.Estado.alignment = TextAnchor.MiddleCenter;
            t.Poblacion = Texto(caja, "0", 28, 50, 105, 30, 27, Hueso, true); t.Ejercito = Texto(caja, "0", 137, 50, 95, 30, 27, Hueso, true);
            t.Ciudades = Texto(caja, "0", 236, 50, 55, 30, 27, Hueso, true); t.Edificios = Texto(caja, "0", 296, 50, 60, 30, 27, Hueso, true);
            Texto(caja, "POBLACIÓN", 28, 80, 105, 16, 9, Suave); Texto(caja, "EJÉRCITO", 137, 80, 95, 16, 9, Suave);
            Texto(caja, "CIUD.", 236, 80, 55, 16, 9, Suave); Texto(caja, "EDIF.", 296, 80, 60, 16, 9, Suave);
            Caja("Separador", caja, 28, 108, 328, 1, Borde).GetComponent<Image>().raycastTarget = false;
            t.Territorio = Texto(caja, "", 28, 116, 328, 20, 12, Oro, true);
            return t;
        }
        private void Pintar(List<Fila> lista)
        {
            while (tarjetasDiseno.Count < lista.Count) tarjetasDiseno.Add(NuevaTarjeta(tarjetasDiseno.Count));
            contenido.sizeDelta = new Vector2(372, lista.Count * 152);
            for (int i = 0; i < tarjetasDiseno.Count; i++)
            {
                TarjetaReino t = tarjetasDiseno[i]; t.Raiz.SetActive(i < lista.Count); if (i >= lista.Count) continue;
                Fila f = lista[i]; t.Nombre.text = f.Nombre ?? "Reino";
                Color colorReino = f.Color; colorReino.a = 1; t.Color.color = colorReino;
                t.Estado.text = f.Vivo ? "Vivo" : "Eliminado"; t.Estado.color = f.Vivo ? Verde : Suave;
                t.Insignia.color = f.Vivo ? new Color32(29, 49, 38, 255) : new Color32(42, 42, 51, 255);
                t.Poblacion.text = f.Poblacion.ToString("N0"); t.Ejercito.text = f.Ejercito.ToString("N0");
                t.Ciudades.text = f.Ciudades.ToString("N0"); t.Edificios.text = f.Edificios.ToString("N0");
                t.Territorio.text = f.Territorio + (f.Territorio == 1 ? " ZONA" : " ZONAS");
            }
        }
        private void LiberarDiseno()
        {
            foreach (UnityEngine.Object r in recursosDiseno) if (r != null) Destroy(r);
            recursosDiseno.Clear();
        }
    }
    public sealed class AnimarInterruptor : MonoBehaviour
    {
        public RectTransform Bola;
        public Image Carril, ImagenBola;
        public Color Encendido, Apagado;
        public bool Objetivo = true;
        private float valor = 1;
        private void Update()
        {
            valor = Mathf.MoveTowards(valor, Objetivo ? 1 : 0, Time.unscaledDeltaTime * 8);
            float t = valor * valor * (3 - 2 * valor);
            Bola.anchoredPosition = new Vector2(Mathf.Lerp(3, 23, t), -3);
            Carril.color = Color.Lerp(Apagado, Encendido, t);
            ImagenBola.color = Color.Lerp(new Color32(192, 192, 202, 255), new Color32(16, 16, 20, 255), t);
        }
    }
}
