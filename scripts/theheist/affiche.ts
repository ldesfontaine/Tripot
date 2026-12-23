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
      for (const t of w.things) if (t.k >= 0 && t.y > 10 && t.y < 13.4 && t.x > 11 && t.x < 26) t.k = -1;
      const me = w.actors[0];
      const guard = w.actors.find((a: any) => a.team === B.Team.Guard);
      const put = (a: any, cls: number, x: number, y: number, face: number): void => void Object.assign(a.body, B.newBody(cls), { x, y, z: 0, face, lamp: 1 });
      put(me, B.Cls.Ombre, 19.5, 12.3, Math.PI);
      put(guard, B.Cls.Tireur, 23.2, 11.75, Math.PI);
      // Il file vers nous ; la lampe du vigile balaie le mur, juste à côté : de face, son halo délaverait tout.
      const h = (window as any).__heist;
      const act = (b: number, dir: number, yaw: number, pitch: number) => ({ b, dir: Math.round((dir / 6.283185) * 256) & 255, yaw: B.toTurn(yaw), pitch: B.toTurn(pitch) });
      h.hold(true);
      h.auto(() => act(B.Key.Move, Math.PI, Math.PI, 0));
      guard.bot = { listen() {}, think: () => act(B.Key.Move, Math.PI, Math.atan2(me.body.y - guard.body.y, me.body.x - guard.body.x) - 0.2, -0.12) };
      h.stage().shot = { from: [12.9, 12.0, 0.95], to: [16.6, 12.4, 0.74], fov: 47 };
      const css = new CSSStyleSheet();
      css.replaceSync(".heist-hud, .heist-veil, .heist-grab { display: none !important }");
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, css];
    });
    await s.run(660, 30);
    return await s.page.screenshot({ type: "png", timeout: 150_000 });
  } finally {
    await st.close();
  }
}

if (process.argv[1]?.endsWith("affiche.ts")) writeFileSync(process.argv[2] ?? "/tmp/affiche.png", await poster());
