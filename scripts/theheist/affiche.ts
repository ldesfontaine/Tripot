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
    const s = await st.open({ map: "casino", quality: "haute", width: 900, height: 1200, calm: true, play: true, names: ["Ana"] });
    await s.world((w, B) => {
      for (const t of w.things) if (t.k >= 0 && Math.hypot(t.x - 19, t.y - 12.6) < 5) t.k = -1;
      const me = w.actors[0];
      const guard = w.actors.find((a: any) => a.team === B.Team.Guard);
      const put = (a: any, cls: number, x: number, y: number, face: number): void => void Object.assign(a.body, B.newBody(cls), { x, y, z: 0, face, lamp: 1 });
      put(me, B.Cls.Ombre, 17.3, 12.9, 2.75);
      put(guard, B.Cls.Tireur, 21.9, 12.35, 3.05);
      // Il file avec la caisse de jetons, qui l'éclaire et le trahit.
      Object.assign(w.prize, { st: B.Prize.Carried, by: me.slot });
      me.bag = true;
      w.exit = 0;
      const h = (window as any).__heist;
      const act = (b: number, dir: number, yaw: number, pitch: number) => ({ b, dir: Math.round((dir / 6.283185) * 256) & 255, yaw: B.toTurn(yaw), pitch: B.toTurn(pitch) });
      h.hold(true);
      h.auto(() => act(0, 0, 2.75, 0));
      guard.bot = { listen() {}, think: () => act(0, 0, 3.02, -0.1) };
      h.stage().shot = { from: [14.3, 11.7, 1.05], to: [19.4, 13.1, 1.25], fov: 50 };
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
