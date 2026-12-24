import { Look, PLATFORM, Prize, ROOMS_OF, Team, openBox, outsideOf, roomOf, type ActorPose, type Exit, type MapDef, type PlanRoom, type Scene } from "@tripot/shared/theheist";

/*
 * Le plan du lieu, simplifié : les pièces et leur nom, les gros murs, les sorties, et un point pour soi. Un objet y est dans une pièce, hachurée en
 * entier : où dedans, on va le voir. Ni trajet, ni meuble, ni passage secret : ceux-là se découvrent. Il ne dit jamais où est l'adversaire. Le fond se
 * dessine une fois par lieu.
 */
const WIDE = 600;
const PAD = 14;
const FONT = "'Bricolage Grotesque Variable', sans-serif";
/** Mon point bouge par demi-mètres, et tourne par seizièmes de tour : le plan ne se redessine pas à chaque image. */
export const NEAR = 0.5;
const TURNS = 16;

type Box = PlanRoom["box"];
const rough = (v: number): number => Math.round(v / NEAR) * NEAR;
/** Ce qui est fermé pour cette partie reste dessiné, éteint et sans nom. */
const CLOSED = "#1f1726";

/** Le mot écrit au-dessus d'une sortie. */
export const wordOf = (e: Exit): string => /[A-ZÉ]{3,}/.exec(e.name)?.[0] ?? "";

export class Plan {
  readonly el = document.createElement("canvas");
  private readonly back = document.createElement("canvas");
  private def: MapDef | null = null;
  private k = 1;
  private drawn = "";
  private street = false;

  constructor() {
    this.el.className = "heist-plan";
  }

  /** Ce que montre le plan : le lieu, ou toute la rue autour. */
  private view: Box = [0, 0, 1, 1];
  private readonly x = (v: number): number => PAD + (v - this.view[0]) * this.k;
  private readonly y = (v: number): number => PAD + (this.view[3] - v) * this.k;

  private build(def: MapDef, street: boolean): void {
    this.def = def;
    this.street = street;
    this.view = street ? def.out : [0, 0, def.w, def.d];
    this.k = (WIDE - PAD * 2) / (this.view[2] - this.view[0]);
    const high = Math.round((this.view[3] - this.view[1]) * this.k + PAD * 2);
    for (const c of [this.el, this.back]) (c.width = WIDE * 2), (c.height = high * 2);
    this.el.style.aspectRatio = `${WIDE} / ${high}`;
    // La rue le rend plus haut que large : la feuille de style s'y règle.
    this.el.style.setProperty("--tall", (high / WIDE).toFixed(3));
    const g = this.back.getContext("2d")!;
    g.setTransform(2, 0, 0, 2, 0, 0);
    if (street) this.around(g, def);
    ROOMS_OF[def.id].forEach((r, i) => {
      this.room(g, r.box, CLOSED);
      const box = openBox(r, def.small);
      if (box) this.room(g, box, i % 2 ? "#3a2d45" : "#44364f");
    });
    // Les gros murs seuls : leurs trous disent où l'on passe.
    const floor = def.id === "metro" ? PLATFORM : 0;
    g.fillStyle = "#a596ab";
    for (const s of def.solids) {
      // Une devanture compte en entier, même basse : la boutique se lit fermée.
      const front = s.look === "boutique";
      if (outsideOf(def, s) || s.ramp || s.clear || s.z0 > floor + 0.3 || Math.min(s.hw, s.hd) > 0.35 || (!front && (s.z1 < floor + 2.5 || Math.max(s.hw, s.hd) < 0.5))) continue;
      g.fillRect(this.x(s.x - s.hw), this.y(s.y + s.hd), Math.max(2, s.hw * 2 * this.k), Math.max(2, s.hd * 2 * this.k));
    }
    g.strokeStyle = "#a596ab";
    g.lineWidth = 4;
    g.strokeRect(this.x(0.3), this.y(def.d - 0.3), (def.w - 0.6) * this.k, (def.d - 0.6) * this.k);
    this.drawn = "";
  }

  /** La rue, les immeubles d'en face, et le fourgon. */
  private around(g: CanvasRenderingContext2D, def: MapDef): void {
    this.room(g, def.out, "#2b2f3a");
    for (const s of def.solids) {
      if (!outsideOf(def, s) || s.look === "trottoir") continue;
      this.room(g, [s.x - s.hw, s.y - s.hd, s.x + s.hw, s.y + s.hd], s.look === "immeuble" ? "#17131c" : s.look === "fourgon" ? "#8a8f98" : "#4a3f4c");
    }
  }

  private room(g: CanvasRenderingContext2D, [x0, y0, x1, y1]: Box, fill: string): void {
    g.fillStyle = fill;
    g.fillRect(this.x(x0), this.y(y1), (x1 - x0) * this.k, (y1 - y0) * this.k);
  }

  /** Un nom de pièce : en long dans une pièce étroite, réduit s'il le faut. */
  private title(g: CanvasRenderingContext2D, name: string, box: Box, here: boolean): void {
    const [x0, y0, x1, y1] = box;
    const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
    const [w, h] = [(x1 - x0) * this.k, (y1 - y0) * this.k];
    const px = here ? 16 : 14;
    g.font = `${here ? 800 : 600} ${px}px ${FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = here ? "#fff" : "#cbbfd2";
    const tall = g.measureText(name).width > w - 6 && h > w;
    g.save();
    g.translate(this.x(x), this.y(y));
    if (tall) g.rotate(-Math.PI / 2);
    // Sur les hachures, un liseré sombre garde le mot lisible.
    g.lineWidth = 4;
    g.lineJoin = "round";
    g.strokeStyle = "rgb(24 16 30 / 0.85)";
    g.strokeText(name, 0, 0.5);
    g.fillText(name, 0, 0.5);
    g.restore();
  }

  /** Un mot centré sur ce point, gardé dans le cadre, sur un fond qui le détache. */
  private word(g: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, px: number, weight: number): void {
    g.font = `${weight} ${px}px ${FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    const half = g.measureText(text).width / 2;
    const cx = Math.max(half + 8, Math.min(WIDE - half - 8, this.x(x)));
    const high = this.back.height / 2;
    const cy = Math.max(px, Math.min(high - px, this.y(y)));
    g.fillStyle = "rgb(24 16 30 / 0.82)";
    g.fillRect(cx - half - 4, cy - px * 0.72, half * 2 + 8, px * 1.44);
    g.fillStyle = color;
    g.fillText(text, cx, cy + 0.5);
  }

  /** Une pièce hachurée d'un bord à l'autre : c'est dedans, à chacun de chercher où. `sure` : on sait que c'est celle-là. */
  private hatch(g: CanvasRenderingContext2D, box: Box | null, rgb: string, sure = false): void {
    if (!box) return;
    const [x0, y0, x1, y1] = box;
    const [left, top, w, h] = [this.x(x0), this.y(y1), (x1 - x0) * this.k, (y1 - y0) * this.k];
    g.save();
    g.beginPath();
    g.rect(left, top, w, h);
    g.clip();
    g.fillStyle = `rgb(${rgb} / ${sure ? 0.3 : 0.12})`;
    g.fillRect(left, top, w, h);
    g.strokeStyle = `rgb(${rgb} / 0.55)`;
    g.lineWidth = 2.5;
    g.beginPath();
    for (let q = -h; q < w; q += 10) g.moveTo(left + q, top + h), g.lineTo(left + q + h, top);
    g.stroke();
    g.restore();
    g.strokeStyle = `rgb(${rgb} / 0.9)`;
    g.lineWidth = 2;
    g.strokeRect(left + 1, top + 1, w - 2, h - 2);
  }

  /** Une porte par où l'on entre : une flèche vers le dedans. */
  private arrow(g: CanvasRenderingContext2D, x: number, y: number, dir: number): void {
    g.save();
    g.translate(this.x(x), this.y(y));
    g.rotate(-dir);
    g.beginPath();
    g.moveTo(9, 0);
    g.lineTo(-6, 8);
    g.lineTo(-6, -8);
    g.closePath();
    g.lineWidth = 3;
    g.strokeStyle = "#1c1522";
    g.stroke();
    g.fillStyle = "#ffb58f";
    g.fill();
    g.restore();
  }

  /** Moi : un petit point clair, et un trait court vers où je regarde. */
  private dot(g: CanvasRenderingContext2D, me: ActorPose, x: number, y: number, turn: number): void {
    const a = (turn / TURNS) * 2 * Math.PI;
    const [cx, cy] = [this.x(x), this.y(y)];
    g.lineCap = "round";
    for (const [color, wide, r] of [["rgb(24 16 30 / 0.9)", 4.5, 5], [me.team === Team.Thief ? "#ffd9c4" : "#d8e8fb", 2, 3.6]] as const) {
      g.strokeStyle = g.fillStyle = color;
      g.lineWidth = wide;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + Math.cos(a) * 10, cy - Math.sin(a) * 10);
      g.stroke();
      g.beginPath();
      g.arc(cx, cy, r, 0, 7);
      g.fill();
    }
  }

  /** `me` : moi, et `yaw` où je regarde. Des autres, rien n'est lu ici. Ne redessine que ce qui a changé. */
  draw(s: Scene, me: ActorPose, yaw = me.face): void {
    // Un voleur qui n'est pas encore entré voit la rue et les portes ; ensuite, le lieu seul, en plus grand.
    const street = me.team === Team.Thief && (me.x < 0 || me.y < 0 || me.x > s.map.w || me.y > s.map.d);
    if (this.def !== s.map || this.street !== street) this.build(s.map, street);
    const [mx, my] = [rough(me.x), rough(me.y)];
    const turn = ((Math.round((yaw / (2 * Math.PI)) * TURNS) % TURNS) + TURNS) % TURNS;
    const rooms = ROOMS_OF[s.map.id];
    const box = (i: number): Box | null => (rooms[i] ? openBox(rooms[i]!, s.map.small) : null);
    const here = roomOf(s.map.id, me.x, me.y);
    // L'objet : les pièces où il peut être, celle où l'on sait qu'il est, ou celle où il est tombé, que tout le monde a apprise. Une vitrine vue vide s'efface.
    // Porté par qui, et où : le plan ne le sait pas.
    const inRooms = (look: number): Set<number> => new Set(s.prizes.filter((p) => p.st === Prize.Home && p.look === look).map((p) => roomOf(s.map.id, s.map.pool[p.at]!.x, s.map.pool[p.at]!.y)));
    const [maybe, full] = [inRooms(Look.Unknown), inRooms(Look.Full)];
    const fell = new Set(s.prizes.filter((p) => p.st === Prize.Ground).map((p) => roomOf(s.map.id, p.x, p.y)));
    const key = [[...maybe], "|", [...full], "|", [...fell], "|", s.exit, mx, my, turn, here, me.team].join();
    if (key === this.drawn) return;
    this.drawn = key;
    const g = this.el.getContext("2d")!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.el.width, this.el.height);
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.drawImage(this.back, 0, 0, WIDE, this.back.height / 2);
    for (const i of maybe) if (!full.has(i)) this.hatch(g, box(i), "255 190 77");
    for (const i of full) if (!fell.has(i)) this.hatch(g, box(i), "255 222 140", true);
    for (const i of fell) this.hatch(g, box(i), "255 143 107");
    rooms.forEach((r, i) => box(i) && this.title(g, r.name, box(i)!, i === here));
    s.map.exits.forEach((e, i) => {
      const open = i === s.exit;
      // Contre son mur : le nom de la pièce garde le milieu.
      const up = e.z > (s.map.id === "metro" ? PLATFORM : 0) + 2 ? ", EN HAUT" : "";
      this.word(g, `SORTIE ${wordOf(e)}${up}`, e.x + Math.cos(e.dir) * 3.6, e.y + Math.sin(e.dir) * 0.4, open ? "#ffe2a8" : "#a89bae", open ? 15 : 12, open ? 800 : 600);
    });
    if (street) for (const e of s.map.entries) this.arrow(g, e.x, e.y, e.dir ?? 0);
    this.dot(g, me, mx, my, turn);
  }
}
