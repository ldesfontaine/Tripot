import { deflateSync } from "node:zlib";
import { getGame, type ActionInput, type BrHost } from "@tripot/shared";
import { splitCopy, toText } from "@tripot/shared/carry";
import { describe, expect, it } from "vitest";
import { NAMES, browser, hosted, open, table, tick } from "./carry-kit.js";
import type { Session } from "./lobby.js";

/* L'arbitre des parties portées par un joueur, sans réseau : une salle, de faux joueurs, et le vrai moteur chez celui qui porte. */

describe("option du site", () => {
  it("éteinte, rien n'existe : ni ligne, ni demande, ni adresse envoyée", async () => {
    const t = await table(2, { enabled: false });
    const [ana, bob] = t.people as [Session, Session];
    expect(t.view()).toBeNull();
    for (const a of [{ t: "room.carrier", who: bob.id }, { t: "room.measure" }] as ActionInput[]) expect(t.act(ana, a)?.code).toBe("move_invalid");
    expect(t.act(bob, { t: "room.link", link: true, carry: true })?.code).toBe("move_invalid");
    t.carry.hear(bob, { t: "signal", to: ana.id, gen: 1, offer: "x" });
    await t.settle();
    expect(t.mail).toEqual([]);
    await t.start();
    await t.wait(500);
    expect(tick(t.room)).toBeGreaterThan(20);
  });

  it("allumée, le serveur porte tant qu'on ne demande rien, et personne ne reçoit d'adresse", async () => {
    const t = await table();
    expect(t.view()).toMatchObject({ by: "", chosen: "", asked: false, hands: [], pings: { "": { mean: 560, worst: 560 } } });
    expect(t.act(t.people[1]!, { t: "room.link", link: true, carry: true })?.code).toBe("move_invalid");
    await t.start();
    await t.wait(500);
    expect(t.view()!.by).toBe("");
    expect(tick(t.room)).toBeGreaterThan(20);
    expect(t.mail).toEqual([]);
  });

  it("éteinte en pleine partie : le serveur attend la dernière copie, puis reprend", async () => {
    const { t, b, by } = await hosted();
    b.run(3000);
    t.site.on = false;
    t.lobby.refresh(t.room);
    await t.settle();
    expect(t.view()).toBeNull();
    expect(t.carry.away(t.room)).toBe(true);
    b.send(b.stop(), { final: true });
    expect(t.carry.away(t.room)).toBe(false);
    expect(tick(t.room)).toBe(b.host.world.tick);
    void by;
  });
});

describe("choisir qui porte", () => {
  it("à la main par l'hôte : l'accord de chacun, la liaison, puis seulement la validation", async () => {
    const t = await table();
    const [ana, bob, cleo, dan] = t.people as [Session, Session, Session, Session];
    expect(t.act(bob, { t: "room.carrier", who: bob.id })?.code).toBe("not_host");
    expect(t.act(ana, { t: "room.carrier", who: "inconnu" })?.code).toBe("move_invalid");
    expect(t.act(ana, { t: "room.carrier", who: bob.id })).toBeNull();
    expect(t.view()!.trying).toEqual({ who: bob.id, waiting: t.people.map((p) => p.id) });
    for (const s of [ana, bob, cleo]) t.act(s, { t: "room.link", link: true, carry: s === bob });
    await t.settle();
    expect(t.view()).toMatchObject({ chosen: "", trying: { waiting: [dan.id] } });
    // L'adresse où apprendre la sienne ne part qu'à qui a dit oui.
    expect(t.mail.filter((m) => m.msg.t === "ice").map((m) => m.to)).toEqual([ana.id, bob.id, cleo.id]);
    t.act(dan, { t: "room.link", link: true, carry: false });
    await t.settle();
    expect(t.view()).toMatchObject({ chosen: "", trying: { waiting: [] } });
    t.report([ana, cleo, dan, bob]);
    await t.settle();
    expect(t.view()).toMatchObject({ chosen: bob.id, trying: null, by: "" });
    await t.start();
    expect(t.view()).toMatchObject({ by: bob.id, hands: ["Bob"], next: "", term: 1 });
    // Le serveur a créé la partie, puis l'a confiée : il n'en joue plus rien.
    const was = tick(t.room);
    await t.wait(500);
    expect(tick(t.room)).toBe(was);
    expect(open(t.trust(bob)!.copy).term).toBe(0);
  });

  it("un non, un silence ou une liaison qui ne passe pas : une phrase simple, et l'on reste au serveur", async () => {
    const t = await table();
    const [ana, bob, cleo] = t.people as [Session, Session, Session];
    t.act(ana, { t: "room.carrier", who: bob.id });
    t.act(cleo, { t: "room.link", link: false, carry: false });
    expect(t.view()).toMatchObject({ trying: null, chosen: "", note: "Cléo préfère rester sur le serveur. La partie reste sur le serveur." });
    t.act(ana, { t: "room.carrier", who: bob.id });
    expect(t.view()!.agreed[cleo.id]).toBeUndefined();
    await t.wait(121_000);
    expect(t.view()).toMatchObject({ trying: null, chosen: "" });
    expect(t.view()!.note).toMatch(/pas de réponse/);
    t.act(ana, { t: "room.carrier", who: bob.id });
    for (const s of t.people) t.act(s, { t: "room.link", link: true, carry: true });
    // Cléo et Bob ne se voient pas : chacun le dit.
    for (const s of t.people) t.carry.hear(s, { t: "links", term: 0, quiet: 0, to: t.people.filter((o) => o !== s && !(s === bob && o === cleo) && !(s === cleo && o === bob)).map((o) => [o.id, 20]) });
    await t.wait(16_000);
    expect(t.view()).toMatchObject({ trying: null, chosen: "", note: "La liaison directe ne passe pas entre Bob et Cléo. La partie reste sur le serveur." });
    await t.start();
    expect(t.view()!.by).toBe("");
  });

  it("au lancement, si quelqu'un n'est plus relié, la partie démarre au serveur et le dit", async () => {
    const t = await table();
    const [ana, bob, , dan] = t.people as [Session, Session, Session, Session];
    t.act(ana, { t: "room.carrier", who: bob.id });
    await t.agree();
    expect(t.view()!.chosen).toBe(bob.id);
    t.carry.hear(dan, { t: "links", term: 0, quiet: 0, to: [[ana.id, 20]] });
    await t.start();
    expect(t.view()).toMatchObject({ by: "", chosen: bob.id });
    expect(t.view()!.note).toMatch(/entre Bob et Dan.*démarre sur le serveur/);
  });

  it("les pings sont un conseil : moyen et pire du groupe, pour chaque choix", async () => {
    const t = await table();
    const [ana, bob, cleo, dan] = t.people as [Session, Session, Session, Session];
    t.act(ana, { t: "room.measure" });
    for (const s of t.people) t.act(s, { t: "room.link", link: true, carry: true });
    t.report(t.people, 0, (a, b) => (a === dan || b === dan ? 560 : 20));
    await t.settle();
    expect(t.view()!.pings).toEqual({ "": { mean: 560, worst: 560 }, [ana.id]: { mean: 200, worst: 560 }, [bob.id]: { mean: 200, worst: 560 }, [cleo.id]: { mean: 200, worst: 560 }, [dan.id]: { mean: 560, worst: 560 } });
    expect(t.view()).toMatchObject({ chosen: "", trying: null });
    await t.start();
    expect(t.view()!.by).toBe("");
  });

  it("en pleine partie, même mécanisme, dans les deux sens et d'un joueur à l'autre", async () => {
    const t = await table();
    const [ana, bob, cleo] = t.people as [Session, Session, Session];
    await t.start();
    await t.wait(1000);
    t.act(ana, { t: "room.carrier", who: bob.id });
    await t.agree();
    expect(t.view()!.by).toBe(bob.id);
    const b = browser(t, bob);
    expect(b.host.world.tick).toBe(tick(t.room));
    b.run(1000);
    b.send(b.copy());
    t.act(ana, { t: "room.carrier", who: cleo.id });
    await t.settle();
    expect(t.view()).toMatchObject({ by: cleo.id, term: 2, hands: ["Bob", "Cléo"] });
    const c = browser(t, cleo);
    expect(c.host.world.tick).toBe(b.host.world.tick);
    c.run(1000);
    t.act(ana, { t: "room.carrier", who: "" });
    expect(t.view()).toMatchObject({ by: "", chosen: "", term: 3 });
    // Le serveur attend la dernière copie de qui rend la main ; celle d'un autre ne compte pas.
    b.send(b.copy(), { final: true });
    expect(t.carry.away(t.room)).toBe(true);
    c.send(c.stop(), { final: true });
    expect(t.carry.away(t.room)).toBe(false);
    expect(tick(t.room)).toBe(c.host.world.tick);
    expect(t.shows.length).toBeGreaterThan(0);
  });

  it("une dernière copie qui ne vient pas ne bloque personne", async () => {
    const { t, b } = await hosted();
    b.run(700);
    b.send(b.copy());
    const last = b.host.world.tick;
    t.act(t.people[0]!, { t: "room.carrier", who: "" });
    await t.wait(1400);
    expect(t.carry.away(t.room)).toBe(true);
    await t.wait(500);
    expect(t.carry.away(t.room)).toBe(false);
    expect(tick(t.room)).toBeGreaterThanOrEqual(last);
    expect(tick(t.room) - last).toBeLessThan(60);
  });
});

describe("le porteur disparaît", () => {
  it("coupure sèche : dès que tous doutent, un autre joueur reprend ; deux fois de suite, puis le serveur", async () => {
    const { t, b, by: bob } = await hosted();
    const [ana, , cleo, dan] = t.people as [Session, Session, Session, Session];
    b.run(900);
    b.send(b.copy());
    await t.wait(500);
    t.drop(bob);
    await t.settle();
    // Sa connexion au serveur est tombée, mais personne ne s'en plaint : la partie, elle, passe peut-être encore.
    expect(t.view()!.by).toBe(bob.id);
    // Un seul témoin ne suffit pas : il peut mentir, ou être le seul à ne plus l'entendre.
    t.report([dan], 1);
    expect(t.view()!.by).toBe(bob.id);
    t.report([ana, cleo], 1);
    const two = t.people.find((p) => p.id === t.view()!.by)!;
    expect([ana, cleo, dan]).toContain(two);
    expect(t.view()!.note).toMatch(new RegExp(`Bob est coupé. ${two.name} héberge la suite`));
    const c = browser(t, two);
    expect(c.host.world.tick).toBe(b.host.world.tick);
    c.run(500);
    c.send(c.copy());
    t.drop(two);
    t.report(t.people.filter((p) => p.connected), 2);
    const three = t.people.find((p) => p.id === t.view()!.by)!;
    expect([bob, two]).not.toContain(three);
    browser(t, three).send(c.copy());
    // Le dernier n'a plus personne pour prendre sa suite.
    for (const s of t.people) if (s !== three && s.connected) t.act(s, { t: "room.link", link: true, carry: false });
    t.drop(three);
    t.report(t.people.filter((p) => p.connected), 2);
    expect(t.view()).toMatchObject({ by: "", term: 4 });
    expect(tick(t.room)).toBe(c.host.world.tick);
    await t.wait(500);
    expect(tick(t.room)).toBeGreaterThan(c.host.world.tick);
  });

  it("courant coupé : le serveur ne sait rien encore, mais tous le disent et sa copie est vieille", async () => {
    const { t, by } = await hosted();
    await t.wait(1500);
    t.report(t.people.filter((p) => p !== by), 2);
    expect(t.view()!.by).not.toBe(by.id);
    expect(t.view()!.by).not.toBe("");
  });

  it("deux joueurs coupés au même moment : le second n'est pas choisi", async () => {
    const { t, by } = await hosted();
    const next = t.people.find((p) => p.id === t.view()!.next)!;
    t.drop(by);
    t.drop(next);
    t.report(t.people.filter((p) => p.connected), 2);
    expect(t.people.filter((p) => p.connected).map((p) => p.id)).toContain(t.view()!.by);
  });

  it("sa connexion d'ici tombe un instant : celui qui doute en permanence ne prend pas sa place", async () => {
    const { t, b, by } = await hosted();
    const [, , cleo, dan] = t.people as [Session, Session, Session, Session];
    // Dan se dit au plus près de tous, et toujours dans le doute.
    t.report(t.people.filter((p) => p !== dan), 0, () => 60);
    t.report([dan], 1, () => 0);
    expect(t.view()!.next).not.toBe(dan.id);
    b.send(b.copy());
    t.drop(by);
    await t.wait(2500);
    expect(t.view()!.by).toBe(by.id);
    t.back(by);
    await t.wait(2500);
    expect(t.view()!.by).toBe(by.id);
    void cleo;
  });

  it("qui ment en disant ne plus l'entendre ne prend pas sa place : vivant vu du serveur, la partie revient au serveur", async () => {
    const { t, b, by } = await hosted(2);
    const [ana] = t.people as [Session];
    for (let k = 0; k < 20 && t.view()!.by === by.id; k++) {
      b.send(b.copy());
      t.report([ana], 2);
      await t.wait(250);
    }
    expect(t.view()).toMatchObject({ by: "", hands: ["Bob"] });
    expect(t.view()!.note).toMatch(/liaison directe/);
  });

  it("un seul joueur sourd : on lui laisse le temps de se relier, puis tout le monde revient au serveur", async () => {
    const { t, b, by } = await hosted();
    const dan = t.people[3]!;
    const live = async (ms: number, quiet: number) => {
      for (let k = 0; k < ms / 500; k++) {
        b.send(b.copy());
        t.report([dan], quiet);
        await t.wait(500);
      }
    };
    await live(6000, 2);
    expect(t.view()!.by).toBe(by.id);
    await live(500, 0);
    await live(6000, 2);
    expect(t.view()!.by).toBe(by.id);
    await live(3500, 2);
    expect(t.view()!.by).toBe("");
  });

  it("demander de porter à qui voulait seulement jouer ne le coupe pas de la partie en cours", async () => {
    const t = await table();
    const [ana, bob, cleo] = t.people as [Session, Session, Session];
    t.act(ana, { t: "room.carrier", who: bob.id });
    await t.agree();
    t.act(cleo, { t: "room.link", link: true, carry: false });
    await t.start();
    const b = browser(t, bob);
    t.act(ana, { t: "room.carrier", who: cleo.id });
    expect(t.view()).toMatchObject({ agreed: { [cleo.id]: 1 }, trying: { who: cleo.id, waiting: [cleo.id] } });
    for (let k = 0; k < 50; k++) b.send(b.copy()), await t.wait(500);
    expect(t.view()!.by).toBe(bob.id);
    t.act(cleo, { t: "room.link", link: true, carry: true });
    await t.settle();
    expect(t.view()!.by).toBe(cleo.id);
  });

  it("un joueur coupé puis revenu a de nouveau le temps de se relier", async () => {
    const { t, b, by } = await hosted();
    const dan = t.people[3]!;
    t.report([dan], 2);
    t.drop(dan);
    for (let k = 0; k < 40; k++) b.send(b.copy()), await t.wait(500);
    t.back(dan);
    t.report([dan], 2);
    for (let k = 0; k < 10; k++) b.send(b.copy()), await t.wait(500);
    expect(t.view()!.by).toBe(by.id);
  });

  it("absent au départ, revenu sans dire oui ou sans liaison : on patiente vingt secondes, puis tout le monde revient au serveur", async () => {
    const t = await table();
    const [ana, bob, cleo, dan] = t.people as [Session, Session, Session, Session];
    t.drop(dan);
    t.act(ana, { t: "room.carrier", who: bob.id });
    await t.agree([ana, bob, cleo]);
    await t.start([bob, cleo]);
    expect(t.view()!.by).toBe(bob.id);
    const b = browser(t, bob);
    const live = async (ms: number) => {
      for (let k = 0; k < ms / 500; k++) b.send(b.copy()), await t.wait(500);
    };
    await live(1000);
    t.back(dan);
    await live(15_000);
    expect(t.view()!.by).toBe(bob.id);
    await live(7000);
    expect(t.view()!.by).toBe("");
    expect(t.view()!.note).toMatch(/Dan n'arrive pas à rejoindre Bob/);
    // Un refus, lui, vaut tout de suite. (Le temps que le serveur ait repris la partie.)
    await t.wait(2000);
    t.act(ana, { t: "room.carrier", who: bob.id });
    t.act(dan, { t: "room.link", link: true, carry: false });
    t.report();
    await t.settle();
    expect(t.view()!.by).toBe(bob.id);
    t.act(dan, { t: "room.link", link: false, carry: false });
    await t.settle();
    expect(t.view()!.note).toMatch(/Dan préfère rester sur le serveur/);
    expect(t.view()!.by).toBe("");
  });

  it("aucune copie lisible chez le nouveau porteur : il le dit, et un autre essaie aussitôt", async () => {
    const t = await table();
    const bob = t.people[1]!;
    t.act(t.people[0]!, { t: "room.carrier", who: bob.id });
    await t.agree();
    await t.start();
    t.carry.hear(bob, { t: "links", term: 1, quiet: 3, to: t.people.filter((p) => p !== bob).map((p) => [p.id, 20]) });
    expect([bob.id, ""]).not.toContain(t.view()!.by);
    expect(t.view()!.term).toBe(2);
  });

  it("le porteur n'est plus joignable d'ici mais la partie continue : pour la reprendre, le serveur demande sa copie au remplaçant", async () => {
    const { t, b, by } = await hosted();
    b.send(b.copy());
    const old = b.host.world.tick;
    t.drop(by);
    await t.wait(10_000);
    expect(t.view()!.by).toBe(by.id);
    b.run(3000);
    const next = t.people.find((p) => p.id === t.view()!.next)!;
    t.act(t.people[0]!, { t: "room.carrier", who: "" });
    await t.settle();
    expect(t.mail.at(-1)).toEqual({ to: next.id, msg: { t: "spare", term: 1 } });
    expect(t.carry.away(t.room)).toBe(true);
    for (const part of splitCopy(deflateSync(toText(b.copy())), { term: 1, final: true, over: false })) t.carry.binary(next, t.room, part);
    expect(tick(t.room)).toBe(b.host.world.tick);
    expect(tick(t.room)).toBeGreaterThan(old + 100);
    // De même pour passer à un autre joueur que lui : elle repasse par ici.
    const other = await hosted();
    other.b.send(other.b.copy());
    other.t.drop(other.by);
    await other.t.wait(5000);
    other.b.run(2000);
    const heir = other.t.people.find((p) => p.id === other.t.view()!.next)!;
    const chosen = other.t.people.find((p) => p !== heir && p !== other.by)!;
    other.t.act(other.t.people[0]!, { t: "room.carrier", who: chosen.id });
    await other.t.settle();
    for (const part of splitCopy(deflateSync(toText(other.b.copy())), { term: 1, final: true, over: false })) other.t.carry.binary(heir, other.t.room, part);
    expect(other.t.view()!.by).toBe(chosen.id);
    expect(browser(other.t, chosen).host.world.tick).toBe(other.b.host.world.tick);
  });

  it("l'ancien porteur revient : il joue, et ce qu'il envoie encore ne compte plus", async () => {
    const { t, b, by } = await hosted();
    b.run(400);
    b.send(b.copy());
    t.drop(by);
    t.report(t.people.filter((p) => p.connected), 2);
    const two = t.people.find((p) => p.id === t.view()!.by)!;
    const c = browser(t, two);
    c.run(300);
    c.send(c.copy());
    t.back(by);
    b.run(5000);
    b.send(b.copy());
    b.send(b.stop(), { final: true });
    b.send(b.stop(), { over: true });
    b.send(b.stop(), { term: c.term });
    await t.wait(250);
    expect(t.view()!.by).toBe(two.id);
    c.send(c.stop(), { over: true });
    expect(tick(t.room)).toBe(c.host.world.tick);
  });

  it("une page rechargée chez le porteur repart de la copie du serveur, sans changer de main", async () => {
    const { t, b, by } = await hosted();
    b.run(600);
    b.send(b.copy());
    t.drop(by);
    await t.settle();
    const { length } = t.mail;
    t.back(by);
    await t.settle();
    const again = t.mail.slice(length).find((m) => m.msg.t === "carry")!;
    expect(again).toMatchObject({ to: by.id, msg: { term: b.term } });
    expect((open((again.msg as { copy: string }).copy).state as { world: { tick: number } }).world.tick).toBe(b.host.world.tick);
  });

  it("il part, ou l'hôte le sort : la partie passe au suivant, et lui a perdu ses vies", async () => {
    const { t, b, by } = await hosted();
    b.run(300);
    b.send(b.copy());
    t.act(t.people[0]!, { t: "room.kick", player: by.id });
    await t.settle();
    expect(t.view()!.by).not.toBe(by.id);
    expect(t.view()!.by).not.toBe("");
    t.act(t.people[0]!, { t: "room.carrier", who: "" });
    await t.wait(2000);
    expect((t.room.state as BrHost).world.fighters[1]!.lives).toBe(0);
  });

  it("au lancement, les pages figées par le chargement se disent sourdes : on attend le porteur, et son premier signe efface ces silences", async () => {
    const t = await table();
    const [ana, bob] = t.people as [Session, Session];
    t.act(ana, { t: "room.carrier", who: bob.id });
    await t.agree();
    await t.start();
    const b = browser(t, bob);
    const say = (quiet: 0 | 2) => t.people.filter((p) => p !== bob).forEach((p) => t.carry.hear(p, { t: "links", term: 1, quiet, to: t.people.filter((o) => o !== p).map((o) => [o.id, 20]) }));
    for (let k = 0; k < 20; k++) say(2), await t.wait(1000);
    expect(t.view()!.by).toBe(bob.id);
    b.run(200);
    b.send(b.copy());
    await t.wait(300);
    say(0);
    for (let k = 0; k < 10; k++) b.run(500), b.send(b.copy()), await t.wait(500);
    expect(t.view()).toMatchObject({ by: bob.id, term: 1 });
  });

  it("il accepte mais ne démarre jamais : au bout de trente secondes au lancement, de quatre ensuite, un autre essaie, et on ne lui redemande pas", async () => {
    const t = await table();
    t.act(t.people[0]!, { t: "room.carrier", who: t.people[1]!.id });
    await t.agree();
    await t.start();
    // Sa page charge peut-être encore le décor.
    await t.wait(29_000);
    expect(t.view()!.by).toBe(t.people[1]!.id);
    await t.wait(1500);
    const second = t.view()!.by;
    expect([t.people[1]!.id, ""]).not.toContain(second);
    // Les deux derniers non plus : le serveur, lui, sait toujours.
    await t.wait(4500);
    expect(t.view()!.by).not.toBe(second);
    await t.wait(9000);
    expect(t.view()!.by).toBe("");
    await t.wait(500);
    expect(tick(t.room)).toBeGreaterThan(5);
  });
});

describe("un porteur malveillant", () => {
  it("n'a aucun droit de plus dans la salle, et ses copies ne viennent que de lui", async () => {
    const { t, b, by } = await hosted();
    for (const a of [{ t: "room.end" }, { t: "room.pause", paused: true }, { t: "room.kick", player: t.people[0]!.id }, { t: "room.carrier", who: by.id }, { t: "room.settings", settings: { lives: 9 } }, { t: "admin.site", carry: true }, { t: "room.close" }] as ActionInput[]) expect(t.act(by, a), a.t).not.toBeNull();
    const cleo = t.people[2]!;
    const fake = b.copy();
    fake.state = { faux: true };
    for (const part of splitCopy(deflateSync(toText(fake)), { term: b.term, final: false, over: true })) t.carry.binary(cleo, t.room, part);
    expect(t.view()!.by).toBe(by.id);
  });

  it("une copie illisible ou truquée : on repart de la précédente", async () => {
    const { t, b } = await hosted();
    b.run(500);
    b.send(b.copy());
    b.send({ term: 1, at: 1, state: {} }, { over: true });
    expect(t.room.phase).toBe("playing");
    expect(tick(t.room)).toBe(b.host.world.tick);
  });

  it("deux de suite : la partie repart du moment où on la lui a confiée, avec une phrase ; la salle et le chat restent", async () => {
    for (const lie of [{ term: 1, at: 1, state: {} }, null, "x".repeat(2_000_000), { term: 1, at: 1, state: { world: { tick: 1e300 } } }]) {
      const { t, b } = await hosted();
      const lent = tick(t.room);
      b.run(2000);
      t.lobby.apply(t.people[2]!, { t: "room.chat", id: 1000, text: "coucou" });
      b.send(lie);
      b.send("une autre, tout aussi illisible", { over: true });
      await t.settle();
      expect(t.room.phase).toBe("playing");
      expect(tick(t.room)).toBe(lent);
      await t.wait(500);
      expect(tick(t.room)).toBeGreaterThan(lent);
      expect(t.room.players).toHaveLength(4);
      expect(t.room.chat.map((m) => m.name)).toEqual(["Cléo", "Tripot"]);
      expect(t.room.chat[1]!.text).toMatch(/hébergée par Bob n'a pas pu être reprise/);
      expect(t.view()).toMatchObject({ by: "", hands: ["Bob"] });
    }
  });

  it("des octets au hasard ne font rien tomber", async () => {
    const { t, by } = await hosted();
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 3000; k++) {
      const junk = Uint8Array.from({ length: Math.floor(random() * 40) }, () => random() * 256);
      if (junk.length && k % 2) junk[0] = 0xc0;
      expect(() => t.carry.binary(by, t.room, junk)).not.toThrow();
    }
    await t.wait(500);
    expect(t.room.phase === "playing" || t.room.chat.length > 0).toBe(true);
  });

  it("pseudos, couleurs, équipes et réglages d'une copie viennent de la salle", async () => {
    const { t, b } = await hosted();
    const c = b.copy();
    const state = structuredClone(c.state) as { world: { fighters: { id: string; name: string; color: number; team: number }[] } };
    state.world.fighters.forEach((f) => Object.assign(f, { name: "Admin", id: "x", color: 0, team: 0 }));
    b.send({ ...c, state }, { over: true });
    expect((t.room.state as BrHost).world.fighters.map((f) => f.name)).toEqual(NAMES);
    expect(new Set((t.room.state as BrHost).world.fighters.map((f) => f.team)).size).toBe(4);
  });

  it("la mise en relation ne sort pas de la salle, et seulement entre qui a dit oui", async () => {
    const { t } = await hosted();
    const zoe = t.lobby.sessionOf("c-Zoé", "Zoé");
    t.act(zoe, { t: "room.create", game: "thestick" });
    const [ana, bob, cleo, dan] = t.people as [Session, Session, Session, Session];
    const heard = () => t.mail.filter((m) => m.msg.t === "signal").map((m) => m.to);
    t.carry.hear(ana, { t: "signal", to: bob.id, gen: 1, offer: "v=0" });
    t.carry.hear(ana, { t: "signal", to: zoe.id, gen: 1, offer: "v=0" });
    t.carry.hear(zoe, { t: "signal", to: bob.id, gen: 1, offer: "v=0" });
    t.act(dan, { t: "room.link", link: false, carry: false });
    t.carry.hear(ana, { t: "signal", to: dan.id, gen: 1, offer: "v=0" });
    t.carry.hear(dan, { t: "signal", to: cleo.id, gen: 1, offer: "v=0" });
    expect(heard()).toEqual([bob.id]);
    expect(t.mail.find((m) => m.msg.t === "signal")!.msg).toEqual({ t: "signal", from: ana.id, gen: 1, offer: "v=0" });
    // Une rafale est freinée avant d'arriver chez l'autre, et finit par compter contre qui l'envoie.
    let counted = 0;
    for (let k = 0; k < 500; k++) if (!t.carry.hear(ana, { t: "signal", to: bob.id, gen: 1 })) counted++;
    expect(heard().length).toBeLessThan(30);
    expect(counted).toBeGreaterThan(400);
  });
});

describe("la fin", () => {
  it("une partie passée par un joueur est marquée comme telle, à l'écran et dans le chat, par le serveur", async () => {
    const { t, b } = await hosted();
    // Tous les autres tombent : Bob gagne la manche, et le match s'il n'en faut qu'une.
    b.host.wins[1] = 4;
    for (const f of b.host.world.fighters) if (f.slot !== 1) f.lives = 0;
    b.run(5000);
    expect(b.host.done).toBe(true);
    b.send(b.stop(), { over: true });
    await t.wait(300);
    expect(t.view()).toMatchObject({ by: "", hands: ["Bob"] });
    expect(getGame("thestick").realtime!.view(t.room.state as never, "x")).toMatchObject({ ended: { winner: 1 } });
    expect(t.room.chat.at(-1)).toMatchObject({ from: "", name: "Tripot" });
    expect(t.room.chat.at(-1)!.text).toMatch(/^Partie hébergée par Bob : son résultat vient d'un ordinateur de joueur/);
    await t.wait(1000);
    expect(t.room.chat).toHaveLength(1);
    t.act(t.people[0]!, { t: "room.end" });
    expect(t.view()).toMatchObject({ hands: [], chosen: t.people[1]!.id });
  });

  it("l'hôte arrête la partie : plus personne ne porte, et la suivante repart du choix fait à la main", async () => {
    const { t, by } = await hosted();
    t.act(t.people[0]!, { t: "room.end" });
    expect(t.view()).toMatchObject({ by: "", chosen: by.id, seats: [] });
    expect(t.carry.away(t.room)).toBe(false);
    t.report();
    await t.start();
    expect(t.view()!.by).toBe(by.id);
  });

  it("on n'observe pas une partie portée par un joueur, et une partie observée reste au serveur", async () => {
    const { t } = await hosted();
    const zoe = t.lobby.sessionOf("c-Zoé", "Zoé");
    expect(t.act(zoe, { t: "room.watch", code: t.room.code })?.msg).toMatch(/Un joueur héberge cette partie/);
    t.act(t.people[0]!, { t: "room.carrier", who: "" });
    await t.wait(2000);
    expect(t.act(zoe, { t: "room.watch", code: t.room.code })).toBeNull();
    expect(t.act(t.people[0]!, { t: "room.carrier", who: t.people[1]!.id })?.msg).toMatch(/observe/);
  });
});
