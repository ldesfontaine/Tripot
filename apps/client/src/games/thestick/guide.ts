import { Act, Btn, HEAVY, Item, THROWN, type Env, type RenderFighter, type RenderState } from "@tripot/shared";
import { clear, h } from "../../ui/dom.js";
import { Lessons } from "../common/lessons.js";
import { advicePref } from "../common/prefs.js";
import type { CardBox } from "./card.js";
import type { Action, Controls } from "./controls.js";

/*
 * Apprendre en jouant. Une petite carte des touches au début, qui s'en va dès qu'elles ont servi ; puis
 * chaque touche se rappelle au moment où elle est utile, juste au-dessus du personnage. Ce qu'on a déjà
 * fait plusieurs fois ne se rappelle plus.
 */

type Skill = "move" | "jump" | "hit" | "take" | "toss" | "up" | "air" | "hang";
/** Combien de fois réussir un geste avant qu'il ne se rappelle plus. */
const ENOUGH: Record<Skill, number> = { move: 1, jump: 1, hit: 2, take: 4, toss: 3, up: 1, air: 3, hang: 4 };
const STORE = "tripot.stick.appris";

const lessons = (): Lessons<Skill> => new Lessons(STORE, ENOUGH);

/** A-t-il déjà joué, ici ou à l'entraînement ? */
export const knowsHow = (): boolean => lessons().count("hit") >= 1;

const key = (text: string) => h("kbd", {}, text);

export class Guide {
  readonly card = h("div", { class: "stick-keys" });
  readonly bubble = h("p", { class: "stick-hint", attrs: { hidden: true } });
  private readonly known = lessons();
  private readonly rows: { row: HTMLElement; bit: number }[] = [];
  private readonly started = performance.now();
  /** Un grand moment se joue : aucun rappel par-dessus. */
  quiet = false;
  private gone = false;
  private shownFor = "";
  private side = -1;
  private pad = "";
  private item = 0;
  private itemSince = 0;
  private act = 0;
  private jumps = 1;

  constructor(private readonly controls: Controls) {}

  /** Redessine les touches : main changée, manette branchée, touches réglées. */
  refresh(): void {
    const c = this.controls;
    this.side = c.side;
    this.pad = c.cap("hit");
    this.shownFor = "";
    clear(this.card);
    this.rows.length = 0;
    const row = (bit: number, what: string, ...keys: Action[]) => {
      const el = h("div", {}, ...keys.map((k) => key(c.cap(k))), h("span", {}, what));
      this.rows.push({ row: el, bit });
      this.card.append(el);
    };
    row(Btn.Left | Btn.Right, "bouger", "left", "right");
    row(Btn.Jump, "sauter, deux fois", "up");
    row(Btn.Down, "descendre", "down");
    row(Btn.Attack, "frapper, ramasser", "hit");
    row(Btn.Use, "lancer", "use");
    // La carte montre la main qui joue : l'autre marche aussi.
    const other = c.side ? "Les lettres marchent aussi. " : "Les flèches marchent aussi. ";
    this.card.append(h("p", {}, `${other}À la souris : clic gauche frappe, clic droit lance. Plus tu prends de coups, plus tu voles loin.`));
  }

  /** La carte est encore là. */
  get open(): boolean {
    return !this.gone;
  }

  /** Sa place sur l'écran, ou null tant qu'elle n'est pas posée. */
  box(): CardBox | null {
    const { offsetWidth: w, offsetHeight: h_, offsetLeft: left, offsetTop: top } = this.card;
    // Centrée par `translate` : la mise en page la donne à sa gauche.
    return w ? { left: left - w / 2, right: left + w / 2, bottom: top + h_ } : null;
  }

  /** Un bonhomme passe derrière : elle s'efface le temps qu'il y est. */
  veil(on: boolean): void {
    this.card.classList.toggle("under", on);
  }

  /** La partie est finie : plus de carte, plus de rappel. */
  close(): void {
    this.gone = true;
    this.card.classList.add("gone");
    this.shownFor = "";
    this.bubble.hidden = true;
  }

  /** `x`, `y` : où est ma tête sur l'écran. */
  update(rs: RenderState, me: RenderFighter | undefined, env: Env, now: number, x: number, y: number): void {
    const c = this.controls;
    if (c.side !== this.side || c.cap("hit") !== this.pad) this.refresh();
    if (!this.gone) {
      let left = 0;
      for (const r of this.rows) {
        const done = (c.used & r.bit) !== 0;
        r.row.classList.toggle("done", done);
        if (!done) left++;
      }
      const age = now - this.started;
      if (!me || advicePref.get() === "non" || age > (knowsHow() ? 6000 : 22_000) || (!left && age > 2500)) {
        this.gone = true;
        this.card.classList.add("gone");
      }
    }
    if (!me) return;
    this.watch(me, now);
    const hint = this.quiet || me.act === Act.Dead || me.act === Act.Stun || me.act === Act.Attack || me.stop > 0 || me.lives <= 0 ? "" : this.pick(rs, me, env, now);
    if (hint !== this.shownFor) {
      this.shownFor = hint;
      this.bubble.hidden = !hint;
      if (hint) this.bubble.replaceChildren(...hint.split("|").map((p) => (p.startsWith("*") ? key(c.cap(p.slice(1) as Action)) : p)));
    }
    if (!hint) return;
    // Entier à l'écran, même quand on longe le bord.
    const half = 74 + hint.length * 3;
    const wide = this.bubble.parentElement?.clientWidth ?? 1e4;
    this.bubble.style.transform = `translate(-50%, -100%) translate(${Math.max(half, Math.min(wide - half, x)).toFixed(1)}px, ${Math.max(46, y).toFixed(1)}px)`;
  }

  /** Ce qu'il vient de réussir. */
  private watch(f: RenderFighter, now: number): void {
    if (Math.abs(f.vx) > 200 && f.act === Act.Free) this.known.learn("move");
    if (f.act === Act.Attack && this.act !== Act.Attack) this.known.learn(f.actDir ? "up" : "hit");
    if (!f.ground && f.vy < -500 && f.act === Act.Free && this.jumps === 1) this.known.learn("jump");
    if (f.jumps < this.jumps) this.known.learn("air");
    if (f.act !== Act.Hang && this.act === Act.Hang && f.vy < 0) this.known.learn("hang");
    if (f.item && !this.item) {
      this.known.learn("take");
      this.itemSince = now;
    }
    if (!f.item && this.item && f.cd > 0) this.known.learn("toss");
    this.item = f.item;
    this.act = f.act;
    this.jumps = f.jumps;
  }

  /** Le rappel utile maintenant, s'il y en a un : « * » devant une touche, « | » entre les morceaux. */
  private pick(rs: RenderState, f: RenderFighter, env: Env, now: number): string {
    if (f.act === Act.Hang) return this.known.needs("hang") ? "*up| remonte" : "";
    if (!f.ground && f.vy > 150 && f.jumps > 0 && this.known.needs("air") && !env.solids.some((s) => f.x > s.x - 10 && f.x < s.x + s.w + 10 && s.y > f.y - 4)) return "*up| ressaute";
    if (!f.item && this.known.needs("take") && rs.items.some((i) => i.kind < HEAVY && Math.abs(i.x - f.x) < 44 && Math.abs(i.y - f.y) < 60)) return "*hit| ramasse";
    if (f.item && this.known.needs("toss") && now - this.itemSince < 4200) {
      if (THROWN[f.item]) return "*hit| lance";
      if (f.item === Item.Arc) return "*hit| tiens, puis lâche";
      if (f.item === Item.Canon) return "*hit| tire";
      return "*hit| frappe  |*use| lance";
    }
    for (const o of rs.fighters) {
      if (o.slot === f.slot || o.act === Act.Dead || o.lives <= 0) continue;
      const [dx, dy] = [Math.abs(o.x - f.x), o.y - f.y];
      if (dx < 110 && Math.abs(dy) < 60 && this.known.needs("hit")) return "*hit| frappe";
      if (dx < 60 && dy < -80 && dy > -230 && !this.known.needs("hit") && this.known.needs("up")) return "*up| + |*hit| frappe en haut";
    }
    if (this.known.needs("move") && now - this.started > 900) return "*left|*right| bouge";
    return "";
  }
}
