import * as THREE from "three";

/**
 * The colour of light at a colour temperature in kelvin, as a black body glows at it, in linear sRGB with a luminance of
 * 1, so that a light's lumens stay its lumens whatever its colour. White (1, 1, 1) is daylight, about 6500 K, which the
 * view is balanced for, so warmer light looks orange beside it, as in a photograph taken for daylight.
 *
 * Uses Krystek's approximation of where black bodies are in CIE 1960 colour space, for 1000 K to 15000 K.
 */
export const colourOfTemperature = (kelvin: number): THREE.Color => {
  const t = Math.min(Math.max(kelvin, 1000), 15000);
  const u = (0.860117757 + 1.54118254e-4 * t + 1.28641212e-7 * t * t) / (1 + 8.42420235e-4 * t + 7.08145163e-7 * t * t);
  const v = (0.317398726 + 4.22806245e-5 * t + 4.20481691e-8 * t * t) / (1 - 2.89741816e-5 * t + 1.61456053e-7 * t * t);
  const x = (3 * u) / (2 * u - 8 * v + 4);
  const y = (2 * v) / (2 * u - 8 * v + 4);
  const X = x / y;
  const Z = (1 - x - y) / y;
  const r = Math.max(0, 3.2406 * X - 1.5372 - 0.4986 * Z);
  const g = Math.max(0, -0.9689 * X + 1.8758 + 0.0415 * Z);
  const b = Math.max(0, 0.0557 * X - 0.204 + 1.057 * Z);
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return new THREE.Color(r / luminance, g / luminance, b / luminance);
};

/**
 * How much cooler lamps are drawn than their colour temperature unless set in the lighting panel, in mireds (a million
 * over the kelvin, in which equal steps look about equally different): a stand-in for an eye adapting to warm light, as
 * the view is otherwise balanced for daylight (lighting.md).
 */
export const LAMP_ADAPTATION_MIREDS = 35;

/** The colour temperature a lamp is drawn at, cooler than its own by a number of mireds. */
export const drawnLampTemperature = (kelvin: number, coolerMireds = LAMP_ADAPTATION_MIREDS) => {
  const mireds = 1e6 / kelvin - coolerMireds;
  return mireds > 1e6 / 15000 ? 1e6 / mireds : 15000;
};

/** The colour a lamp of a colour temperature is drawn in, cooler than its own by a number of mireds. */
export const drawnLampColour = (kelvin: number, coolerMireds?: number) =>
  colourOfTemperature(drawnLampTemperature(kelvin, coolerMireds));
