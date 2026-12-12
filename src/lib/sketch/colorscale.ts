// The colours a 3D graph's surfaces take by height when it's coloured so (its colour scale): dark
// blue at the bottom of its box, through green, to yellow at the top (viridis, as a polynomial),
// the same on the page, in its fine picture (GLSL) and in LaTeX.

/** (each power's coefficients: red, green, blue) */
const C = [
  [0.2777273272234177, 0.005407344544966578, 0.3340998053353061],
  [0.1050930431085774, 1.404613529898575, 1.384590162594685],
  [-0.3308618287255563, 0.214847559468213, 0.09509516302823659],
  [-4.634230498983486, -5.799100973351585, -19.33244095627987],
  [6.228269936347081, 14.17993336680509, 56.69055260068105],
  [4.776384997670288, -13.74514537774601, -65.35303263337234],
  [-5.435455855934631, 4.645852612178535, 26.3124352495832],
];

/** The colour at height `t` (0 the bottom, 1 the top), 0–255 each. */
export function scaleRgb(t: number): number[] {
  const u = Math.max(0, Math.min(1, t));
  return [0, 1, 2].map((ch) => Math.round(Math.max(0, Math.min(1, C.reduceRight((acc, c) => acc * u + c[ch], 0))) * 255));
}

/** The same as a GLSL function, heat(t). */
export const SCALE_GLSL = `vec3 heat(float t) {
  t = clamp(t, 0.0, 1.0);
  return clamp(${C.reduceRight((acc, c, k) => `vec3(${c.map((v) => v.toFixed(6)).join(', ')})${k < C.length - 1 ? ` + t * (${acc})` : ''}`, '')}, 0.0, 1.0);
}`;
