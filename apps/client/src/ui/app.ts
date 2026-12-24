import { ERROR_LABELS, GAME_TITLES, type GameId, type Me, type TableInfo } from "@tripot/shared";
import type { GAME_SCREENS } from "../games/registry.js";
import { isUnsupportedDevice } from "../device.js";
import { warnWithoutGpu } from "../gpu.js";
import { AccountRefusal, ask, session } from "../net/account.js";
import { GameClient, wsUrl, type ClientState } from "../net/client.js";
import { sfx } from "../sound.js";
import { consumeHash, store } from "../storage.js";
import { accountPanel } from "./account.js";
import { AdminPanel } from "./admin.js";
import { HostingPart } from "./hosting.js";
import { ChatDock } from "./chat.js";
import { Corner } from "./corner.js";
import { loadLag, mountLagPanel } from "./devlag.js";
import { h } from "./dom.js";
import { doorScreen, type Gate } from "./door.js";
import { homeScreen } from "./home.js";
import { ClaimCards, awaitingHost, roomCard, roomPage } from "./host.js";
import { modal } from "./kit.js";
import { GameMenu, type MenuGame, type MenuItem } from "./menu.js";
import { PerfPanel } from "./perf-panel.js";
import { PingWatch } from "./ping.js";
import { onFullscreenEscape } from "./pointer.js";
import { dressFromSettings } from "./settings.js";
import { roomScreen } from "./room.js";
import type { Screen, Shell } from "./screen.js";
import { SoundKeys } from "./sound-keys.js";
import { Stats } from "./stats.js";
import { tableDoorScreen } from "./table-door.js";
import { waitScreen } from "./wait.js";

/*
 * La coquille : barre du haut (en partie, le menu Échap), écran courant, chat, administration, messages. Elle choisit
 * l'écran d'après le compte, l'état de la connexion et la salle ; chaque écran se construit une fois et se détruit.
 */

/** Ce qui sépare encore la personne du Tripot. */
type Threshold =
  | Gate
  /** On demande au serveur qui on est. */
  | { k: "asking"; lost?: boolean }
  /** Lien d'une salle, sans compte : un pseudo et on y est. */
  | { k: "table"; token: string; table: TableInfo }
  /** Ce lien ne mène plus nulle part, ou l'hôte a sorti la personne. */
  | { k: "shut"; why: "room_closed" | "kicked" }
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
  /** Entré comme invité, sans compte. */
  private guest = false;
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
  private readonly pauseVeil = h("div", { class: "pause-veil", attrs: { hidden: true } });
  private readonly accountBtn = h("button", { class: "bar-btn", attrs: { hidden: true, title: "Mon compte" } });
  private readonly adminBtn = h("button", { class: "bar-btn", attrs: { hidden: true } }, "Administration");
  private readonly settingsBtn = h("button", { class: "bar-btn", attrs: { hidden: true } }, "Réglages");
  private readonly soundBtn = h("button", { class: "bar-btn", attrs: { title: "Réglages du son (N), couper (M)" } });
  private readonly nav = h("nav", {});
  private readonly corner = new Corner(() => this.menu.open());
  private readonly menu: GameMenu;
  private readonly pingWatch = new PingWatch();
  private readonly admin = new AdminPanel(this);
  private readonly chat = new ChatDock(this);
  private readonly claims = new ClaimCards(this);
  readonly carrierSlot = h("div", { class: "carrier", attrs: { hidden: true } });
  private readonly hosting = new HostingPart(this, this.carrierSlot);
  /** Partie hébergée par un joueur : chargé seulement quand le site le permet. */
  private carrier: import("./carrier.js").CarrierPart | null = null;
  private carrierAsked = false;

  constructor(private readonly root: HTMLElement) {
    dressFromSettings();
    this.menu = new GameMenu({
      root,
      game: () => this.state()?.room?.game ?? null,
      screen: () => (this.playing ? (this.screen as unknown as MenuGame) : null),
      title: () => GAME_TITLES[this.state()!.room!.game],
      room: { card: () => roomCard(this), page: () => roomPage(this), leads: () => this.me()?.host ?? false },
      extra: () => this.menuExtra(),
      leave: () => this.act({ t: "room.leave" }),
    });
    // Lien collé dans l'onglet déjà ouvert : seul le fragment change, la page ne se recharge pas d'elle-même.
    window.addEventListener("hashchange", () => consumeHash() && location.reload());
    this.adminBtn.addEventListener("click", () => this.admin.toggle());
    this.accountBtn.addEventListener("click", () => this.openAccount());
    this.settingsBtn.addEventListener("click", () => this.menu.openSettings());
    this.soundBtn.addEventListener("click", () => this.menu.openSettings("son"));
    new SoundKeys({
      open: () => (this.menu.isOpen ? this.menu.close() : this.menu.openSettings("son")),
      // Barre cachée : sans ce mot, couper le son au clavier ne se verrait pas.
      muted: (muted) => this.playing && this.toast(muted ? "Son coupé" : "Son remis"),
      label: (text) => (this.soundBtn.textContent = text),
    });
    window.addEventListener("keydown", (e) => this.onEscape(e));
    // Échap a fait sortir du plein écran sans que la page voie la touche.
    onFullscreenEscape(() => this.playing && this.menu.open());
    root.append(
      h("header", { class: "bar" }, h("img", { attrs: { src: "/logo.svg", alt: "", width: 26, height: 26 } }), h("span", { class: "brand" }, "Tripot"), this.banner, this.nav),
      this.main,
      this.pauseVeil,
      this.corner.el,
      this.chat.el,
      this.admin.el,
      new PerfPanel().el,
      new Stats(() => (this.state()?.status === "online" ? this.state()!.rtt : null)).el,
      this.claims.el,
      this.toasts,
    );
    this.dress();
    if (import.meta.env.DEV) mountLagPanel(root, (lag) => this.client?.setLag(lag));
  }

  start(): void {
    if (!isUnsupportedDevice()) {
      void this.arrive();
      warnWithoutGpu((text, ms) => this.toast(text, ms));
    }
    this.render();
  }

  // --- Shell : ce que les écrans utilisent ---------------------------------------------------

  state(): ClientState | null {
    return this.client?.state ?? null;
  }

  me() {
    const s = this.client?.state;
    const is = (p: { id: string }) => p.id === s?.playerId;
    const waiting = s?.room?.waiting.find(is);
    return s?.room?.players.find(is) ?? (waiting ? { ...waiting, ready: false } : null);
  }

  act(a: Parameters<GameClient["act"]>[0]): void {
    this.client?.act(a);
  }

  toast(text: string, ms = 3600): void {
    const t = h("div", { class: "toast" }, text);
    // Il s'efface dans ses 400 dernières millisecondes (voir .toast).
    t.style.animationDelay = `0s, ${ms - 400}ms`;
    this.toasts.append(t);
    while (this.toasts.childElementCount > 4) this.toasts.firstElementChild!.remove();
    setTimeout(() => t.remove(), ms);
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
        h("li", {}, "Copie son lien et envoie-le : tes potes choisissent un pseudo et sont à table, sans compte."),
        h("li", {}, "Règle la partie, puis lance quand tout le monde est prêt."),
      ),
      h("p", { class: "muted" }, "En jeu, « Règles » ou « Commandes » explique tout."),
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
    const { me, empty, guest } = await session();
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
    const salon = store.salon();
    if (salon) {
      try {
        const table = await ask("table", { token: salon });
        if (table.seat === null) return { k: "table", token: salon, table };
        this.enterAsGuest();
        return null;
      } catch (e) {
        if (!(e instanceof AccountRefusal) || (e.code !== "room_closed" && e.code !== "kicked")) throw e;
        store.dropSalon();
        // Le lien a été changé, mais ce navigateur a gardé sa place.
        if (!guest || e.code === "kicked") return { k: "shut", why: e.code };
      }
    }
    if (guest) {
      this.enterAsGuest();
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

  private enterAsGuest(): void {
    this.guest = true;
    void this.loadGames();
    this.connect();
  }

  private enter(me: Me): void {
    this.guest = false;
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
    this.client = new GameClient(wsUrl(), { get: store.salon, drop: () => this.guest || store.dropSalon() }, import.meta.env.DEV ? loadLag() : undefined);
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
    this.guest = false;
    this.admin.close();
    this.menu.close();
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
    if (this.gate) return `${this.gate.k === "asking" ? (this.gate.lost ? "lost" : "connecting") : this.gate.k === "spare" || this.gate.k === "shut" ? this.gate.k : this.gate.k === "table" ? "tabledoor" : "door"}:${this.gateId}`;
    if (!s || (s.playerId === null && s.status !== "closed")) return "connecting";
    if (s.fatal === "replaced") return "replaced";
    if (s.fatal === "bad_version") return "version";
    // Un invité n'a pas d'accueil : hors de sa salle, il est sur le point d'être reconduit.
    if (!s.room) return s.guest ? "connecting" : s.admin ? "home" : "lounge";
    if (s.room.waiting.some((p) => p.id === s.playerId && (s.room!.phase === "playing" || !p.host))) return "waiting";
    if (s.room.phase === "playing" && !this.games) return "connecting";
    return s.room.phase === "lobby" ? "room" : `game:${s.room.code}:${s.room.game}:${s.room.match}`;
  }

  private render(): void {
    let s = this.state();
    if (s?.fatal === "unauthorized") {
      const guest = this.guest;
      this.out();
      s = null;
      if (!this.leaving) {
        // Coupé deux fois de suite alors que le cookie semble bon : on s'arrête à la porte.
        const again = Date.now() - this.lastCut < 3000;
        this.lastCut = Date.now();
        if (guest && !again) return void this.arrive();
        if (again) this.gate = { k: "login", notice: "Tu as été déconnecté." };
        else return void this.arrive("Tu as été déconnecté.");
      }
    }

    // Un invité sort de la salle : la porte, ou ce qui vient de se passer.
    if (s?.fatal === "left" || s?.fatal === "room_full") {
      this.out();
      return void this.arrive();
    }
    if (s?.fatal === "kicked" || s?.fatal === "room_closed") {
      const why = s.fatal;
      this.out();
      store.dropSalon();
      return this.stand({ k: "shut", why });
    }

    const key = this.keyOf(s);
    if (key !== this.screenKey) {
      // Les réglages ouverts dans la salle restent quand la partie commence ; le menu d'une partie finie, non.
      if (this.playing) this.menu.close();
      this.screen?.destroy?.();
      this.screenKey = key;
      this.main.dataset.screen = key.split(":")[0];
      this.screen = this.build(key);
      this.main.replaceChildren(this.screen.el);
      this.dress();
    }
    if (s) this.screen?.update?.(s);
    this.renderBar(s);
    this.renderPause(s);
    this.chat.update(s);
    this.menu.update();
    this.claims.update(s?.room ?? null);
    this.renderCarrier(s);
    if (!s?.room) return this.joinPending(s);
    if (this.pendingName && this.me()?.host) {
      // On efface avant d'envoyer : act() redéclenche render() immédiatement.
      const name = this.pendingName;
      this.pendingName = null;
      this.act({ t: "room.rename", name });
    }
  }

  private renderCarrier(s: ClientState | null): void {
    this.hosting.update(s);
    if (this.carrier) return this.carrier.update(s);
    if (!s?.room?.carry || this.carrierAsked) return;
    this.carrierAsked = true;
    import("./carrier.js").then(
      (m) => {
        this.carrier = new m.CarrierPart(this, () => this.client);
        this.root.append(...this.carrier.els);
        this.render();
      },
      // Réseau coupé pile à ce moment : au prochain changement.
      () => (this.carrierAsked = false),
    );
  }

  /** Lien #room=CODE : on rejoint dès que la connexion est là. */
  private joinPending(s: ClientState | null): void {
    if (s?.status !== "online" || s.guest) return;
    const code = store.takeRoom();
    if (code) this.act({ t: "room.join", code });
  }

  private get playing(): boolean {
    return this.screenKey.startsWith("game:");
  }

  /** En partie, la barre s'efface : tout est dans le menu. */
  private dress(): void {
    this.root.classList.toggle("playing", this.playing);
    if (!this.playing) this.nav.replaceChildren(this.settingsBtn, this.accountBtn, this.adminBtn, this.soundBtn, this.ping);
  }

  /** Ce que le menu ajoute pour qui mène la salle, et pour qui tient le site. */
  private menuExtra(): MenuItem[] {
    const s = this.state();
    return [
      ...(this.me()?.host ? [{ label: s?.room?.paused ? "Relancer la partie" : "Mettre en pause", run: () => this.act({ t: "room.pause", paused: !this.state()?.room?.paused }) }] : []),
      ...(s?.admin ? [{ label: "Administration", run: () => this.admin.toggle() }] : []),
    ];
  }

  /** Échap, en partie : l'administration se ferme, puis le jeu referme ce qu'il a ouvert, et le menu s'ouvre. Menu et fenêtres ont déjà pris le leur. */
  private onEscape(e: KeyboardEvent): void {
    if (e.key !== "Escape" || e.repeat || !this.playing || (e.target instanceof HTMLInputElement && e.target.type === "text")) return;
    if (!this.admin.el.hidden) this.admin.close();
    else if (!this.screen?.escape?.()) this.menu.open();
  }

  private renderBar(s: ClientState | null): void {
    this.adminBtn.hidden = !s?.admin;
    // Rôle retiré pendant que le panneau était ouvert.
    if (!s?.admin) this.admin.close();
    // En partie, la barre est au jeu : le compte attend à l'accueil et dans la salle.
    this.accountBtn.hidden = !this.who || !!this.gate || s?.room?.phase === "playing";
    this.settingsBtn.hidden = !!this.gate;
    this.accountBtn.textContent = this.who?.name ?? "";
    const lost = s?.status === "reconnecting";
    // D'abord un petit signe, sans un mot : la plupart des pics sont finis avant qu'on ait lu.
    const cut = lost || (s?.status === "online" && s.health === "coupé");
    this.banner.hidden = !cut && !(s?.status === "online" && s.health === "retard");
    this.banner.classList.toggle("sign", !cut);
    this.banner.textContent = !cut ? "" : lost ? "Reconnexion en cours" : "Connexion instable";
    const rtt = s?.status === "online" ? s.rtt : null;
    this.ping.textContent = rtt === null || rtt === undefined ? "" : `${Math.round(rtt)} ms`;
    const level = rtt == null || rtt < 120 ? "" : rtt < 240 ? "mid" : "bad";
    this.ping.dataset.level = level;
    const slow = this.pingWatch.read(rtt ?? null, performance.now());
    this.corner.network(this.banner.hidden ? (slow ? `Ping ${Math.round(rtt!)}\u00a0ms` : "") : this.banner.textContent!);
  }

  /** Pause, commune à tous les jeux : bouton pour l'hôte, voile pour tout le monde. */
  private renderPause(s: ClientState | null): void {
    // Coupée pour de bon, la page n'a plus de partie : le voile ne doit pas couvrir ce qu'on lui dit de faire.
    const room = s?.fatal ? undefined : s?.room;
    const playing = room?.phase === "playing";
    const host = this.me()?.host ?? false;
    // L'hôte peut être connu après la pause (reprise du serveur) : son bouton doit alors apparaître.
    // Qui attend la partie suivante a son propre écran.
    const outside = !host && !!room?.waiting.some((p) => p.id === s?.playerId);
    const away = room ? awaitingHost(room, "La partie reprendra") : "";
    const key = playing && room.paused && !outside ? `pause:${host}:${away}` : "";
    if (key === this.pauseKey) return;
    this.pauseKey = key;
    this.pauseVeil.hidden = !key;
    this.pauseVeil.replaceChildren(
      h("h1", {}, "Partie en pause"),
      h("p", {}, "Tout est sauvegardé."),
      host ? h("button", { class: "btn primary big", on: { click: () => this.act({ t: "room.pause", paused: false }) } }, "Reprendre la partie") : h("p", { class: "muted" }, away || "L'hôte relancera la partie."),
      ...(away && !host ? [h("p", { class: "muted" }, "Tu peux fermer cette page : ta place t'attend, dans ce navigateur."), h("button", { class: "link", on: { click: () => this.confirm("Quitter la partie ?", "Tu perds ta place dans cette partie.", "Quitter", () => this.act({ t: "room.leave" })) } }, "Quitter la partie")] : []),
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
      case "tabledoor": {
        const { token, table } = this.gate as Extract<Threshold, { k: "table" }>;
        return tableDoorScreen({
          token,
          table,
          entered: () => {
            this.enterAsGuest();
            this.stand(null);
          },
          lost: (e) => {
            store.dropSalon();
            this.stand({ k: "shut", why: e.code === "kicked" ? "kicked" : "room_closed" });
          },
          toLogin: () => this.stand({ k: "login" }),
        });
      }
      case "shut": {
        const kicked = (this.gate as Extract<Threshold, { k: "shut" }>).why === "kicked";
        const login = { label: "J'ai un compte", run: () => this.stand({ k: "login" }) };
        return kicked ? this.message("Tu as été retiré de la salle", "C'est une décision de l'hôte. Vois avec lui.", login) : this.message("Cette salle est fermée", "Demande un nouveau lien.", login);
      }
      case "lounge":
        return this.message("Demande un lien à un admin", "Les salles sont ouvertes par les administrateurs. Avec leur lien, tu arrives directement à table.");
      case "waiting":
        return waitScreen(this);
      case "spare": {
        const { me } = this.gate as Extract<Threshold, { k: "spare" }>;
        return this.message("Tu as déjà un compte", `Cette invitation sert à en créer un, et tu es connecté sous le nom de ${me.name}.`, { label: "Continuer", run: () => (this.enter(me), this.stand(null)) }, { label: "Créer un autre compte", run: () => void this.leave(false) });
      }
      case "lost":
        return this.message("Le serveur ne répond pas", "Vérifie ton VPN. On réessaie tout seul.");
      case "connecting":
        return this.message("Connexion…", "");
      case "replaced":
        return this.message("Tu joues ailleurs", "Tripot est ouvert à ta place dans un autre onglet ou sur un autre PC.", { label: "Jouer ici", run: () => this.client?.restart() });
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
        return this.games![this.client!.state.room!.game]({ client: this.client!, isHost: () => this.me()?.host ?? false, toast: (t) => this.toast(t), menu: this.menu });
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
