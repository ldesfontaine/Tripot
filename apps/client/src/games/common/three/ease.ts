export const ease = {
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  out: (t: number) => 1 - (1 - t) ** 3,
  outBack: (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2,
  in: (t: number) => t * t,
  /** Chute puis deux rebonds, de plus en plus courts : une pièce posée d'un peu haut. */
  drop: (t: number) => {
    if (t < 0.5) return (t / 0.5) ** 2;
    if (t < 0.8) return 1 - 0.12 * (1 - ((t - 0.65) / 0.15) ** 2);
    return 1 - 0.03 * (1 - ((t - 0.9) / 0.1) ** 2);
  },
  inOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
};

export const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Portion d'un mouvement d'ensemble : 0 avant `a`, 1 après `b`. */
export const span = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
