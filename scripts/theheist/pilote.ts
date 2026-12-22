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
  let wanted = -1;
  let tries = 0;
  const shunned = new Set<number>();
  h.auto((s: any, me: any, net: any) => {
    t++;
    const b = net.local;
    const nav = h.nav();
    const out = (keys: number, dir: number, yaw = dir, pitch = -0.05) => ({ b: keys, dir: Math.round((dir / (2 * Math.PI)) * 256) & 255, yaw: turn(yaw), pitch: turn(pitch) });
    const idle = out(0, b.face);
    if (b.st > 1) return b.st === 2 ? out(K.Use, b.face) : idle;
    const to = (key: string, x: number, y: number, z: number, keys = 0) => {
      if (goal !== key || !path || stuck > 90) (goal = key), (path = nav.path(nav.at(b.x, b.y, b.z), nav.at(x, y, z))), (i = 0), (stuck = 0);
      if (t % 20 === 0) (stuck = Math.hypot(b.x - last.x, b.y - last.y) < 0.3 ? stuck + 20 : 0), (last = { x: b.x, y: b.y });
      if (!path) return null;
      while (i < path.length - 1 && Math.hypot(nav.nodes[path[i]!].x - b.x, nav.nodes[path[i]!].y - b.y) < 0.55) i++;
      const n = path[i] === undefined ? { x, y, z } : nav.nodes[path[i]!];
      const dir = Math.atan2(n.y - b.y, n.x - b.x);
      return out(K.Move | keys | (n.z > b.z + 0.35 || stuck > 40 ? K.Jump : 0), dir);
    };
    const by = (list: any[]) => list.map((o) => ({ o, d: Math.hypot(o.x - b.x, o.y - b.y) + Math.abs(o.z - b.z) * 3 })).sort((p, q) => p.d - q.d);
    if (me.team === 1) {
      const seen = by(s.actors.filter((a: any) => a.team === 0 && a.seen && a.k < 0 && a.st !== 4))[0];
      if (seen) {
        const yaw = Math.atan2(seen.o.y - b.y, seen.o.x - b.x);
        if (seen.d < 2.2) return out(K.Move | (t % 2 ? K.Use : 0), yaw);
        return to(`v${seen.o.slot}${Math.floor(t / 20)}`, seen.o.x, seen.o.y, seen.o.z) ?? out(K.Move, yaw);
      }
      const l = s.map.loots[Math.floor(t / 500) % s.map.loots.length];
      return to(`l${l.x}${l.y}`, l.x, l.y, l.z) ?? idle;
    }
    const exits = s.casse ? s.map.exits.slice(0, 1) : s.map.exits;
    if (me.bag || (s.casse && b.k >= 0)) {
      const e = by(exits)[0]!.o;
      return to(`e${e.x}`, e.x, e.y, e.z) ?? idle;
    }
    // D'abord un déguisement ; au Casse, l'objet lui-même est le butin.
    if (b.k < 0 && b.cd === 0 && (s.casse || !h.dressed)) {
      // Un objet derrière un mur ne se prend pas : après trois secondes d'essais, on en choisit un autre.
      const near = by(s.things.filter((o: any) => !shunned.has(o.slot)))[0];
      if (near) (tries = near.o.slot === wanted && near.d < 2.4 ? tries + 1 : 0), (wanted = near.o.slot);
      if (tries > 180) shunned.add(wanted), (tries = 0);
      if (near && near.d < 2.4) {
        const yaw = Math.atan2(near.o.y - b.y, near.o.x - b.x);
        return out(t % 12 < 6 ? K.Use : 0, yaw, yaw, Math.atan2(near.o.z + 0.3 - b.z - 1.5, Math.max(0.4, near.d)));
      }
      if (near) return to(`t${near.o.slot}`, near.o.x, near.o.y, near.o.z) ?? idle;
    }
    if (b.k >= 0) h.dressed = true;
    const l = by(s.map.loots.filter((_: any, n: number) => s.loots[n]))[0];
    if (!l) return idle;
    const f = { x: l.o.x + Math.cos(l.o.dir) * 0.85, y: l.o.y + Math.sin(l.o.dir) * 0.85 };
    if (Math.hypot(f.x - b.x, f.y - b.y) > 0.6) return to(`l${f.x}${f.y}`, f.x, f.y, l.o.z) ?? idle;
    if (b.k >= 0) return out(t % 12 < 6 ? K.Drop : 0, b.face);
    return s.phase === 1 ? out(K.Use, Math.atan2(l.o.y - b.y, l.o.x - b.x)) : idle;
  });
}
