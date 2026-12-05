// Texto UI con las fuentes locales de la marca. TextCore y uGUI son modulos del juego.
// Solo las etiquetas de esta tarjeta usan este renderizador, sin sustituir fuentes del juego.
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.TextCore;
using UnityEngine.TextCore.Text;
using CaracterMarca = UnityEngine.TextCore.Text.Character;

namespace PuenteWorldBox
{
    public sealed class TextoMarca : Text
    {
        public FontAsset FuenteMarca;
        public override Texture mainTexture { get { return FuenteMarca == null ? base.mainTexture : FuenteMarca.atlasTexture; } }
        protected override void OnPopulateMesh(VertexHelper malla)
        {
            if (FuenteMarca == null) { base.OnPopulateMesh(malla); return; }
            malla.Clear();
            if (string.IsNullOrEmpty(text)) return;
            FuenteMarca.TryAddCharacters(text);
            float escala = fontSize / (float)FuenteMarca.faceInfo.pointSize;
            float ancho = 0;
            foreach (char c in text)
            {
                CaracterMarca caracter;
                if (FuenteMarca.characterLookupTable.TryGetValue(c, out caracter)) ancho += caracter.glyph.metrics.horizontalAdvance * escala;
            }
            Rect rect = rectTransform.rect;
            int horizontal = (int)alignment % 3, vertical = (int)alignment / 3;
            float x = rect.xMin + (horizontal == 1 ? Mathf.Max(0, (rect.width - ancho) / 2) : horizontal == 2 ? Mathf.Max(0, rect.width - ancho) : 0);
            float alto = (FuenteMarca.faceInfo.ascentLine - FuenteMarca.faceInfo.descentLine) * escala;
            float y = rect.yMax - (vertical == 1 ? (rect.height - alto) / 2 : vertical == 2 ? rect.height - alto : 0) - FuenteMarca.faceInfo.ascentLine * escala;
            float texAncho = FuenteMarca.atlasTexture.width, texAlto = FuenteMarca.atlasTexture.height;
            foreach (char c in text)
            {
                CaracterMarca caracter; if (!FuenteMarca.characterLookupTable.TryGetValue(c, out caracter)) continue;
                Glyph g = caracter.glyph;
                float x0 = x + g.metrics.horizontalBearingX * escala, x1 = x0 + g.metrics.width * escala;
                if (x1 > rect.xMax + 0.5f) break;
                float y1 = y + g.metrics.horizontalBearingY * escala, y0 = y1 - g.metrics.height * escala;
                float u0 = g.glyphRect.x / texAncho, u1 = (g.glyphRect.x + g.glyphRect.width) / texAncho;
                float v0 = g.glyphRect.y / texAlto, v1 = (g.glyphRect.y + g.glyphRect.height) / texAlto;
                int inicio = malla.currentVertCount;
                UIVertex v = UIVertex.simpleVert; v.color = color;
                v.position = new Vector3(x0, y0); v.uv0 = new Vector2(u0, v0); malla.AddVert(v);
                v.position = new Vector3(x0, y1); v.uv0 = new Vector2(u0, v1); malla.AddVert(v);
                v.position = new Vector3(x1, y1); v.uv0 = new Vector2(u1, v1); malla.AddVert(v);
                v.position = new Vector3(x1, y0); v.uv0 = new Vector2(u1, v0); malla.AddVert(v);
                malla.AddTriangle(inicio, inicio + 1, inicio + 2); malla.AddTriangle(inicio, inicio + 2, inicio + 3);
                x += g.metrics.horizontalAdvance * escala;
            }
        }
    }
}
