using System;

namespace PuenteWorldBox
{
    /// <summary>Contraste neutro de marca para texto o emblemas sobre el color identitario.</summary>
    public static class ContrasteColor
    {
        public const string Noche = "#101014";
        public const string Hueso = "#F2F0ED";

        private static double Canal(int valor)
        {
            double c = valor / 255.0;
            return c <= 0.04045 ? c / 12.92 : Math.Pow((c + 0.055) / 1.055, 2.4);
        }

        public static string SimboloPara(string hex)
        {
            if (!PresentacionEra.EsHex(hex)) throw new ArgumentException("Color hexadecimal inválido.", "hex");
            int r = Convert.ToInt32(hex.Substring(1, 2), 16);
            int g = Convert.ToInt32(hex.Substring(3, 2), 16);
            int b = Convert.ToInt32(hex.Substring(5, 2), 16);
            double luminancia = 0.2126 * Canal(r) + 0.7152 * Canal(g) + 0.0722 * Canal(b);
            return luminancia > 0.45 ? Noche : Hueso;
        }
    }
}
