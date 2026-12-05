// Mejora visual local y reversible: muestreo puntual solo para texturas usadas
// por edificios. No cambia sprites, simulacion, partidas ni recursos del mundo.
using System;
using System.Collections.Generic;
using UnityEngine;

namespace PuenteWorldBox
{
    public sealed class NitidezEdificios
    {
        private readonly Dictionary<Texture2D, FilterMode> originales = new Dictionary<Texture2D, FilterMode>();
        private float proximaRevision;
        private bool aviso;
        private bool activa = true;

        public void Actualizar()
        {
            if (Input.GetKeyDown(KeyCode.F8))
            {
                activa = !activa;
                if (!activa) RestaurarTexturas();
                else proximaRevision = 0f;
                Debug.Log("[PuenteWorldBox] Nitidez de edificios " + (activa ? "activa" : "desactivada") + " (F8).");
            }
            if (!activa) return;
            if (Time.realtimeSinceStartup < proximaRevision) return;
            proximaRevision = Time.realtimeSinceStartup + 1f;
            try
            {
                if (!Juego.Cargado || AssetManager.buildings == null) return;
                foreach (BuildingAsset asset in AssetManager.buildings.list)
                {
                    if (asset == null) continue;
                    BuildingSprites sprites = asset.building_sprites;
                    if (sprites != null)
                    {
                        Aplicar(sprites.construction);
                        if (sprites.animation_data != null) foreach (BuildingAnimationData datos in sprites.animation_data) Aplicar(datos);
                    }
                    Aplicar(asset.atlas_asset);
                }
                if (!aviso)
                {
                    aviso = true;
                    Debug.Log("[PuenteWorldBox] Nitidez de edificios activa: " + originales.Count + " texturas con filtro Point.");
                }
            }
            catch (Exception e)
            {
                Debug.LogWarning("[PuenteWorldBox] Nitidez de edificios no disponible: " + e.GetType().Name);
                Restaurar();
                proximaRevision = float.MaxValue;
            }
        }

        private void Aplicar(BuildingAnimationData datos)
        {
            if (datos == null) return;
            Aplicar(datos.main); Aplicar(datos.main_disabled); Aplicar(datos.spawn); Aplicar(datos.ruins); Aplicar(datos.special);
        }

        private void Aplicar(Sprite[] sprites)
        {
            if (sprites == null) return;
            foreach (Sprite sprite in sprites) Aplicar(sprite);
        }

        private void Aplicar(Sprite sprite)
        {
            if (sprite != null) Aplicar(sprite.texture);
        }

        private void Aplicar(DynamicSpritesAsset asset)
        {
            if (asset == null) return;
            UnitSpriteConstructorAtlas atlas = asset.getAtlas();
            if (atlas == null) return;
            Aplicar(atlas.texture);
            if (atlas.textures != null) foreach (Texture2D textura in atlas.textures) Aplicar(textura);
        }

        private void Aplicar(Texture2D textura)
        {
            if (textura == null) return;
            if (!originales.ContainsKey(textura)) originales[textura] = textura.filterMode;
            textura.filterMode = FilterMode.Point;
        }

        public void Restaurar()
        {
            activa = false;
            RestaurarTexturas();
        }

        private void RestaurarTexturas()
        {
            foreach (KeyValuePair<Texture2D, FilterMode> par in originales) if (par.Key != null) par.Key.filterMode = par.Value;
            originales.Clear(); aviso = false;
        }
    }
}
