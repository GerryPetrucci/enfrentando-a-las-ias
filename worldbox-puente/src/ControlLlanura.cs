// Formato «llanura» (etapa 1: 2 regiones). Decisiones PURAS de region, muro y vigilante: a que region pertenece una casilla, si es del muro, si una unidad esta donde debe y
// si una zona territorial de 8x8 queda sin dueno por tocar el muro. No depende del juego: la integracion (Llanura*.cs) las usa y la autoprueba las ejerce sin abrirlo.
// Pensadas para N regiones (el muro y las regiones salen de una sola funcion Region(x, y)), pero en la etapa 1 solo N = 2 esta implementado: con otro N lanzan
// ArgumentException hasta que las etapas 2 (4 cuadrantes) y 3 (la Y) agreguen su geometria.
using System;
using System.Collections.Generic;

namespace PuenteWorldBox
{
    public static class RegionesLlanura
    {
        /// <summary>Grosor del muro delgado de la etapa 1 (casillas).</summary>
        public const int GrosorPorOmision = 2;

        private static void Exigir(int n, int ancho, int alto, int grosor)
        {
            if (n != 2) throw new ArgumentException("En la etapa 1 del formato llanura solo hay 2 regiones (n=" + n + ").");
            if (ancho < 16 || alto < 1 || ancho % 16 != 0) throw new ArgumentException("El ancho del mapa debe ser un multiplo de 16 (ancho=" + ancho + ").");
            // Un grosor impar o que no deja un numero entero de columnas a cada lado haria desiguales las dos regiones.
            if (grosor < 1 || grosor >= ancho || (ancho - grosor) % 2 != 0) throw new ArgumentException("El grosor del muro (" + grosor + ") debe ser positivo y dejar areas iguales.");
        }

        /// <summary>Primera columna del muro: centrado en el mapa (x0 = ancho/2 - grosor/2).</summary>
        public static int PrimeraColumnaMuro(int ancho, int grosor)
        {
            return ancho / 2 - grosor / 2;
        }

        /// <summary>Indice de la region (0..n-1) de una casilla, o -1 si la casilla es del muro. Con n=2: region 0 a la izquierda, region 1 a la derecha.</summary>
        public static int Region(int n, int ancho, int alto, int x, int y)
        {
            return Region(n, ancho, alto, x, y, GrosorPorOmision);
        }

        public static int Region(int n, int ancho, int alto, int x, int y, int grosor)
        {
            Exigir(n, ancho, alto, grosor);
            int x0 = PrimeraColumnaMuro(ancho, grosor);
            if (x >= x0 && x < x0 + grosor) return -1;
            return x < x0 ? 0 : 1;
        }

        public static bool EnMuro(int n, int ancho, int alto, int x, int y, int grosor)
        {
            return Region(n, ancho, alto, x, y, grosor) < 0;
        }
    }

    /// <summary>
    /// Orientacion del corte. `vertical` separa izquierda y derecha: el eje del muro es x. `horizontal` (por omision) separa arriba y abajo: se intercambian los ejes,
    /// asi que toda la logica de regiones (que solo conoce «eje» y «cruce») sirve igual. Es la prueba de si la ventaja de f2 depende de la geometria izquierda/derecha.
    /// </summary>
    public static class OrientacionLlanura
    {
        public const string Vertical = "vertical", HorizontalId = "horizontal";

        /// <summary>Coordenada a lo largo de la cual se reparte (la que el muro cruza): x si el corte es vertical, y si es horizontal.</summary>
        public static int Eje(bool horizontal, int x, int y) { return horizontal ? y : x; }

        /// <summary>La otra coordenada (a lo largo del muro).</summary>
        public static int Cruce(bool horizontal, int x, int y) { return horizontal ? x : y; }
    }

    public static class VigilanteLlanura
    {
        /// <summary>Donde esta una unidad de la region `regionPropia`: en su region (Correcto, tambien dentro de la franja neutral de su propio lado), sobre el muro, o en otra region.</summary>
        public static LadoMuro Evaluar(int regionPropia, int n, int ancho, int alto, int x, int y, int grosor)
        {
            int r = RegionesLlanura.Region(n, ancho, alto, x, y, grosor);
            if (r < 0) return LadoMuro.SobreElMuro;
            return r == regionPropia ? LadoMuro.Correcto : LadoMuro.LadoContrario;
        }

        /// <summary>
        /// El guardian de territorio libera toda zona de una ciudad de la region `regionPropia` que NO es de su region: la que toca el muro (sin dueno) o cae en otra region.
        /// Una zona de su propio lado que no toca el muro se conserva.
        /// </summary>
        public static bool ZonaFuera(int regionPropia, int n, int ancho, int alto, int zx, int zy, int lado, int grosor)
        {
            if (lado < 1) throw new ArgumentException("El lado de la zona debe ser positivo.");
            for (int x = zx * lado; x < zx * lado + lado; x++)
                for (int y = zy * lado; y < zy * lado + lado; y++)
                    if (Evaluar(regionPropia, n, ancho, alto, x, y, grosor) != LadoMuro.Correcto) return true;
            return false;
        }

        /// <summary>
        /// Una zona territorial (zx, zy son indices de zona; ocupa las casillas [zx*lado, zx*lado+lado-1] x [zy*lado, zy*lado+lado-1]) queda SIN DUENO si alguna de
        /// sus casillas es del muro. Con el muro de 2 y zonas de 8 son las dos columnas de zonas que lo tocan: una franja neutral de 16 casillas con el muro en medio.
        /// </summary>
        public static bool ZonaSinDueno(int n, int ancho, int alto, int zx, int zy, int lado, int grosor)
        {
            if (lado < 1) throw new ArgumentException("El lado de la zona debe ser positivo.");
            for (int x = zx * lado; x < zx * lado + lado; x++)
                for (int y = zy * lado; y < zy * lado + lado; y++)
                    if (RegionesLlanura.EnMuro(n, ancho, alto, x, y, grosor)) return true;
            return false;
        }
    }

    /// <summary>Lectura y validacion de `opciones.llanura` (formato llanura, etapa 1). Solo la FORMA; los ids de biomas y minerales los valida la integracion con las listas de EraJuego.</summary>
    public static class LlanuraConfig
    {
        private static ErrorPuente Mal(string m) { return new ErrorPuente(Codigos.SolicitudInvalida, m); }

        public static bool Pedida(IDictionary<string, object> opciones)
        {
            object v;
            return opciones != null && opciones.TryGetValue("llanura", out v) && v != null;
        }

        /// <summary>¿El corte es horizontal (arriba/abajo)? Es el valor por omision (decision del usuario, 15-11-2026); el vertical (izquierda/derecha) solo si se pide. Un valor que no sea «vertical» u «horizontal» lo rechaza Validar.</summary>
        public static bool Horizontal(IDictionary<string, object> llanura)
        {
            object v;
            return !(llanura != null && llanura.TryGetValue("orientacion", out v) && (v as string) == OrientacionLlanura.Vertical);
        }

        /// <summary>`llanura` y `era` son formatos distintos: no pueden ir juntos en la misma solicitud.</summary>
        public static void ExigirExclusiva(IDictionary<string, object> opciones)
        {
            object era;
            if (Pedida(opciones) && opciones.TryGetValue("era", out era) && era != null) throw Mal("'opciones.llanura' y 'opciones.era' son formatos distintos y no pueden pedirse juntos.");
        }

        /// <summary>Etapa 1: exactamente 2 regiones (una por faccion), muro delgado de 2 casillas y nada de espejo ni muro experimental.</summary>
        public static void Validar(IDictionary<string, object> llanura, IList<string> idsFaccion)
        {
            if (llanura == null) throw Mal("'opciones.llanura' debe ser un objeto.");
            object v;
            if (!llanura.TryGetValue("regiones", out v) || !(v is long)) throw Mal("'opciones.llanura.regiones' es obligatorio y debe ser un entero.");
            long regiones = (long)v;
            if (regiones != 2) throw Mal("'opciones.llanura.regiones' debe ser 2 en la etapa 1 del formato (3 y 4 llegan en las etapas siguientes).");
            if (idsFaccion.Count != regiones) throw Mal("'opciones.llanura.regiones' (" + regiones + ") debe ser igual al numero de facciones (" + idsFaccion.Count + ").");
            if (llanura.TryGetValue("orientacion", out v) && v != null && !((v as string) == OrientacionLlanura.Vertical || (v as string) == OrientacionLlanura.HorizontalId))
                throw Mal("'opciones.llanura.orientacion' debe ser \"vertical\" (izquierda/derecha) o \"horizontal\" (arriba/abajo).");
            if (llanura.TryGetValue("espejo", out v) && v != null) throw Mal("'opciones.llanura.espejo' no existe: el terreno llano no se espeja (es de opciones.era).");
            if (llanura.TryGetValue("muro", out v) && v != null)
            {
                IDictionary<string, object> m = v as IDictionary<string, object>;
                if (m == null) throw Mal("'opciones.llanura.muro' debe ser un objeto {ancho}.");
                object ancho;
                if (m.TryGetValue("ancho", out ancho) && ancho != null && !(ancho is long && (long)ancho == RegionesLlanura.GrosorPorOmision))
                    throw Mal("'opciones.llanura.muro.ancho' debe ser " + RegionesLlanura.GrosorPorOmision + " (muro delgado con franja neutral).");
                object exp;
                if (m.TryGetValue("experimental", out exp) && exp != null && !(exp is bool && !(bool)exp)) throw Mal("'opciones.llanura.muro.experimental' no existe en llanura.");
            }
        }
    }
}
