import { BONUS, DEALS, JourDePaie, MAIL, MALUS } from "@tripot/shared";

/*
 * Le dessin et le montant de chaque carte. Petits dessins à plat tracés à la main, trois tons : l'encre, la
 * couleur du paquet, le papier. Une carte se reconnaît à son dessin avant d'être lue.
 */

/** Un tracé : ton (e encre, c couleur, p papier ; majuscule : trait au lieu d'un aplat), puis le chemin. */
type Stroke = [tone: "e" | "c" | "p" | "E" | "C" | "P", d: string];

const o = (x: number, y: number, r: number, q = r) => `M${x - r} ${y}a${r} ${q} 0 1 0 ${r * 2} 0a${r} ${q} 0 1 0 ${-r * 2} 0Z`;
const b = (x: number, y: number, w: number, h: number, r = 4) => `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}Z`;

const ART = {
  ampoule: [["c", "M50 14a26 26 0 0 0-14 48c3 3 4 6 4 10h20c0-4 1-7 4-10a26 26 0 0 0-14-48Z"], ["e", b(40, 75, 20, 5, 2)], ["e", b(43, 83, 14, 5, 2)], ["P", "M43 46l7 8 7-8M50 54v16"]],
  wifi: [["C", "M20 42a44 44 0 0 1 60 0M31 55a28 28 0 0 1 38 0"], ["E", "M41 67a13 13 0 0 1 18 0"], ["e", o(50, 78, 5)]],
  maison: [["c", "M50 16L14 48h9v36h54V48h9Z"], ["e", b(42, 58, 16, 26, 2)], ["p", b(28, 54, 10, 10, 1)], ["p", b(62, 54, 10, 10, 1)]],
  bouclier: [["c", "M50 13l31 10v24c0 20-13 33-31 41-18-8-31-21-31-41V23Z"], ["P", "M36 49l10 11 19-21"]],
  robinet: [["e", "M14 38h40c14 0 22 8 22 22v6H60v-5c0-4-2-7-7-7H14Z"], ["c", b(32, 18, 24, 7, 3)], ["e", b(41, 22, 6, 18, 1)], ["c", "M68 72c5 7 8 10 8 14a8 8 0 0 1-16 0c0-4 3-7 8-14Z"]],
  poubelle: [["c", "M25 32h50l-5 54H30Z"], ["e", b(20, 24, 60, 8, 3)], ["e", b(41, 15, 18, 9, 3)], ["P", "M41 44l2 32M50 44v32M59 44l-2 32"]],
  telephone: [["e", b(29, 11, 42, 78, 8)], ["c", b(34, 20, 32, 54, 2)], ["p", o(50, 81, 3)], ["P", "M42 38h16M42 48h16M42 58h9"]],
  gamelle: [["c", "M18 56h64l-8 26H26Z"], ["e", "M24 56c2-14 14-20 26-20s24 6 26 20Z"], ["p", o(39, 48, 3)], ["p", o(52, 44, 3)], ["p", o(63, 50, 3)]],
  barbecue: [["e", "M18 46h64c0 20-14 30-32 30S18 66 18 46Z"], ["E", "M36 74l-9 16M64 74l9 16"], ["c", "M38 40c-6-10 6-12 2-24 10 6 12 14 8 24ZM56 40c-5-8 4-10 2-19 8 5 9 12 6 19Z"]],
  voiture: [["c", "M12 62V52l12-4 9-17h32l12 17 11 5v9Z"], ["p", "M37 36h12v11H31ZM54 36h9l8 11H54Z"], ["e", o(30, 65, 9)], ["e", o(71, 65, 9)], ["p", o(30, 65, 3)], ["p", o(71, 65, 3)]],
  poele: [["e", o(40, 54, 28)], ["c", o(40, 54, 21)], ["E", "M66 42l24-13"], ["p", o(38, 55, 11)], ["c", o(38, 55, 5)]],
  plante: [["e", "M30 62h40l-6 26H36Z"], ["C", "M50 62V34"], ["c", "M50 46C32 46 26 34 26 22c16 0 24 8 24 24ZM50 38c0-14 8-22 24-22 0 14-8 22-24 22Z"]],
  pizza: [["c", "M50 88L18 26c20-12 44-12 64 0Z"], ["e", "M18 26c20-12 44-12 64 0l-4 8c-18-9-38-9-56 0Z"], ["p", o(43, 46, 6)], ["p", o(60, 48, 5)], ["p", o(50, 65, 5)]],
  lit: [["e", "M12 26h7v30h69v24h-7V70H19v10h-7Z"], ["c", b(36, 40, 52, 17, 6)], ["p", b(22, 42, 16, 13, 5)]],
  ticket: [["c", "M14 32h72v12a7 7 0 0 0 0 14v12H14V58a7 7 0 0 0 0-14Z"], ["P", "M62 34v6M62 47v6M62 60v6"], ["e", "M36 39l4 8 9 1-6 6 2 9-9-4-8 4 1-9-6-6 9-1Z"]],
  haltere: [["e", b(28, 46, 44, 8, 2)], ["c", b(20, 30, 11, 40, 4)], ["c", b(69, 30, 11, 40, 4)], ["e", b(11, 38, 8, 24, 3)], ["e", b(81, 38, 8, 24, 3)]],
  parking: [["c", b(24, 12, 52, 52, 8)], ["e", b(46, 64, 8, 26, 2)], ["P", "M42 53V25h11a9 9 0 0 1 0 18H42"]],
  vitesse: [["c", "M12 68a38 38 0 1 1 76 0Z"], ["E", "M50 66l19-24"], ["e", o(50, 67, 6)], ["P", "M23 62h6M30 41l4 4M50 32v6M77 62h-6"]],
  musique: [["e", o(32, 74, 12, 9)], ["e", o(70, 66, 12, 9)], ["E", "M42 73V26l38-9v48"], ["c", "M42 26l38-9v13l-38 9Z"]],
  feu: [["e", b(33, 10, 34, 74, 10)], ["c", o(50, 27, 9)], ["p", o(50, 47, 9)], ["p", o(50, 67, 9)], ["e", b(46, 84, 8, 8, 1)]],
  livre: [["c", "M14 24c14-5 26-3 36 5v55c-10-8-22-10-36-5ZM86 24c-14-5-26-3-36 5v55c10-8 22-10 36-5Z"], ["P", "M23 38c7-1 13 0 19 3M23 51c7-1 13 0 19 3M77 38c-7-1-13 0-19 3M77 51c-7-1-13 0-19 3"], ["E", "M50 29v55"]],
  gateau: [["c", b(18, 50, 64, 34, 6)], ["p", "M18 56c8 12 12-2 21 4s12 4 21-2 13 6 22-2v-6H18Z"], ["e", b(47, 28, 6, 22, 1)], ["c", "M50 10c6 8 6 14 0 16-6-2-6-8 0-16Z"], ["e", b(12, 84, 76, 5, 2)]],
  soin: [["c", b(18, 18, 64, 64, 14)], ["p", "M42 30h16v12h12v16H58v12H42V58H30V42h12Z"]],
  billet: [["c", b(10, 28, 80, 44, 5)], ["P", b(17, 35, 66, 30, 3)], ["p", o(50, 50, 11)], ["E", "M50 43v14M46 46h6M46 54h8"]],
  bocal: [["C", "M30 26h40v10c8 5 10 10 10 18v18c0 8-4 12-12 12H32c-8 0-12-4-12-12V54c0-8 2-13 10-18Z"], ["e", b(28, 16, 44, 10, 3)], ["c", o(38, 70, 8)], ["c", o(54, 72, 8)], ["c", o(66, 66, 7)], ["c", o(47, 59, 7)]],
  verre: [["c", "M26 18h48c0 24-8 36-24 36S26 42 26 18Z"], ["e", b(47, 54, 6, 26, 1)], ["e", b(32, 80, 36, 6, 3)], ["p", o(42, 32, 3)], ["p", o(55, 27, 3)], ["p", o(52, 41, 3)]],
  camion: [["c", b(10, 30, 50, 36, 4)], ["e", "M62 40h14l12 14v12H62Z"], ["p", "M67 45h7l7 9H67Z"], ["e", o(28, 69, 8)], ["e", o(72, 69, 8)], ["p", o(28, 69, 3)], ["p", o(72, 69, 3)]],
  ballon: [["c", o(50, 38, 24, 27)], ["e", "M46 65h8l3 7H43Z"], ["E", "M50 72c-8 8 8 10 0 20"], ["P", "M38 30c1-6 5-9 9-10"]],
  boules: [["c", o(32, 58, 20)], ["e", o(66, 50, 20)], ["P", "M20 50c8 8 16 8 24 0M54 42c8 8 16 8 24 0"], ["c", o(54, 82, 6)]],
  anneaux: [["C", o(36, 56, 20)], ["E", o(64, 56, 20)], ["c", "M36 34l-8-10 8-8 8 8Z"]],
  carton: [["c", "M14 36l36-14 36 14v38L50 88 14 74Z"], ["E", "M14 36l36 14 36-14M50 50v38"], ["p", "M30 29l36 14v10l-8-3v-4L24 32Z"]],
  train: [["c", b(24, 12, 52, 62, 12)], ["p", b(32, 22, 36, 20, 4)], ["e", o(36, 57, 5)], ["e", o(64, 57, 5)], ["E", "M34 76l-10 13M66 76l10 13M28 84h44"]],
  valise: [["E", "M38 32V20h24v12"], ["c", b(14, 32, 72, 48, 7)], ["e", b(28, 32, 6, 48, 0)], ["e", b(66, 32, 6, 48, 0)]],
  velo: [["E", o(26, 64, 16)], ["E", o(74, 64, 16)], ["C", "M26 64l14-26h24l10 26M40 38l12 26h-26M52 64l12-26"], ["E", "M33 34h12M62 30h10"]],
  pain: [["c", "M18 46c-10-22 14-30 32-30s42 8 32 30v36H18Z"], ["P", "M34 32l8 12M49 29l8 12M64 30l7 11"]],
  tasse: [["c", "M20 36h48v28c0 12-6 18-18 18H38c-12 0-18-6-18-18Z"], ["C", "M68 44c18-4 18 24 0 21"], ["E", "M34 28c-5-6 5-8 0-15M50 28c-5-6 5-8 0-15"]],
  vinyle: [["e", o(50, 50, 38)], ["P", "M50 22a28 28 0 0 1 28 28M50 78a28 28 0 0 1-28-28"], ["c", o(50, 50, 14)], ["p", o(50, 50, 3)]],
  raquette: [["c", o(42, 40, 27)], ["e", "M54 58l10-7 22 28-9 8Z"], ["p", o(76, 28, 8)], ["E", o(76, 28, 8)]],
  trottinette: [["E", "M30 18h12l20 52M20 74h46"], ["e", o(20, 78, 9)], ["e", o(74, 78, 9)], ["c", b(24, 66, 40, 8, 3)], ["p", o(20, 78, 3)], ["p", o(74, 78, 3)]],
  canape: [["c", b(22, 26, 56, 34, 9)], ["e", "M10 48a8 8 0 0 1 16 0v10h48V48a8 8 0 0 1 16 0v26H10Z"], ["e", b(18, 74, 7, 10, 1)], ["e", b(75, 74, 7, 10, 1)]],
  montre: [["e", b(37, 8, 26, 84, 6)], ["c", o(50, 50, 25)], ["p", o(50, 50, 18)], ["E", "M50 38v12l9 6"]],
  oeuf: [["c", "M12 58c8 24 68 24 76 0Z"], ["p", "M50 18c14 0 22 20 22 32 0 5-1 8-2 10H30c-1-2-2-5-2-10 0-12 8-32 22-32Z"], ["E", "M12 58h76M24 66l12 8M44 66l12 10M64 66l10 6"]],
  lapin: [["c", "M36 44C22 14 34 6 40 14c5 7 6 18 6 26h8c0-8 1-19 6-26 6-8 18 0 4 30 9 5 12 12 12 20 0 16-12 24-26 24S24 80 24 64c0-8 3-15 12-20Z"], ["e", o(41, 60, 4)], ["e", o(59, 60, 4)], ["E", "M50 68v5M43 76c3 4 11 4 14 0"]],
  timbre: [["c", b(20, 14, 60, 72, 3)], ["p", b(28, 22, 44, 56, 1)], ["e", "M32 74l14-24 10 14 5-7 7 17Z"], ["c", o(60, 36, 7)]],
  assiette: [["p", o(50, 52, 34)], ["E", o(50, 52, 34)], ["c", o(50, 52, 22)], ["E", "M42 48c5-5 11-5 16 0M42 58c5-5 11-5 16 0"]],
  lave: [["e", "M34 78h32l6 12H28Z"], ["c", "M40 12h20l10 66H30Z"], ["p", o(50, 62, 9)], ["p", o(46, 42, 6)], ["p", o(54, 27, 4)], ["e", b(40, 8, 20, 6, 2)]],
  poisson: [["c", "M12 50c14-24 42-26 58-6l16-14v40L70 56c-16 20-44 18-58-6Z"], ["p", o(30, 46, 6)], ["e", o(30, 46, 3)], ["P", "M46 38c6 7 6 17 0 24"]],
  lunettes: [["E", "M12 40h76"], ["e", o(30, 50, 18)], ["e", o(70, 50, 18)], ["c", o(30, 50, 12)], ["c", o(70, 50, 12)], ["P", "M23 47l7-6M63 47l7-6"]],
  casque: [["e", b(16, 32, 68, 38, 12)], ["c", b(24, 40, 52, 22, 8)], ["E", "M24 32c4-18 48-18 52 0"], ["P", "M32 50h12M56 50h12"]],
  outil: [["c", "M62 14a20 20 0 0 0-18 28L16 70c-6 8 6 20 14 14l28-28a20 20 0 0 0 26-25L72 43l-13-2-2-13L69 16c-2-1-5-2-7-2Z"], ["p", o(26, 74, 4)]],
  guitare: [["c", "M48 42c-8-6-18 0-16 10-14 0-20 12-14 24 8 14 26 14 34 2 4-6 2-10 6-14 6-6 2-16-10-22Z"], ["E", "M44 58l36-40"], ["e", "M76 12l12 8-6 8-10-8Z"], ["e", o(38, 64, 6)]],
  rouleau: [["p", "M34 24h36v44c0 8 4 12 10 14H46c-8 0-12-6-12-14Z"], ["E", "M34 24h36v44c0 8 4 12 10 14H46c-8 0-12-6-12-14Z"], ["c", o(34, 38, 16, 18)], ["e", o(34, 38, 6, 7)]],
  reveil: [["e", "M20 32a13 13 0 0 1 20-14ZM80 32a13 13 0 0 0-20-14Z"], ["c", o(50, 54, 31)], ["p", o(50, 54, 23)], ["E", "M50 40v14l10 7M29 80l-7 9M71 80l7 9"]],
  lavelinge: [["c", b(20, 12, 60, 76, 6)], ["p", b(27, 19, 22, 8, 2)], ["e", o(68, 23, 4)], ["e", o(50, 56, 22)], ["p", "M32 58c6-6 12 4 18-1s12-4 18 1a18 18 0 0 1-36 0Z"]],
  thermometre: [["E", "M58 58V22a9 9 0 0 0-18 0v36a16 16 0 1 0 18 0Z"], ["c", o(49, 71, 11)], ["C", "M49 68V36"], ["E", "M68 26h12M68 38h8M68 50h12"]],
  cle: [["C", o(32, 38, 17)], ["E", "M45 50l36 32M66 69l9-9M75 77l8-8"]],
  frigo: [["c", b(26, 8, 48, 82, 7)], ["P", "M26 38h48"], ["E", "M35 20v10M35 48v18"]],
  roue: [["e", o(50, 50, 38)], ["c", o(50, 50, 23)], ["p", o(50, 50, 6)], ["P", "M50 32v8M50 60v8M32 50h8M60 50h8"]],
  soleil: [["c", o(50, 50, 20)], ["C", "M50 10v12M50 78v12M10 50h12M78 50h12M22 22l8 8M70 70l8 8M22 78l8-8M70 30l8-8"], ["e", o(43, 47, 3)], ["e", o(57, 47, 3)], ["E", "M42 56c4 5 12 5 16 0"]],
  cadenas: [["E", "M32 46V32a18 18 0 0 1 36 0v14"], ["c", b(22, 44, 56, 42, 7)], ["e", o(50, 60, 6)], ["e", b(47, 62, 6, 14, 2)]],
  imprimante: [["p", b(30, 10, 40, 30, 2)], ["E", b(30, 10, 40, 30, 2)], ["c", b(14, 36, 72, 34, 6)], ["p", b(28, 58, 44, 30, 2)], ["E", b(28, 58, 44, 30, 2)], ["e", o(74, 47, 4)]],
  cadeau: [["c", b(18, 42, 64, 44, 4)], ["e", b(13, 32, 74, 13, 3)], ["p", b(45, 32, 10, 54, 0)], ["C", "M50 32c-20 0-22-18-10-18 8 0 10 18 10 18s2-18 10-18c12 0 10 18-10 18"]],
  chat: [["c", "M20 18l16 12c9-3 19-3 28 0l16-12v36c0 20-14 32-30 32S20 74 20 54Z"], ["e", o(38, 50, 5)], ["e", o(62, 50, 5)], ["E", "M50 60v5M42 70c4 4 12 4 16 0M10 56l14 3M90 56l-14 3"]],
  bougie: [["c", b(38, 42, 24, 44, 4)], ["E", "M50 42v-8"], ["e", "M50 10c9 11 9 20 0 24-9-4-9-13 0-24Z"], ["e", b(26, 84, 48, 6, 3)]],
  dent: [["p", "M50 24c10-10 32-8 30 14-1 14-8 18-10 34-2 18-12 16-14 0-1-8-3-12-6-12s-5 4-6 12c-2 16-12 18-14 0-2-16-9-20-10-34-2-22 20-24 30-14Z"], ["E", "M50 24c10-10 32-8 30 14-1 14-8 18-10 34-2 18-12 16-14 0-1-8-3-12-6-12s-5 4-6 12c-2 16-12 18-14 0-2-16-9-20-10-34-2-22 20-24 30-14Z"], ["c", o(64, 38, 6)]],
  papier: [["p", "M24 10h38l16 16v64H24Z"], ["E", "M24 10h38l16 16v64H24Z"], ["E", "M34 34h30M34 46h30M34 58h18"], ["c", o(62, 72, 12)], ["P", "M56 72l5 5 8-10"]],
  de: [["c", b(16, 16, 68, 68, 14)], ["p", o(33, 33, 6)], ["p", o(67, 33, 6)], ["p", o(50, 50, 6)], ["p", o(33, 67, 6)], ["p", o(67, 67, 6)]],
} satisfies Record<string, Stroke[]>;
export type Art = keyof typeof ART;

/** Dans l'ordre du pack : un dessin par carte. */
const MAIL_ART: Art[] = ["ampoule", "wifi", "maison", "bouclier", "robinet", "poubelle", "telephone", "gamelle", "barbecue", "voiture", "poele", "plante", "pizza", "lit", "ticket", "haltere", "parking", "vitesse", "musique", "poubelle", "feu", "livre", "gateau", "soin", "papier", "bocal", "ticket", "billet", "ticket", "verre", "camion", "verre", "ballon", "boules", "anneaux", "carton", "train", "voiture", "valise"];
const DEAL_ART: Art[] = ["velo", "pain", "tasse", "vinyle", "raquette", "trottinette", "canape", "montre", "oeuf", "lapin", "barbecue", "timbre", "assiette", "lave", "poisson", "casque", "outil", "guitare", "rouleau", "pizza"];
const MALUS_ART: Art[] = ["reveil", "lavelinge", "thermometre", "cle", "frigo", "telephone", "roue", "outil", "verre", "soleil", "cadenas", "carton", "thermometre", "ballon", "poubelle", "imprimante", "tasse", "lunettes", "voiture", "camion", "cadeau", "chat", "assiette", "bougie", "dent"];
const BONUS_ART: Art[] = ["billet", "canape", "cadeau", "verre", "ticket", "soleil", "bouclier", "chat", "assiette", "billet", "gateau", "papier", "billet", "bocal", "de"];

export interface CardFace {
  art: Art;
  /** Sorte de courrier : facture, publicité… */
  sort?: string;
  /** Somme en grand, avec son signe, et ce qu'elle veut dire. */
  amount?: { text: string; good: boolean; note: string };
  /** La somme dit déjà tout l'effet : la phrase la répéterait. */
  plain?: boolean;
}

const SORT: Record<(typeof MAIL)[number]["type"], string> = { facture: "Facture", pub: "Publicité", amende: "Amende", cadeau: "Bonne nouvelle", demande_argent: "On vous demande", deplacement: "En route" };

const signed = (n: number): string => `${n > 0 ? "+" : "−"}${JourDePaie.money(Math.abs(n))}`;

/** Ce qu'une carte montre en plus de son texte. Un mini-jeu, tiré du même paquet, n'a qu'un dé. */
export function faceOf(deck: JourDePaie.Deck, title: string): CardFace {
  if (deck === "courrier") {
    const i = MAIL.findIndex((c) => c.titre === title);
    const c = MAIL[i];
    if (!c) return { art: "papier" };
    // Le beau-frère laisse le choix : 50 ou 200, la phrase le dit.
    const n = c.titre === "Beau-frère en difficulté" ? 0 : c.effet.montant;
    return { art: MAIL_ART[i]!, sort: SORT[c.type], ...(n ? { amount: { text: signed(n), good: n > 0, note: c.type === "facture" ? "le jour de paye" : "tout de suite" }, plain: !c.effet.notes } : {}) };
  }
  if (deck === "affaires") {
    const i = DEALS.findIndex((c) => c.titre === title);
    const c = DEALS[i];
    return c ? { art: DEAL_ART[i]!, amount: { text: JourDePaie.money(c.prix_achat), good: true, note: `à l'achat, revente ${JourDePaie.money(c.prix_revente)}` } } : { art: "ticket" };
  }
  const pile = deck === "malus" ? MALUS : BONUS;
  const i = pile.findIndex((c) => c.titre === title);
  const c = pile[i];
  if (!c) return { art: "de" };
  const f = c.effet;
  if (f.pret_banque) return { art: BONUS_ART[i]!, amount: { text: signed(f.pret_banque), good: true, note: "prêtés, sans intérêt" } };
  const each = f.prendre_aux_autres ?? -(f.donner_aux_autres ?? 0);
  const n = f.montant || each;
  return { art: (deck === "malus" ? MALUS_ART : BONUS_ART)[i]!, ...(n ? { amount: { text: signed(n), good: n > 0, note: f.montant ? "tout de suite" : "par autre joueur" }, plain: Object.values(f).filter(Boolean).length === 1 && !!f.montant } : {}) };
}

/** Le dessin, prêt à poser dans une carte ; ses couleurs viennent de la feuille de style. */
export function drawing(art: Art): SVGSVGElement {
  const make = (name: string, attrs: Record<string, string>) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };
  const svg = make("svg", { viewBox: "0 0 100 100", class: "card-art", "aria-hidden": "true" }) as SVGSVGElement;
  for (const [tone, d] of ART[art] as Stroke[]) svg.append(make("path", { d, class: `${tone === tone.toUpperCase() ? "line" : "fill"} ${tone.toLowerCase()}` }));
  return svg;
}

export const ART_NAMES = Object.keys(ART) as Art[];
export const ART_COUNTS = { courrier: MAIL_ART.length, affaires: DEAL_ART.length, malus: MALUS_ART.length, bonus: BONUS_ART.length };
