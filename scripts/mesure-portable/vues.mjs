/*
 * Les vues fixes de TheHeist : où se tient le joueur (mètres), où il regarde (degrés, puis hauteur), et les lampes torches allumées autour.
 * Tout se passe à l'entraînement, seul dans la page. Rien n'est changé dans le jeu : à chaque image, on lui dit juste « tu es là, tu regardes là ».
 */
const LOIN = { portee: 12, angle: 14 }, LARGE = { portee: 8.5, angle: 30 };
/** Une torche : place, hauteur, direction en degrés. */
const torche = (x, y, z, cap, t = LOIN) => ({ x, y, z, cap, ...t });
export const VUES = [
  { id: "escalier", lieu: "Casino", x: 22.5, y: 26.6, z: 0, cap: 180, haut: 0.12, torches: [], pleine: true },
  { id: "verriere", lieu: "Casino", x: 9.5, y: 18.5, z: 3.6, cap: 0, haut: 0.16, torches: [], pleine: true },
  { id: "balcon", lieu: "Casino", x: 35, y: 3.5, z: 3.6, cap: 135, haut: -0.05, torches: [] },
  { id: "rue", lieu: "Rue", x: 38, y: 11, z: 0, cap: 180, haut: 0.05, torches: [], pleine: true },
  { id: "face-torche", lieu: "Rue", x: 38, y: 11, z: 0, cap: 180, haut: 0, torches: [torche(31.5, 11.6, 1.4, -6)] },
  { id: "quai", lieu: "Métro", x: 47, y: 17, z: 1.1, cap: 180, haut: 0, torches: [] },
  { id: "trois-torches", lieu: "Métro", x: 47, y: 17, z: 1.1, cap: 180, haut: 0, torches: [torche(46.5, 17.3, 1.4, 180), torche(39, 14, 1.4, 25, LARGE), torche(35, 18.5, 1.4, -7)], pleine: true },
  // Seulement si on la demande avec --vues : le pied du grand escalier, vers l'est.
  { id: "entree", lieu: "Casino", x: 23.4, y: 9.6, z: 0, cap: 0, haut: 0.1, torches: [], pleine: true, demande: true },
];

/** S'exécute dans la page : à chaque image, la scène garde tout ce qu'elle a, sauf la place, le regard et les torches. */
export function poserVues() {
  window.__vue = null;
  window.__poser = () => {
    const scene = window.__heist.stage();
    if (scene.__pose) return;
    scene.__pose = true;
    const image = scene.frame.bind(scene);
    scene.frame = (s, now, dt, look, watch, _cible, fin, tick) => {
      const v = window.__vue;
      if (!v) return image(s, now, dt, look, watch, null, fin, tick);
      const cap = (v.cap * Math.PI) / 180;
      const moi = s.actors[watch] ?? s.actors[0];
      const avant = { x: moi.x, y: moi.y, z: moi.z, face: moi.face }, torches = s.light.torches;
      Object.assign(moi, { x: v.x, y: v.y, z: v.z, face: cap });
      s.light.torches = v.torches.map((t, i) => ({ slot: 9 + i, x: t.x, y: t.y, z: v.z + t.z, yaw: (t.cap * Math.PI) / 180, pitch: -0.05, range: t.portee, cos: Math.cos((t.angle * Math.PI) / 180), power: 1.1 }));
      image(s, now, dt, { ...look, yaw: cap, pitch: v.haut }, watch, null, fin, tick);
      Object.assign(moi, avant);
      s.light.torches = torches;
    };
  };
}
export function ouvrirVue(v) {
  window.__poser();
  window.__vue = v;
}
