import { ERROR_LABELS, type GameId, type Me } from "@tripot/shared";
import type { GAME_SCREENS } from "../games/registry.js";
import { isUnsupportedDevice } from "../device.js";
import { AccountRefusal, ask, session } from "../net/account.js";
import { GameClient, wsUrl, type ClientState } from "../net/client.js";
import { isMuted, setMuted, sfx } from "../sound.js";
import { consumeHash, store } from "../storage.js";
import { accountPanel } from "./account.js";
import { AdminPanel } from "./admin.js";
import { ChatDock } from "./chat.js";
import { loadLag, mountLagPanel } from "./devlag.js";
import { h } from "./dom.js";
import { doorScreen, type Gate } from "./door.js";
import { homeScreen } from "./home.js";
import { modal } from "./kit.js";
import { PerfPanel } from "./perf-panel.js";
import { roomScreen } from "./room.js";
import type { Screen, Shell } from "./screen.js";

/*
 * La coquille : barre du haut, écran courant, chat, administration, messages. Elle choisit l'écran
 * d'après le compte, l'état de la connexion et la salle ; chaque écran se construit une fois et se détruit.
 */

/** Ce qui sépare encore la personne du Tripot. */
type Threshold =
  | Gate
  /** On demande au serveur qui on est. */
  | { k: "asking"; lost?: boolean }
  /** Une invitation ouverte par quelqu'un qui a déjà un compte. */
  | { k: "spare"; me: Me };

const ONBOARDED = "tripot.onboarded";

export class App implements Shell {
  private client: GameClient | null = null;
  private screen: Screen | null = null;
  private screenKey = "";
  private pauseKey = "";
  /** Écrans des jeux, chargés une fois la porte passée : la page de connexion reste légère. */
  private games: typeof GAME_SCREENS | null = null;
  private who: Me | null = null;
  /** null : la personne est entrée. */
  private gate: Threshold | null = { k: "asking" };
  private gateId = 0;
  /** Départ voulu : pas de « tu as été déconnecté ». */
  private leaving = false;
  private lastCut = 0;
  private closeAccount: (() => void) | null = null;
  /** Nom choisi à la création, appliqué dès que la salle existe. */
  private pendingName: string | null = null;

  private readonly main = h("main", { class: "screen" });
  private readonly ping = h("span", { class: "ping", attrs: { title: "Latence avec le serveur" } });
  private readonly banner = h("div", { class: "banner", attrs: { role: "status", hidden: true } });
  private readonly toasts = h("div", { class: "toasts", attrs: { "aria-live": "assertive" } });
  private readonly pauseBtn = h("button", { class: "bar-btn", attrs: { hidden: true } });
  private readonly pauseVeil = h("div", { class: "pause-veil", attrs: { hidden: true } });
  private readonly accountBtn = h("button", { class: "bar-btn", attrs: { hidden: true, title: "Mon compte" } });
  private readonly adminBtn = h("button", { class: "bar-btn", attrs: { hidden: true } }, "Administration");
  private readonly soundBtn = h("button", { class: "bar-btn", attrs: { title: "Touche M" } });
  private readonly tools = h("div", { class: "bar-tools" });
  private readonly admin = new AdminPanel(this);
  private readonly chat = new ChatDock(this);

  constructor(private readonly root: HTMLElement) {
    const sound = () => (this.soundBtn.textContent = isMuted() ? "Son coupé" : "Son activé");
    this.soundBtn.addEventListener("click", () => {
      setMuted(!isMuted());
      sound();
    });
    sound();
    window.addEventListener("keydown", (e) => {
      if (e.key.toLowerCase() === "m" && !(e.target instanceof HTMLInputElement)) this.soundBtn.click();
    });
    // Lien collé dans l'onglet déjà ouvert : seul le fragment change, la page ne se recharge pas d'elle-même.
    window.addEventListener("hashchange", () => consumeHash() && location.reload());
    this.adminBtn.addEventListener("click", () => this.admin.toggle());
    this.accountBtn.addEventListener("click", () => this.openAccount());
    this.pauseBtn.addEventListener("click", () => {
      const room = this.client?.state.room;
      if (room) this.act({ t: "room.pause", paused: !room.paused });
    });
    root.append(
      h("header", { class: "bar" }, h("img", { attrs: { src: "/logo.svg", alt: "", width: 26, height: 26 } }), h("span", { class: "brand" }, "Tripot"), h("nav", {}, this.tools, this.accountBtn, this.adminBtn, this.pauseBtn, this.soundBtn, this.ping)),
      this.banner,
      this.main,
      this.pauseVeil,
      this.chat.el,
      this.admin.el,
      new PerfPanel().el,
      this.toasts,
    );
    if (import.meta.env.DEV) mountLagPanel(root, (lag) => this.client?.setLag(lag));
  }

  start(): void {
    if (!isUnsupportedDevice()) void this.arrive();
    this.render();
  }

  // --- Shell : ce que les écrans utilisent ---------------------------------------------------

  state(): ClientState | null {
    return this.client?.state ?? null;
  }

  me() {
    const s = this.client?.state;
    return s?.room?.players.find((p) => p.id === s.playerId) ?? null;
  }

  act(a: Parameters<GameClient["act"]>[0]): void {
    this.client?.act(a);
  }

  toast(text: string): void {
    const t = h("div", { class: "toast" }, text);
    this.toasts.append(t);
    while (this.toasts.childElementCount > 4) this.toasts.firstElementChild!.remove();
    setTimeout(() => t.remove(), 3600);
  }

  /** Confirmation explicite avant toute action qui ne se rattrape pas. */
  confirm(title: string, body: string, ok: string, run: () => void): void {
    const close = modal(this.root, "", [
      h("h2", {}, title),
      h("p", {}, body),
      h("div", { class: "row end" }, h("button", { class: "btn", on: { click: () => close() } }, "Annuler"), h("button", { class: "btn danger", on: { click: () => (close(), run()) } }, ok)),
    ]);
  }

  private guide(): void {
    localStorage.setItem(ONBOARDED, "1");
    const close = modal(this.root, "", [
      h("h1", {}, "Bienvenue au Tripot"),
      h(
        "ol",
        { class: "steps" },
        h("li", {}, "Choisis une affiche et ouvre une salle."),
        h("li", {}, "Copie son lien et envoie-le : tes potes arrivent directement à table."),
        h("li", {}, "Règle la partie, puis lance quand tout le monde est prêt."),
      ),
      h("p", { class: "muted" }, "En jeu, « Règles » explique tout."),
      h("div", { class: "row end" }, h("button", { class: "btn primary", on: { click: () => close() } }, "C'est parti")),
    ]);
  }

  /**
   * Le mot de bienvenue, à l'accueil seulement. La salle où l'on entre et la partie qu'on reprend arrivent dans un
   * second message, juste après la connexion : on attend de voir si l'on reste à l'accueil.
   */
  private greet(): void {
    if (localStorage.getItem(ONBOARDED)) return;
    setTimeout(() => {
      if (this.screenKey === "home" && !document.querySelector(".veil") && !localStorage.getItem(ONBOARDED)) this.guide();
    }, store.room() ? 3000 : 1200);
  }

  // --- Entrer, sortir -----------------------------------------------------------------------------

  private stand(gate: Threshold | null): void {
    this.gate = gate;
    this.gateId++;
    this.render();
  }

  /** Qui est là ? Déjà connecté, on entre ; sinon un lien ouvre la création de compte, ou la porte attend. */
  private async arrive(notice = ""): Promise<void> {
    this.stand({ k: "asking" });
    for (let k = 0; ; k++) {
      try {
        return this.stand(await this.threshold(notice));
      } catch (e) {
        // Serveur absent ou débordé : on réessaie, sans rien oublier.
        if (k === 0 && !(e instanceof AccountRefusal)) this.stand({ k: "asking", lost: true });
        await new Promise((r) => setTimeout(r, e instanceof AccountRefusal && e.wait ? e.wait * 1000 : Math.min(5000, 600 * 1.6 ** k)));
      }
    }
  }

  private async threshold(notice: string): Promise<Threshold | null> {
    const { me, empty } = await session();
    const token = store.link();
    if (token) {
      try {
        const link = await ask("link", { token });
        if (link.kind === "password") return { k: "password", token, link };
        return me ? { k: "spare", me } : { k: "signup", token, link };
      } catch (e) {
        if (!(e instanceof AccountRefusal) || e.code !== "link") throw e;
        store.dropLink();
        notice = e.message;
      }
    }
    if (me) {
      if (notice) this.toast(notice);
      this.enter(me);
      return null;
    }
    // Avant les comptes, l'accès tenait à une invitation gardée par le navigateur : elle sert une dernière fois.
    for (const old of store.oldLinks()) {
      const link = await ask("link", { token: old }).catch((e) => {
        if (e instanceof AccountRefusal && e.code === "link") return null;
        throw e;
      });
      if (link) return { k: "signup", token: old, link: { ...link, name: link.name || store.oldName() }, returning: true };
    }
    return { k: "login", notice, empty };
  }

  private enter(me: Me): void {
    this.who = me;
    store.dropLink();
    store.dropOld();
    void this.loadGames();
    this.connect();
  }

  private async loadGames(): Promise<void> {
    while (!this.games) {
      try {
        this.games = (await import("../games/registry.js")).GAME_SCREENS;
      } catch {
        // Réseau coupé pile à ce moment : on réessaie.
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
    this.render();
  }

  private connect(): void {
    if (this.client) return this.client.restart();
    this.client = new GameClient(wsUrl(), { get: store.salon, drop: store.dropSalon }, import.meta.env.DEV ? loadLag() : undefined);
    this.client.subscribe(() => this.render());
    this.client.onAdmin((data) => this.admin.render(data));
    this.client.onLink((l) => this.admin.showLink(l));
    this.client.onError((code, msg) => {
      sfx.error();
      this.toast(msg ?? ERROR_LABELS[code]);
    });
    this.client.connect();
  }

  /** Session finie, ici ou ailleurs : plus rien du compte ne reste à l'écran. */
  private out(): void {
    this.client?.stop();
    this.client = null;
    this.who = null;
    this.admin.close();
    this.closeAccount?.();
  }

  private async leave(everywhere: boolean): Promise<void> {
    this.leaving = true;
    try {
      await ask("logout", { everywhere });
      this.out();
      await this.arrive();
    } catch (e) {
      this.toast((e as Error).message);
    } finally {
      this.leaving = false;
    }
  }

  private openAccount(): void {
    if (!this.who) return;
    this.closeAccount?.();
    this.closeAccount = accountPanel(this.root, this.who, { changed: (me) => (this.who = me), toast: (t) => this.toast(t), leave: (everywhere) => void this.leave(everywhere) });
  }

  // --- Rendu --------------------------------------------------------------------------------------

  private keyOf(s: ClientState | null): string {
    if (isUnsupportedDevice()) return "mobile";
    if (this.gate) return `${this.gate.k === "asking" ? (this.gate.lost ? "lost" : "connecting") : this.gate.k === "spare" ? "spare" : "door"}:${this.gateId}`;
    if (!s || (s.playerId === null && s.status !== "closed")) return "connecting";
    if (s.fatal === "replaced") return "replaced";
    if (s.fatal === "bad_version") return "version";
    if (!s.room) return "home";
    if (s.room.phase === "playing" && !this.games) return "connecting";
    return s.room.phase === "lobby" ? "room" : `game:${s.room.code}:${s.room.game}:${s.room.match}`;
  }

  private render(): void {
    let s = this.state();
    if (s?.fatal === "unauthorized") {
      this.out();
      s = null;
      if (!this.leaving) {
        // Coupé deux fois de suite alors que le cookie semble bon : on s'arrête à la porte.
        const again = Date.now() - this.lastCut < 3000;
        this.lastCut = Date.now();
        if (again) this.gate = { k: "login", notice: "Tu as été déconnecté." };
        else return void this.arrive("Tu as été déconnecté.");
      }
    }

    const key = this.keyOf(s);
    if (key !== this.screenKey) {
      this.screen?.destroy?.();
      this.screenKey = key;
      this.main.dataset.screen = key.split(":")[0];
      this.screen = this.build(key);
      this.main.replaceChildren(this.screen.el);
      this.tools.replaceChildren(...(this.screen.tools ?? []));
    }
    if (s) this.screen?.update?.(s);
    this.renderBar(s);
    this.renderPause(s);
    this.chat.update(s);
    if (!s?.room) return this.joinPending(s);
    if (this.pendingName && this.me()?.host) {
      // On efface avant d'envoyer : act() redéclenche render() immédiatement.
      const name = this.pendingName;
      this.pendingName = null;
      this.act({ t: "room.rename", name });
    }
  }

  /** Lien #room=CODE : on rejoint dès que la connexion est là. */
  private joinPending(s: ClientState | null): void {
    if (s?.status !== "online") return;
    const code = store.takeRoom();
    if (code) this.act({ t: "room.join", code });
  }

  private renderBar(s: ClientState | null): void {
    this.adminBtn.hidden = !s?.admin;
    // En partie, la barre est au jeu : le compte attend à l'accueil et dans la salle.
    this.accountBtn.hidden = !this.who || !!this.gate || s?.room?.phase === "playing";
    this.accountBtn.textContent = this.who?.name ?? "";
    const lost = s?.status === "reconnecting";
    this.banner.hidden = !lost && !s?.stalled;
    this.banner.textContent = lost ? "Connexion perdue. On se reconnecte, tes actions sont gardées." : "Connexion instable.";
    const rtt = s?.status === "online" ? s.rtt : null;
    this.ping.textContent = rtt === null || rtt === undefined ? "" : `${Math.round(rtt)} ms`;
    this.ping.dataset.level = rtt == null || rtt < 120 ? "" : rtt < 240 ? "mid" : "bad";
  }

  /** Pause, commune aux trois jeux : bouton pour l'hôte, voile pour tout le monde. */
  private renderPause(s: ClientState | null): void {
    const room = s?.room;
    const playing = room?.phase === "playing";
    const host = this.me()?.host ?? false;
    this.pauseBtn.hidden = !(playing && host);
    this.pauseBtn.textContent = room?.paused ? "Reprendre" : "Pause";
    // L'hôte peut être connu après la pause (reprise du serveur) : son bouton doit alors apparaître.
    const key = playing && room.paused ? `pause:${host}` : "";
    if (key === this.pauseKey) return;
    this.pauseKey = key;
    this.pauseVeil.hidden = !key;
    this.pauseVeil.replaceChildren(
      h("h1", {}, "Partie en pause"),
      h("p", {}, "Tout est sauvegardé."),
      host ? h("button", { class: "btn primary big", on: { click: () => this.act({ t: "room.pause", paused: false }) } }, "Reprendre la partie") : h("p", { class: "muted" }, "L'hôte relancera la partie."),
    );
  }

  private build(key: string): Screen {
    switch (key.split(":")[0]) {
      case "mobile":
        return this.message("Tripot se joue sur ordinateur", "Ouvre ce lien depuis un PC, avec un clavier et une souris.");
      case "door":
        return doorScreen({
          gate: this.gate as Gate,
          table: !!store.salon(),
          entered: (me) => {
            this.enter(me);
            this.stand(null);
          },
          toLogin: () => {
            store.dropLink();
            this.stand({ k: "login" });
          },
        });
      case "spare": {
        const { me } = this.gate as Extract<Threshold, { k: "spare" }>;
        return this.message("Tu as déjà un compte", `Cette invitation sert à en créer un, et tu es connecté sous le nom de ${me.name}.`, { label: "Continuer", run: () => (this.enter(me), this.stand(null)) }, { label: "Créer un autre compte", run: () => void this.leave(false) });
      }
      case "lost":
        return this.message("Le serveur ne répond pas", "Vérifie ton VPN. On réessaie tout seul.");
      case "connecting":
        return this.message("Connexion…", "");
      case "replaced":
        return this.message("Tu joues ailleurs", "Tripot est ouvert avec ton compte dans un autre onglet ou sur un autre PC.", { label: "Jouer ici", run: () => this.client?.restart() });
      case "version":
        return this.message("Tripot a été mis à jour", "", { label: "Recharger la page", run: () => location.reload() });
      case "home":
        this.greet();
        return homeScreen(this, {
          create: (game: GameId, name) => {
            this.pendingName = name;
            this.act({ t: "room.create", game });
          },
          account: () => this.openAccount(),
          guide: () => this.guide(),
        });
      case "room":
        return roomScreen(this);
      default:
        return this.games![this.client!.state.room!.game]({ client: this.client!, isHost: () => this.me()?.host ?? false, toast: (t) => this.toast(t) });
    }
  }

  private message(title: string, body: string, ...actions: { label: string; run: () => void }[]): Screen {
    return {
      el: h(
        "section",
        { class: "note" },
        h("h1", {}, title),
        body ? h("p", {}, body) : null,
        actions.length ? h("div", { class: "row" }, ...actions.map((a, k) => h("button", { class: k ? "btn big" : "btn primary big", on: { click: a.run } }, a.label))) : null,
      ),
    };
  }
}
