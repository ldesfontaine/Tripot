#!/usr/bin/env tsx
/*
 * L'affiche du lobby : une scène du vrai jeu, cadrée à la main. Le bas est couvert par le cartouche, le sujet tient
 * dans les deux tiers du haut. Usage : pnpm art theheist, ou tsx scripts/theheist/affiche.ts [sortie.png]
 */
import { writeFileSync } from "node:fs";
import { studio } from "./plateau.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function poster(): Promise<Buffer> {
  const st = await studio();
  try {
    const s = await st.open({ map: "rue", quality: "haute", width: 900, height: 1200, calm: true, play: true, names: ["Ana"] });
    await s.world((w, B) => {
      const put = (a: any, x: number, y: number, face: number, more = {}): void => void Object.assign(a.body, { x, y, z: 0, vx: 0, vy: 0, face, st: 0, k: -1 }, more);
      const prop = (i: number, id: string, x: number, y: number, dir: number): void => void (w.things[i] = { k: B.propIndex(id), x, y, z: 0, dir, fake: 0 });
      for (const t of w.things) if (t.k >= 0 && Math.hypot(t.x - 18, t.y - 9) < 9) t.k = -1;
      const guards = w.actors.filter((a: any) => a.team === B.Team.Guard);
      w.actors.forEach((a: any, i: number) => put(a, 3 + i, 31, 0));
      put(w.actors[0], 19.72, 9.75, 2.5, { duck: 1 });
      put(guards[0], 16.7, 9.15, 0.12);
      prop(100, "boissons", 18.55, 10.1, -1.62);
      prop(101, "borne", 17.2, 11.6, 0);
      prop(102, "plante", 20.9, 11.7, 0);
      prop(103, "chevalet", 16, 11.8, -1.2);
      prop(104, "scooter", 21.9, 10.3, 0.4);
      const h = (window as any).__heist;
      const act = (b: number, yaw: number, pitch: number) => ({ b, dir: 0, yaw: B.toTurn(yaw), pitch: B.toTurn(pitch) });
      h.hold(true);
      h.auto(() => act(B.Key.Duck, 2.75, 0.05));
      guards[0].bot = { heard() {}, listen() {}, think: () => act(0, 0.42, -0.12) };
      h.stage().shot = { from: [17.9, 3.9, 1.35], to: [18.2, 10, 1.0], fov: 47 };
      const css = new CSSStyleSheet();
      css.replaceSync(".heist-hud, .heist-veil, .heist-grab { display: none !important }");
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, css];
    });
    await s.run(1500);
    return await s.page.screenshot({ type: "png" });
  } finally {
    await st.close();
  }
}

if (process.argv[1]?.endsWith("affiche.ts")) writeFileSync(process.argv[2] ?? "/tmp/affiche.png", await poster());
