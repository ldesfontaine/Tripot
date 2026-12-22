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
    const s = await st.open({ map: "rue", quality: "haute", width: 900, height: 1200, calm: true, play: true, names: ["Ana"], learned: ["issue"] });
    await s.world((w, B) => {
      const put = (a: any, x: number, y: number, face: number, more = {}): void => void Object.assign(a.body, { x, y, z: 0, vx: 0, vy: 0, face, st: 0, k: -1 }, more);
      const prop = (i: number, id: string, x: number, y: number, dir: number): void => void (w.things[i] = { k: B.propIndex(id), x, y, z: 0, dir, fake: 0 });
      for (const t of w.things) if (t.k >= 0 && Math.hypot(t.x - 7, t.y - 6) < 9) t.k = -1;
      const guards = w.actors.filter((a: any) => a.team === B.Team.Guard);
      w.actors.forEach((a: any, i: number) => put(a, 3 + i, 31, 0));
      // Vue vers le sud : la gauche de l'image est à l'est.
      put(w.actors[0], 5.86, 5.35, 0.9, { duck: 1 });
      put(guards[0], 8.75, 6.1, 3.3);
      prop(100, "boissons", 7.05, 5.35, 1.6);
      prop(101, "borne", 9.7, 4.9, 0);
      prop(102, "plante", 4.7, 4.75, 0);
      prop(103, "chevalet", 10.4, 5.3, 1.9);
      const h = (window as any).__heist;
      const act = (b: number, yaw: number, pitch: number) => ({ b, dir: 0, yaw: B.toTurn(yaw), pitch: B.toTurn(pitch) });
      h.hold(true);
      h.auto(() => act(B.Key.Duck, 0.75, 0.05));
      guards[0].bot = { heard() {}, listen() {}, think: () => act(0, 2.75, -0.12) };
      h.stage().shot = { from: [7.15, 11.2, 1.45], to: [7.3, 5, 0.42], fov: 52 };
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
