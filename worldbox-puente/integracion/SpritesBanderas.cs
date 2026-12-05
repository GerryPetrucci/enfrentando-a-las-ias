// WorldBox 0.51.2 puede pedir las variantes coloreadas de tool_flag_* antes de
// que existan en el atlas dinamico de items. El fallo se repite en cada dibujo.
// Precargamos solo esos sprites, con los colores de reino que el propio juego
// registra; no sustituimos arte ni alteramos objetos del mundo.
// 19-11-2026: la primera version solo precargaba tool_flag_0/2/4 y al acercar el
// zoom el juego pedia tool_flag_1/3/5 (error_2026_11_19_16_45_11.log, miles de
// «Dynamic sprite not found»). Ahora se precargan todas las banderas por prefijo,
// sean las que sean las que pida el juego (cuadros de la animacion de la bandera).
using System;
using System.Collections.Generic;
using UnityEngine;

namespace PuenteWorldBox
{
    internal static class SpritesBanderas
    {
        private const string PrefijoBandera = "tool_flag_";

        /// <summary>true si el sprite es una bandera de reino (tool_flag_0, tool_flag_1, ...).</summary>
        internal static bool EsBandera(string nombre)
        {
            return nombre != null && nombre.StartsWith(PrefijoBandera, StringComparison.Ordinal);
        }

        public static void Precargar()
        {
            if (DynamicSpritesLibrary.items == null || AssetManager.kingdom_colors_library == null) return;
            Sprite[] todos = Resources.FindObjectsOfTypeAll<Sprite>();
            int sprites = 0, variantes = 0;
            foreach (Sprite sprite in todos)
            {
                if (sprite == null || !EsBandera(sprite.name)) continue;
                DynamicSprites.preloadItemSprite(sprite, null);
                sprites++;
                foreach (ColorAsset color in AssetManager.kingdom_colors_library.list)
                {
                    if (color == null) continue;
                    DynamicSprites.preloadItemSprite(sprite, color);
                    variantes++;
                }
            }
            Debug.Log("[PuenteWorldBox] Banderas dinámicas precargadas: sprites=" + sprites + ", variantes=" + variantes + ".");
        }
    }
}
