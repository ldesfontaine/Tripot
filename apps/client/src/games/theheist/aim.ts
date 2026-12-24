/*
 * Le viseur est vu de l'épaule, le coup part des yeux. On cherche ce que le viseur touche, puis on vise ce point-là. À part et sans rendu : c'est
 * ce calcul qui décide si un tir au contact porte.
 */
interface P3 {
  x: number;
  y: number;
  z: number;
}
/** Demi-largeur et hauteur d'un corps, pour le viseur. */
const WIDE = 0.4;
const TALL = 1.85;

/** Distance, le long de ce regard, à laquelle il rencontre ce corps ; Infinity s'il passe à côté. Un corps collé au tireur compte. */
export function bodyAhead(o: P3, u: P3, a: P3): number {
  // `u` a une part verticale : sans ce diviseur, viser vers le bas faisait manquer un corps tout proche.
  const flat = u.x * u.x + u.y * u.y || 1e-6;
  const along = ((a.x - o.x) * u.x + (a.y - o.y) * u.y) / flat;
  if (along < -0.6) return Infinity;
  const t = Math.max(0, along);
  if (Math.hypot(o.x + u.x * t - a.x, o.y + u.y * t - a.y) >= WIDE + (t ? 0 : 0.35)) return Infinity;
  const z = o.z + u.z * t;
  return z > a.z && z < a.z + TALL ? t : Infinity;
}

/**
 * Du viseur aux yeux. `camera` et `me` en repère des règles, `eye` : hauteur des yeux. `walls` : distance au décor depuis un point ; `bodies` : ceux
 * qu'on voit. Rend le regard à envoyer.
 */
export function aimFrom(camera: P3, look: { yaw: number; pitch: number }, me: P3, eye: number, walls: (o: P3, u: P3, far: number) => number, bodies: readonly P3[]): { yaw: number; pitch: number } {
  const cp = Math.cos(look.pitch);
  const u = { x: Math.cos(look.yaw) * cp, y: Math.sin(look.yaw) * cp, z: Math.sin(look.pitch) };
  // On part de la hauteur du personnage : rien de ce qui est derrière lui ne compte.
  const from = Math.max(0, (me.x - camera.x) * u.x + (me.y - camera.y) * u.y + (me.z + 1.2 - camera.z) * u.z);
  const o = { x: camera.x + u.x * from, y: camera.y + u.y * from, z: camera.z + u.z * from };
  // Un mur collé ne fait pas pivoter le corps ; un adversaire collé, si : c'est lui qu'on vise, en plein corps.
  let d = Math.max(0.6, walls(o, u, 24));
  let at: P3 | null = null;
  for (const a of bodies) {
    const t = bodyAhead(o, u, a);
    if (t < d) (d = t), (at = a);
  }
  const p = { x: o.x + u.x * d, y: o.y + u.y * d, z: o.z + u.z * d };
  if (at && Math.hypot(at.x - me.x, at.y - me.y) < 2.2) (p.x = at.x), (p.y = at.y);
  return { yaw: Math.atan2(p.y - me.y, p.x - me.x), pitch: Math.atan2(p.z - eye, Math.hypot(p.x - me.x, p.y - me.y)) };
}
