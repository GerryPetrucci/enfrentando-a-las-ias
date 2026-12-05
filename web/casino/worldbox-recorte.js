// Medidas del recorte de una grabacion de WorldBox hecha con OBS (lienzo de 3840x2160, pantalla del juego completa, camara movida a mano). FUENTE UNICA: las usan
// herramientas/worldbox-formatos.mjs (que saca el 16:9 y el 9:16), herramientas/obs-guia-vertical.mjs (la guia en PNG) y web/worldbox-guia.html (la guia como fuente de navegador de OBS):
// asi lo que dibuja la guia es SIEMPRE lo que recorta el vertical. Son pixeles del lienzo de 3840x2160.

export const PANTALLA = { ancho: 3840, alto: 2160 };

// Vista del juego del 9:16: cuadrado centrado en la pantalla, sin tocar el panel de la derecha (empieza en x~2992).
export const VISTA = { x: 830, y: 10, lado: 2140 };

// Tarjeta «Reinos en juego», medida a pixel sobre la grabacion ampliada 8x (los dos paneles de la derecha miden x 2992..3800; la tarjeta, y 540..1283; esquinas de ~30 px de radio).
// Se recorta 1 px adentro del borde y las esquinas se redondean con `radio`: asi no se cuela el mapa ni se corta un lado.
export const TARJETA = { x: 2993, y: 541, ancho: 806, alto: 741, radio: 30 };
