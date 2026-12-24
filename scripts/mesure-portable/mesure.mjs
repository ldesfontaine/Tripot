/*
 * Mesure Tripot sur une vraie carte graphique. Node 20, rien à installer. Voir LISEZ-MOI.md.
 *
 *   node --experimental-websocket mesure.mjs http://adresse:port [--nom=avec] [--vues=escalier,rue] [--taille=1920x1200x1.5] [--cran=moyenne,haute] [--torches] [--plus=rendu=essai] [--debride] [--navigateur=/chemin]
 *
 * Ce que ce programme fait, et rien d'autre :
 *  - il ouvre un navigateur dans une fenêtre à part, avec un profil neuf dans ce dossier, effacé à la fin ;
 *  - ce navigateur n'atteint qu'une adresse, celle donnée en argument, et elle doit être sur le réseau privé ;
 *  - il crée un compte d'essai avec le lien d'invitation demandé au lancement (jamais écrit), et un mot de passe tiré au hasard, jamais montré ;
 *  - il écrit ses images et son relevé dans releves/, à côté de lui ; il lit les températures avec « sensors », s'il existe.
 */
import { spawn, execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { fautifs, lirePng } from "./image.mjs";
import { ouvrirVue, poserVues, VUES } from "./vues.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const option = (k, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const stop = (m) => (console.error(m), process.exit(1));
/** Combien de temps attendre la page, au plus. MESURE_PATIENCE la multiplie, pour une machine lente. */
const PATIENCE = 60_000 * (Number(process.env.MESURE_PATIENCE) || 1);
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

// --- L'adresse : une seule, et privée ------------------------------------------------------------------------

let base;
try { base = new URL(process.argv[2]); } catch { stop("Donne l'adresse du serveur : node --experimental-websocket mesure.mjs http://adresse:port"); }
if (!/^http:$/.test(base.protocol) || !/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)\d+(\.\d+){1,2}$/.test(base.hostname)) stop("Adresse refusée : il faut http:// et une adresse du réseau privé, en chiffres.");
if (typeof WebSocket === "undefined") stop("Il manque l'option de Node : node --experimental-websocket mesure.mjs …");
const porte = createInterface({ input: process.stdin, output: process.stdout });
const lien = process.env.TRIPOT_LIEN || (await porte.question("Lien d'invitation (une seule fois, non enregistré) : "));
porte.close();
const jeton = /#invite=([\w-]+)/.exec(lien)?.[1] ?? stop("Ce n'est pas un lien d'invitation.");
if (new URL(lien).origin !== base.origin) stop("Ce lien mène à une autre adresse : refusé.");

// --- Le navigateur -------------------------------------------------------------------------------------------

const chemins = [option("navigateur"), "/snap/bin/brave", "/usr/bin/brave-browser", "/usr/bin/chromium", "/usr/bin/google-chrome"];
const programme = chemins.find((p) => p && existsSync(p)) ?? stop("Aucun navigateur trouvé : donne --navigateur=/chemin.");
const profil = mkdtempSync(join(ICI, "profil-"));
const navigateur = spawn(programme, [
  `--user-data-dir=${profil}`, "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1",
  // Aucun nom, aucune adresse ne se résout, sauf celle du serveur.
  `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE ${base.hostname}`,
  "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--password-store=basic",
  // Avec --debride, l'écran n'impose plus son rythme ; la carte peut alors prendre du retard sur la page. Une fenêtre couverte ne doit pas ralentir.
  ...(process.argv.includes("--debride") ? ["--disable-frame-rate-limit", "--disable-gpu-vsync"] : []), "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding",
  "--window-size=1440,960", "--hide-scrollbars", ...(process.env.MESURE_OPTIONS?.split(" ") ?? []), "about:blank",
], { stdio: "ignore", detached: true });
/** Les processus lancés avec notre profil, et eux seuls : son chemin, tiré au hasard, est écrit dans leur commande. Le navigateur habituel n'en fait pas partie. */
const lesNotres = () => readdirSync("/proc").filter((d) => /^\d+$/.test(d) && Number(d) !== process.pid).filter((d) => {
  try { return readFileSync(`/proc/${d}/cmdline`, "utf8").includes(profil); } catch { return false; }
}).map(Number);
let fermer = async () => {};
const ranger = async () => {
  await Promise.race([fermer(), pause(3000)]);
  for (const signal of ["SIGTERM", "SIGKILL"]) {
    // Le groupe ouvert par ce programme, puis ce qui en serait sorti.
    try { process.kill(-navigateur.pid, signal); } catch {}
    for (const pid of lesNotres()) try { process.kill(pid, signal); } catch {}
    for (let i = 0; i < 10 && lesNotres().length; i++) await pause(200);
  }
  rmSync(profil, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  const restes = lesNotres().length;
  if (restes || existsSync(profil)) console.log(`Attention : ${restes} processus ou le profil restent, dans ${profil}`);
};
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void ranger().then(() => process.exit(1)));
const garde = setTimeout(() => (console.error("Trop long : j'arrête."), void ranger().then(() => process.exit(1))), (9 * PATIENCE));

/** Le protocole de débogage du navigateur, sur cette machine seulement. */
async function brancher() {
  const fichier = join(profil, "DevToolsActivePort");
  for (let i = 0; !existsSync(fichier) || !readFileSync(fichier, "utf8").includes("/"); i++) await (i > 100 ? stop("Le navigateur ne s'ouvre pas.") : pause(200));
  const [port, chemin] = readFileSync(fichier, "utf8").trim().split("\n");
  const ws = new WebSocket(`ws://127.0.0.1:${port}${chemin}`);
  await new Promise((ok, ko) => ((ws.onopen = ok), (ws.onerror = () => ko(new Error("débogage refusé")))));
  let n = 0;
  const attente = new Map();
  const ecoute = [];
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) (m.error ? attente.get(m.id)?.[1](new Error(m.error.message)) : attente.get(m.id)?.[0](m.result)), attente.delete(m.id);
    else for (const f of ecoute) f(m);
  };
  const dire = (method, params = {}, sessionId) => new Promise((ok, ko) => {
    attente.set(++n, [ok, ko]);
    setTimeout(() => ko(new Error(`${method} : pas de réponse`)), PATIENCE).unref();
    ws.send(JSON.stringify({ id: n, method, params, sessionId }));
  });
  fermer = () => dire("Browser.close").catch(() => {});
  return { dire, ecoute };
}

/** Une page, qui ne sait aller que sur le serveur. */
async function page(lui, avant, seule = false) {
  const { browserContextId } = seule ? await lui.dire("Target.createBrowserContext") : {};
  const { targetId } = await lui.dire("Target.createTarget", { url: "about:blank", ...(seule ? { browserContextId, background: true } : {}) });
  // Le second joueur ne sert qu'à s'asseoir : sa fenêtre est rangée tout de suite.
  if (seule) await lui.dire("Browser.getWindowForTarget", { targetId }).then(({ windowId }) => lui.dire("Browser.setWindowBounds", { windowId, bounds: { windowState: "minimized" } })).catch(() => {});
  const { sessionId } = await lui.dire("Target.attachToTarget", { targetId, flatten: true });
  const dire = (m, p) => lui.dire(m, p, sessionId);
  lui.ecoute.push((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === "Fetch.requestPaused") {
      const { requestId, request } = m.params;
      const permis = request.url.startsWith(`${base.origin}/`) || request.url.startsWith("data:");
      void dire(permis ? "Fetch.continueRequest" : "Fetch.failRequest", { requestId, ...(permis ? {} : { errorReason: "BlockedByClient" }) }).catch(() => {});
      if (!permis) console.log("  refusé :", request.url.slice(0, 80));
    } else if (m.method === "Runtime.exceptionThrown") console.log("  erreur dans la page :", m.params.exceptionDetails.exception?.description?.slice(0, 200));
  });
  for (const d of ["Page", "Runtime"]) await dire(`${d}.enable`);
  await dire("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  // Le jeu ralentit sans focus : on fait comme si la fenêtre l'avait toujours.
  await dire("Emulation.setFocusEmulationEnabled", { enabled: true });
  await dire("Page.addScriptToEvaluateOnNewDocument", { source: avant });
  const faire = async (f, ...args) => {
    const r = await dire("Runtime.evaluate", { expression: `(${f})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  /** Attend qu'une condition soit vraie dans la page, et rend sa valeur. */
  const quand = async (quoi, f, ...args) => {
    for (const fin = Date.now() + PATIENCE; Date.now() < fin; await pause(250)) { const v = await faire(f, ...args).catch(() => null); if (v) return v; }
    throw new Error(`Attendu en vain : ${quoi}. La page dit : ${(await faire(() => document.body.innerText).catch(() => "")).replace(/\s+/g, " ").slice(0, 200)}`);
  };
  const cliquer = (quoi, sel, texte = "") => quand(quoi, (s, t) => { const e = [...document.querySelectorAll(s)].find((x) => !x.disabled && x.textContent.includes(t)); return e && (e.click(), true); }, sel, texte);
  return { dire, faire, quand, cliquer, taille: (l, h, densite) => dire("Emulation.setDeviceMetricsOverride", { width: l, height: h, deviceScaleFactor: densite, mobile: false }) };
}
const remplir = (p, sel, v) => p.quand(sel, (s, t) => { const e = document.querySelector(s); if (!e) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, t); e.dispatchEvent(new Event("input", { bubbles: true })); return true; }, sel, v);

// --- Les relevés ---------------------------------------------------------------------------------------------

/** La plus haute température de chaque puce, en degrés. */
const chaleur = () => new Promise((ok) => execFile("sensors", ["-j"], { timeout: 4000 }, (_e, texte) => {
  try {
    ok(Object.fromEntries(Object.entries(JSON.parse(texte)).flatMap(([puce, x]) => {
      const t = Object.values(x).flatMap((y) => (y && typeof y === "object" ? Object.entries(y).filter(([k]) => /^temp\d+_input$/.test(k)).map(([, v]) => v) : []));
      return t.length ? [[puce, Math.max(...t)]] : [];
    })));
  } catch { ok(null); }
}));
const deg = (t) => (t ? Object.entries(t).map(([k, v]) => `${k} ${v.toFixed(0)}°`).join(", ") : "non lue");

/** Pendant `ms`, note l'heure de chaque image vraiment dessinée, et ce que le jeu dit de lui. S'exécute dans la page. */
const mesurer = (ms) => new Promise((ok) => {
  const heures = [], carte = [], cpu = [];
  let vu = -1;
  let p;
  const debut = performance.now();
  const lire = () => {
    const t = performance.now();
    p = window.tripotPerf();
    if (p.drawn !== vu) (vu = p.drawn), heures.push(t), cpu.push(p.cpu), p.gpu && carte.push(p.gpu);
    if (t - debut < ms) return requestAnimationFrame(lire);
    const ecarts = heures.slice(1).map((h, i) => h - heures[i]);
    const e = [...ecarts].sort((a, b) => a - b);
    // Les à-coups, et quand : au début, c'est la mise en place ; répartis, c'est le jeu.
    const secousses = ecarts.flatMap((d, i) => (d > 28 ? [[Math.round(heures[i + 1] - debut), Math.round(d)]] : []));
    const a = (l, k) => (l.length ? [...l].sort((x, y) => x - y)[Math.min(l.length - 1, Math.floor(l.length * k))] : 0);
    ok({ images: heures.length, mediane: a(e, 0.5), pire1: a(e, 0.99), secousses, carte: a(carte, 0.5), processeur: a(cpu, 0.5), pixels: p.pixels ?? 0, dessins: p.calls, triangles: p.triangles, textures: p.textures, qualite: p.level ?? "", plafond: p.why ?? "" });
  };
  requestAnimationFrame(lire);
});
const regler = (p, images, qualite) => p.faire((i, q) => {
  localStorage.setItem("tripot.images", i);
  window.dispatchEvent(new Event("tripot:cadence"));
  if (q && localStorage.getItem("tripot.qualite") !== q) localStorage.setItem("tripot.qualite", q), window.__heist?.stage()?.applyQuality();
}, images, qualite);

const nom = option("nom", "releve").replace(/[^\w-]/g, "");
const sortie = join(ICI, "releves", `${nom}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`);
mkdirSync(sortie, { recursive: true });
const releve = { nom, avant: await chaleur(), vues: [] };
const ms = (v) => v.toFixed(1).replace(".", ",");

/** L'image du jeu seule, sans textes ni boutons, prise par le navigateur, et ses taches. */
async function photographier(p, titre) {
  // Le site interdit les styles écrits dans la page : on passe par une feuille du navigateur.
  await p.faire(() => {
    const nu = new CSSStyleSheet();
    nu.replaceSync("body *{visibility:hidden!important}canvas{visibility:visible!important}");
    window.__nu = document.adoptedStyleSheets;
    document.adoptedStyleSheets = [...window.__nu, nu];
  });
  await pause(250);
  const { data } = await p.dire("Page.captureScreenshot", { format: "png" });
  await p.faire(() => void (document.adoptedStyleSheets = window.__nu));
  const png = Buffer.from(data, "base64");
  const fichier = `${titre.replace(/[^\wàâéèêîôû]+/gi, "-")}.png`;
  writeFileSync(join(sortie, fichier), png);
  const taches = fautifs(lirePng(png));
  return { fichier, taches: taches.nombre, ou: taches.ou };
}
/** Une vue : pour chaque qualité, un repos, une image, puis le temps par image de chaque plafond. */
async function relever(p, titre, essais) {
  const vue = { titre, essais: [], images: [], chaleur: null };
  console.log(`\n${titre}`);
  let avant = null;
  for (const [images, qualite, duree] of essais) {
    await regler(p, images, qualite);
    if (qualite !== avant) {
      // Changer de qualité recharge des images et recompile : on attend que ce soit fini, puis deux secondes de calme.
      await p.quand("la qualité en place", () => { const q = window.tripotPerf(), e = `${q.level} ${q.textures} ${q.whole}`, t = performance.now(); if (window.__cran !== e) (window.__cran = e), (window.__cranA = t); return t - window.__cranA > 2000; });
      const photo = await photographier(p, `${titre} ${qualite}`);
      vue.images.push({ qualite, ...photo });
      console.log(`  ${qualite} : ${photo.taches ? `${photo.taches} TACHES, d'abord en ${photo.ou.map((o) => o.join(";")).join(" ")}` : "aucune tache"}`);
      await pause(1000);
    } else await pause(700);
    avant = qualite;
    const r = await p.faire(mesurer, duree);
    vue.essais.push({ images, qualite, ...r });
    const tard = r.secousses.filter(([t]) => t > 500);
    console.log(`  ${images}, ${qualite} : médiane ${ms(r.mediane)} ms, pire 1 % ${ms(r.pire1)} ms, ${tard.length} à-coups, carte ${r.carte ? `${ms(r.carte)} ms` : "non dite"}, processeur ${ms(r.processeur)} ms, ${(r.pixels / 1e6).toFixed(2)} Mpx, en ${r.qualite}, ${r.dessins} dessins, ${r.triangles} triangles`);
  }
  vue.chaleur = await chaleur();
  releve.vues.push(vue);
}

// --- La visite -----------------------------------------------------------------------------------------------

try {
  const lui = await brancher();
  const cran = option("cran", "moyenne").split(",")[0];
  // Un réglage d'essai du jeu, ajouté à l'adresse : --plus=rendu=essai.
  const plus = /^\w+=\w+$/.test(option("plus")) ? `&${option("plus")}` : "";
  const reglages = `if (location.origin === ${JSON.stringify(base.origin)}) { localStorage.setItem("tripot.avis.carte", "1"); localStorage.setItem("tripot.conseils", "non"); localStorage.setItem("tripot.anim", "rapide"); localStorage.getItem("tripot.qualite") || localStorage.setItem("tripot.qualite", ${JSON.stringify(cran)}); }
    const TITRE = "Mesure de Tripot en cours, ne pas toucher : cette fenêtre se ferme seule"; setInterval(() => document.title === TITRE || (document.title = TITRE), 500);`;
  const p = await page(lui, reglages);
  // 2880 × 1800, un écran dense, quel que soit celui où la fenêtre s'ouvre.
  const [large, haut, densite] = option("taille", "1920x1200x1.5").split("x").map(Number);
  await p.taille(large, haut, densite);
  const { errorText } = await p.dire("Page.navigate", { url: `${base.origin}/?debug${plus}#invite=${jeton}` });
  if (errorText) throw new Error(`le serveur ne répond pas (${errorText})`);
  // Un pseudo neuf à chaque fois : le serveur refuse un nom pris, ou trop proche d'un autre.
  await remplir(p, "#pseudo", Array.from(randomBytes(9), (o) => "abcdefghijklmnopqrstuvwxyz"[o % 26]).join(""));
  await remplir(p, "#mot-de-passe", randomBytes(18).toString("base64url"));
  await p.cliquer("entrer", ".door-form button[type=submit]");
  await p.cliquer("accueil", "button", "C'est parti");
  console.log("Compte d'essai créé.");
  const salle = async (jeu) => {
    await p.cliquer(jeu, `.poster.${jeu}`);
    await p.cliquer("ouvrir la salle", "button", "Ouvrir une salle");
    return p.quand("lien de la salle", () => document.querySelector(".salon-link")?.value);
  };
  const choisies = option("vues") ? option("vues").split(",") : null;
  const garder = (id) => (choisies ? choisies.includes(id) : !VUES.find((v) => v.id === id)?.demande);

  /** Les qualités demandées, chacune sans plafond d'images ; la première aussi à 60. */
  const crans = option("cran", "moyenne,haute").split(",");
  const essais = (v) => crans.flatMap((c, i) => (i && !v.pleine ? [] : [["sans limite", c, 3000], ...(i ? [] : [["60", c, 2500]])]));
  /** TheHeist, à l'entraînement : seul dans la page, aucun autre joueur. */
  const heist = async (vues, essaisDe, nomDe) => {
    await p.cliquer("s'entraîner", "button", "S'entraîner");
    await p.quand("le lieu", () => window.__heist?.scene());
    await p.faire(poserVues);
    let lieu = "";
    for (const v of vues) {
      if (v.lieu !== lieu) await p.cliquer(v.lieu, ".heist-try .seg", (lieu = v.lieu));
      await p.faire(ouvrirVue, v);
      await p.faire(() => void (window.__etat = ""));
      // Le décor arrive par morceaux : il est là quand plus rien ne s'ajoute pendant deux secondes.
      await p.quand("le décor entier", () => {
        const q = window.tripotPerf(), etat = `${q.whole} ${q.textures} ${q.geometries}`, t = performance.now();
        if (window.__etat !== etat || q.source !== "lieu") (window.__etat = etat), (window.__depuis = t);
        // Le lieu bâti (`salle`) et ses matières remplacent un décor simple, qui se dessine avant eux.
        const lieu = window.__heist.stage();
        return q.whole && lieu.salle?.group.parent && lieu.surface?.sheets.ready && t - window.__depuis > 2000;
      });
      await relever(p, nomDe(v), essaisDe(v));
      await regler(p, "60", crans[0]);
    }
  };
  const retour = async (ajout = "") => {
    await p.dire("Page.navigate", { url: `${base.origin}/?debug${plus}${ajout}` });
    await pause(1500);
  };
  const torches = process.argv.includes("--torches");
  if (torches || VUES.some((v) => garder(v.id))) {
    await salle("theheist");
    const vues = VUES.filter((x) => garder(x.id));
    if (vues.length) await heist(vues, essais, (v) => `TheHeist ${v.id}`);
    // Les deux rendus des torches, l'ancien puis le nouveau, aux mêmes places. Dans l'ordre 0, 2, 2, 0 : la chaleur ne favorise personne.
    if (torches)
      for (const [i, t] of [0, 2, 2, 0].entries()) {
        await retour(`&torches=${t}`);
        await heist(VUES.filter((v) => v.torches.length), () => crans.map((c) => ["sans limite", c, 3000]), (v) => `Torches ${t}, ${v.id}, passage ${i < 2 ? 1 : 2}`);
      }
    await retour();
    if (await p.faire(() => !document.querySelector(".poster"))) await quitter();
  }
  // Les plateaux demandent deux joueurs : le second est un invité, dans une page à part, sans compte.
  for (const jeu of ["thestick", "monoflop", "jour-de-paie"]) {
    if (!garder(jeu)) continue;
    try {
      const ici = await salle(jeu);
      const autre = await page(lui, reglages, true);
      await autre.dire("Page.navigate", { url: ici.replace("/#", "/?fast#") });
      await remplir(autre, "#pseudo", "Second");
      await autre.cliquer("entrer", "button[type=submit]");
      await autre.cliquer("prêt", "button", "Je suis prêt");
      await p.cliquer("lancer", "button", "Lancer la partie");
      await p.quand("le jeu", () => window.tripotPerf().source);
      // Un plateau ne se dessine que s'il change : on le tient éveillé.
      await p.faire(() => { clearInterval(window.__reveil); window.__reveil = setInterval(() => window.__plateau?.board.wake(), 200); });
      await p.quand("ses images", () => window.tripotPerf().drawn > 20);
      await pause(4000);
      const plat = [["sans limite", crans[0], 3000], ["60", crans[0], 2500]];
      await relever(p, jeu, plat);
      if (jeu === "monoflop") {
        // Le pion et les dés bougent : chacun joue dès qu'il le peut, à la vitesse normale.
        const jouer = () => { localStorage.setItem("tripot.anim", "normale"); clearInterval(window.__jeu); window.__jeu = setInterval(() => [...document.querySelectorAll("button:is(.primary, .pass)")].find((b) => !b.disabled && b.checkVisibility())?.click(), 400); };
        for (const x of [p, autre]) await x.faire(jouer);
        await pause(1500);
        await relever(p, "monoflop, dés et pion en mouvement", [["sans limite", crans[0], 8000], ["60", crans[0], 6000]]);
        for (const x of [p, autre]) await x.faire(() => clearInterval(window.__jeu));
      }
      await p.faire(() => clearInterval(window.__reveil));
    } catch (e) {
      console.log(`${jeu} : passé, ${e.message}`);
      releve.vues.push({ titre: jeu, echec: e.message });
    }
    await quitter();
  }
  async function quitter() {
    await p.faire(() => document.querySelector(".corner-logo")?.click());
    await p.quand("sortie", () => {
      if (document.querySelector(".poster")) return true;
      const b = [...document.querySelectorAll("button")].filter((x) => x.checkVisibility() && /^(Quitter|Fermer la salle|Quitter la salle|Quitter la partie|Oui|Retour à l'accueil)/.test(x.textContent.trim())).at(-1);
      b?.click();
      return false;
    });
  }
} catch (e) {
  console.error("Arrêt :", e.message);
  releve.arret = e.message;
  process.exitCode = 1;
}
releve.apres = await chaleur();
writeFileSync(join(sortie, "releve.json"), JSON.stringify(releve, null, 1));
console.log(`\nTempérature avant : ${deg(releve.avant)}\nTempérature après : ${deg(releve.apres)}\nRelevé et images : ${sortie}`);
clearTimeout(garde);
await ranger();
process.exit();
