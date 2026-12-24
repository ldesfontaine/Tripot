/* Ce qu'un joueur doit pouvoir lire : rien de coupé, rien qui se chevauche, et un contraste mesuré à l'écran. */
import type { Page } from "playwright-core";

/** Aucun texte coupé, aucune pièce hors de l'écran, aucune pièce sur une autre. */
export const faults = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const box = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].filter((e) => e.offsetParent && getComputedStyle(e).visibility !== "hidden" && e.getBoundingClientRect().width > 0);
    for (const e of box(".chip .pname, .chip .cash, .btn span, .turn-title h2")) if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline") out.push(`coupé : ${e.textContent}`);
    const parts = [".turn-title h2", ".seats", ".play > *", ".offers .offer", ".journal-panel", ".sheet", ".chat-toggle", ".bar nav", ".corner-logo", ".corner-alert:not([hidden])"].flatMap((sel) => box(sel).map((e) => ({ sel, r: e.getBoundingClientRect() })));
    for (const { sel, r } of parts) if (r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.push(`hors de l'écran : ${sel}`);
    parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => {
      if (a.sel === b.sel) return;
      if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) out.push(`${a.sel} sur ${b.sel}`);
    }));
    return out;
  });


const TEXTS = ".turn-title p, .turn-title h2, .turn-hint, .turn-clock:not([hidden]), .chip .pname, .chip .cash, .chip .tag, .actions .btn span, .btn-note, .caption:not([hidden]), .bar nav button, .corner-alert:not([hidden]), .chat-toggle, .sheet p, .sheet h2, .sheet td, .sheet th, .sheet li span:not(.swatch), .dossier-card p, .dossier-card span:not(.swatch), .play.sheeted p, .card-face p, .card-face h2, .card-face strong, .card-face span";

export interface Read {
  text: string;
  where: string;
  size: number;
  ratio: number;
}

/**
 * Contraste de chaque texte affiché avec ce qui est vraiment derrière lui : on photographie l'écran une fois les
 * textes rendus invisibles. On garde le fond le moins favorable, un dixième de la zone mis à part.
 */
export async function contrasts(page: Page): Promise<Read[]> {
  await page.evaluate(() => {
    // Élément par élément : la politique de sécurité refuse une feuille de style ajoutée après coup.
    for (const e of document.querySelectorAll<HTMLElement>("#app *")) e.dataset.ink = getComputedStyle(e).color;
    for (const e of document.querySelectorAll<HTMLElement>("#app *")) {
      e.dataset.was = e.style.cssText;
      for (const [k, v] of [["transition", "none"], ["color", "transparent"], ["text-shadow", "none"]] as const) e.style.setProperty(k, v, "important");
    }
  });
  const png = (await page.screenshot({ type: "png" })).toString("base64");
  const out = await page.evaluate(
    async ([b64, sel]) => {
      // Pas de fetch : la politique de sécurité de la page l'interdit, à raison.
      const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(b64!), (c) => c.charCodeAt(0))], { type: "image/png" }));
      const g = new OffscreenCanvas(bmp.width, bmp.height).getContext("2d")!;
      g.drawImage(bmp, 0, 0);
      const k = bmp.width / innerWidth;
      const lin = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
      const lum = (r: number, gr: number, b: number) => 0.2126 * lin(r) + 0.7152 * lin(gr) + 0.0722 * lin(b);
      const res: { text: string; where: string; size: number; ratio: number }[] = [];
      for (const e of document.querySelectorAll<HTMLElement>(sel!)) {
        const own = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent!.trim());
        if (!own.length || e.closest(".ghost") || getComputedStyle(e).visibility === "hidden") continue;
        const range = document.createRange();
        range.selectNodeContents(own[0]!);
        const r = range.getBoundingClientRect();
        if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight || r.right > innerWidth + 1) continue;
        let fade = 1;
        for (let p: HTMLElement | null = e; p; p = p.parentElement) fade *= Number(getComputedStyle(p).opacity);
        if (fade < 0.2) continue;
        const [cr, cg, cb] = e.dataset.ink!.match(/[\d.]+/g)!.map(Number) as [number, number, number];
        const { data } = g.getImageData(Math.max(0, r.x * k), Math.max(0, r.y * k), Math.max(1, r.width * k), Math.max(1, r.height * k));
        const ratios: number[] = [];
        for (let i = 0; i < data.length; i += 4 * 3) {
          const [br, bg, bb] = [data[i]!, data[i + 1]!, data[i + 2]!];
          const at = (c: number, d: number) => d + (c - d) * fade;
          const a = lum(at(cr, br), at(cg, bg), at(cb, bb));
          const z = lum(br, bg, bb);
          ratios.push((Math.max(a, z) + 0.05) / (Math.min(a, z) + 0.05));
        }
        ratios.sort((x, y) => x - y);
        res.push({ text: own[0]!.textContent!.trim().slice(0, 40), where: `${e.tagName.toLowerCase()}.${e.className || e.parentElement!.className}`, size: parseFloat(getComputedStyle(e).fontSize), ratio: ratios[Math.floor(ratios.length * 0.1)]! });
      }
      return res;
    },
    [png, TEXTS] as const,
  );
  await page.evaluate(() => {
    for (const e of document.querySelectorAll<HTMLElement>("#app *")) {
      e.style.cssText = e.dataset.was ?? "";
      delete e.dataset.was;
      delete e.dataset.ink;
    }
  });
  return out;
}
