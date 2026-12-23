/*
 * Un joueur robot qui passe par l'écran : il ne lit que ce que son client affiche, et rend des gestes. Envoyé tel
 * quel dans la page (aucune dépendance), pour les parcours, les mesures et les GIF.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export function autopilot(): void {
  const h = (window as any).__heist;
  const K = { Move: 1, Walk: 2, Duck: 4, Jump: 8, Use: 16, Main: 32, Alt: 64, Drop: 128 };
  const turn = (a: number): number => Math.round((((a / (2 * Math.PI)) % 1) + 1) * 4096) & 4095;
  let path: number[] | null = null;
  let goal = "";
  let i = 0;
  let stuck = 0;
  let last = { x: 0, y: 0 };
  let t = 0;
  let firing = 0;
  h.auto((s: any, me: any, net: any) => {
    t++;
    const b = net.local;
    const nav = h.nav();
    const out = (keys: number, dir: number, yaw = dir, pitch = -0.05) => ({ b: keys, dir: Math.round((dir / (2 * Math.PI)) * 256) & 255, yaw: turn(yaw), pitch: turn(pitch) });
    const idle = out(0, b.face);
    // Les objets encombrent leurs cases : le chemin les contourne, comme celui des robots du serveur.
    const crowded = (things: any[]): ((n: number) => number) => {
      const heavy = new Float32Array(nav.nodes.length);
      for (const o of things)
        for (let x = o.x - 0.95; x <= o.x + 0.95; x += 0.45) for (let y = o.y - 0.95; y <= o.y + 0.95; y += 0.45) {
          const n = nav.at(x, y, o.z);
          if (n >= 0 && Math.hypot(nav.nodes[n].x - o.x, nav.nodes[n].y - o.y) < 0.9) heavy[n] = 12;
        }
      // Il ne rampe pas : les grilles sont pour les joueurs.
      return (n) => heavy[n]! + (nav.nodes[n].low ? 1e4 : 0);
    };
    if (b.st === 2) return out(K.Use, b.face);
    if (b.st > 2) return idle;
    const to = (key: string, x: number, y: number, z: number, keys = 0) => {
      if (goal !== key || !path || stuck > 90) (goal = key), (path = nav.path(nav.at(b.x, b.y, b.z), nav.at(x, y, z), crowded(s.things))), (i = 0), (stuck = 0);
      if (t % 20 === 0) (stuck = Math.hypot(b.x - last.x, b.y - last.y) < 0.3 ? stuck + 20 : 0), (last = { x: b.x, y: b.y });
      if (!path) return null;
      while (i < path.length - 1 && Math.hypot(nav.nodes[path[i]!].x - b.x, nav.nodes[path[i]!].y - b.y) < 0.55) i++;
      const n = path[i] === undefined ? { x, y, z } : nav.nodes[path[i]!];
      const dir = Math.atan2(n.y - b.y, n.x - b.x);
      return out(K.Move | keys | (n.z > b.z + 0.35 || stuck > 40 ? K.Jump : 0), dir);
    };
    const foe = s.actors.filter((a: any) => a.team !== me.team && a.vis > 0.6 && a.st !== 4 && a.k < 0).map((o: any) => ({ o, d: Math.hypot(o.x - b.x, o.y - b.y) })).sort((p: any, q: any) => p.d - q.d)[0];
    // Deux secondes à tirer sans l'abattre : un muret le protège, on reprend sa route un moment.
    firing = firing > 120 ? -180 : firing;
    const engage = foe && s.phase === 1 && foe.d < (b.cls === 2 ? 1.8 : 12);
    if (firing < 0) firing++;
    else if (!engage) firing = 0;
    if (engage && firing >= 0) {
      firing++;
      const yaw = Math.atan2(foe.o.y - b.y, foe.o.x - b.x);
      return out(K.Main | (foe.d > 4 ? K.Move : 0), yaw, yaw, Math.atan2(foe.o.z + 0.9 - b.z - 1.5, foe.d));
    }
    const p = s.prize;
    const front = (l: any) => ({ x: l.x + Math.cos(l.dir) * 0.85, y: l.y + Math.sin(l.dir) * 0.85, z: l.z });
    if (me.team === 1) {
      const at = p.st === 2 ? p : p.st === 1 && s.exit >= 0 ? s.map.exits[s.exit] : s.map.guards[Math.floor(t / 400) % s.map.guards.length];
      return to(`g${at.x}${at.y}`, at.x, at.y, at.z) ?? idle;
    }
    if (me.bag) return to(`e${s.exit}`, s.map.exits[s.exit].x, s.map.exits[s.exit].y, s.map.exits[s.exit].z) ?? idle;
    if (p.st === 2) return to(`c${Math.round(p.x)}${Math.round(p.y)}`, p.x, p.y, p.z) ?? idle;
    // Une métamorphose en chemin, pour l'Ombre : elle ne coûte rien et se voit à l'écran.
    if (b.cls === 2 && !h.dressed && t > 40 && b.cdAlt === 0) {
      if (b.k >= 0) h.dressed = true;
      return out(t % 12 < 6 ? K.Alt : 0, b.face);
    }
    const f = front(s.map.target);
    if (Math.hypot(f.x - b.x, f.y - b.y) > 0.6 || Math.abs(b.z - f.z) > 0.8) return to("cible", f.x, f.y, f.z) ?? idle;
    return s.phase === 1 ? out(t % 40 < 38 ? K.Use : 0, s.map.target.dir + Math.PI) : idle;
  });
}
