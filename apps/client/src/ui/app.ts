import { ERROR_LABELS, sanitizeName, type GameId } from "@tripot/shared";
import { GAME_SCREENS } from "../games/registry.js";
import { isUnsupportedDevice } from "../device.js";
import { GameClient, wsUrl, type ClientState } from "../net/client.js";
import { isMuted, setMuted, sfx } from "../sound.js";
import { extractInvite, store } from "../storage.js";
import { AdminPanel } from "./admin.js";
import { ChatDock } from "./chat.js";
import { loadLag, mountLagPanel } from "./devlag.js";
import { h } from "./dom.js";
import { homeScreen } from "./home.js";
import { modal } from "./kit.js";
import { PerfPanel } from "./perf-panel.js";
import { roomScreen } from "./room.js";
import type { Screen, Shell } from "./screen.js";

/*
 * La coquille : barre du haut, écran courant, chat, administration, messages. Elle choisit l'écran
 * d'après l'état de la connexion et de la salle ; chaque écran se construit une fois et se détruit.
 */

const ONBOARDED = "tripot.onboarded";

export class App implements Shell {
  private client: GameClient | null = null;
  private screen: Screen | null = null;
  private screenKey = "";
  private pauseKey = "";
  private editName = false;
  private inviteError = "";
  /** Nom choisi à la création, appliqué dès que la salle existe. */
  private pendingName: string | null = null;

  private readonly main = h("main", { class: "screen" });
  private readonly ping = h("span", { class: "ping", attrs: { title: "Latence avec le serveur" } });
  private readonly banner = h("div", { class: "banner", attrs: { role: "status", hidden: true } });
  private readonly toasts = h("div", { class: "toasts", attrs: { "aria-live": "assertive" } });
  private readonly pauseBtn = h("button", { class: "bar-btn", attrs: { hidden: true } });
  private readonly pauseVeil = h("div", { class: "pause-veil", attrs: { hidden: true } });
  private readonly adminBtn = h("button", { class: "bar-btn", attrs: { hidden: true } }, "Administration");
  private readonly soundBtn = h("button", { class: "bar-btn", attrs: { title: "Touche M" } });
  private readonly tools = h("div", { class: "bar-tools" });
  private readonly admin = new AdminPanel(this);
  private readonly chat = new ChatDock(this);

  constructor(
    private readonly root: HTMLElement,
    private pendingRoom: string | null,
  ) {
    const sound = () => (this.soundBtn.textContent = isMuted() ? "Son coupé" : "Son activé");
    this.soundBtn.addEventListener("click", () => {
      setMuted(!isMuted());
      sound();
    });
    sound();
    window.addEventListener("keydown", (e) => {
      if (e.key.toLowerCase() === "m" && !(e.target instanceof HTMLInputElement)) this.soundBtn.click();
    });
    this.adminBtn.addEventListener("click", () => this.admin.toggle());
    this.pauseBtn.addEventListener("click", () => {
      const room = this.client?.state.room;
      if (room) this.act({ t: "room.pause", paused: !room.paused });
    });
    root.append(
      h("header", { class: "bar" }, h("img", { attrs: { src: "/logo.svg", alt: "", width: 26, height: 26 } }), h("span", { class: "brand" }, "Tripot"), h("nav", {}, this.tools, this.adminBtn, this.pauseBtn, this.soundBtn, this.ping)),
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
    const ok = !isUnsupportedDevice();
    if (ok && !localStorage.getItem(ONBOARDED)) this.guide();
    if (ok) this.connect();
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
      h("p", { class: "muted" }, "En jeu, Espace fait l'action principale et « Règles » explique tout."),
      h("div", { class: "row end" }, h("button", { class: "btn primary", on: { click: () => close() } }, "C'est parti")),
    ]);
  }

  // --- Connexion --------------------------------------------------------------------------------

  private connect(): void {
    const auth = store.auth();
    const name = sanitizeName(store.name());
    if (!auth || !name) return;
    if (this.client) return this.client.restart({ auth, name });
    this.client = new GameClient(wsUrl(), auth, name, import.meta.env.DEV ? loadLag() : undefined);
    this.client.subscribe(() => this.render());
    this.client.onAdmin((data) => this.admin.render(data));
    this.client.onError((code, msg) => {
      sfx.error();
      this.toast(msg ?? ERROR_LABELS[code]);
    });
    this.client.connect();
  }

  // --- Rendu --------------------------------------------------------------------------------------

  private keyOf(s: ClientState | null): string {
    if (isUnsupportedDevice()) return "mobile";
    if (!store.auth()) return "invite";
    if (this.editName || !sanitizeName(store.name())) return "name";
    if (!s || (s.playerId === null && s.status !== "closed")) return "connecting";
    if (s.fatal === "replaced") return "replaced";
    if (s.fatal === "bad_version") return "version";
    if (!s.room) return "home";
    return s.room.phase === "lobby" ? "room" : `game:${s.room.code}:${s.room.game}:${s.room.match}`;
  }

  private render(): void {
    let s = this.state();
    if (s?.fatal === "unauthorized") {
      store.clearInvite();
      store.clearSalon();
      this.inviteError = "Ce lien n'est plus valable. Demandes-en un nouveau.";
      this.client = null;
      s = null;
    } else if (s?.fatal === "name_invalid") this.editName = true;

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
    // Lien régénéré par l'hôte : on garde le nouveau pour les reconnexions.
    if (store.salon() && store.salon() !== s.room.salon && s.status === "online") store.setSalon(s.room.salon);
    if (this.pendingName && this.me()?.host) {
      // On efface avant d'envoyer : act() redéclenche render() immédiatement.
      const name = this.pendingName;
      this.pendingName = null;
      this.act({ t: "room.rename", name });
    }
  }

  /** Lien #room=CODE : on rejoint dès que la connexion est là. */
  private joinPending(s: ClientState | null): void {
    if (s?.status !== "online" || !this.pendingRoom) return;
    const code = this.pendingRoom;
    this.pendingRoom = null;
    this.act({ t: "room.join", code });
  }

  private renderBar(s: ClientState | null): void {
    this.adminBtn.hidden = !s?.admin;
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
      case "invite":
        return this.askInvite();
      case "name":
        return this.askName();
      case "connecting":
        return this.message("Connexion…", "");
      case "replaced":
        return this.message("Tu joues dans un autre onglet", "", { label: "Jouer ici", run: () => this.client?.restart() });
      case "version":
        return this.message("Tripot a été mis à jour", "", { label: "Recharger la page", run: () => location.reload() });
      case "home":
        return homeScreen(this, {
          create: (game: GameId, name) => {
            this.pendingName = name;
            this.act({ t: "room.create", game });
          },
          rename: () => {
            this.editName = true;
            this.render();
          },
          guide: () => this.guide(),
        });
      case "room":
        return roomScreen(this);
      default:
        return GAME_SCREENS[this.client!.state.room!.game]({ client: this.client!, isHost: () => this.me()?.host ?? false, toast: (t) => this.toast(t) });
    }
  }

  private message(title: string, body: string, action?: { label: string; run: () => void }): Screen {
    return { el: h("section", { class: "note" }, h("h1", {}, title), body ? h("p", {}, body) : null, action ? h("button", { class: "btn primary big", on: { click: action.run } }, action.label) : null) };
  }

  /** Une question, un champ : lien d'invitation, pseudo. `submit` rend un message d'erreur, ou null. */
  private ask(title: string, body: string, input: HTMLInputElement, ok: string, submit: () => string | null, error = ""): Screen {
    const err = h("p", { class: "error", attrs: { role: "alert" } }, error);
    const go = (e?: Event) => {
      e?.preventDefault();
      err.textContent = submit() ?? "";
    };
    input.addEventListener("paste", () => setTimeout(go, 0));
    queueMicrotask(() => input.select());
    return { el: h("section", { class: "note" }, h("h1", {}, title), h("p", {}, body), h("form", { class: "row", on: { submit: go } }, input, h("button", { class: "btn primary", attrs: { type: "submit" } }, ok)), err) };
  }

  private askInvite(): Screen {
    const input = h("input", { attrs: { placeholder: "Ton lien d'invitation", autocomplete: "off", spellcheck: "false", "aria-label": "Lien d'invitation" } });
    return this.ask(
      "On entre sur invitation",
      "Ouvre le lien reçu, ou colle-le ici. Tu héberges ? Il s'affiche dans la console du serveur.",
      input,
      "Entrer",
      () => {
        const t = extractInvite(input.value);
        if (!t) return "Ce n'est pas un lien d'invitation.";
        if (t.kind === "salon") store.setSalon(t.token);
        else store.setInvite(t.token);
        this.inviteError = "";
        this.connect();
        this.render();
        return null;
      },
      this.inviteError,
    );
  }

  private askName(): Screen {
    const input = h("input", { attrs: { placeholder: "Ton pseudo", maxlength: 16, autocomplete: "nickname", "aria-label": "Pseudo" } });
    input.value = store.name();
    return this.ask("Comment on t'appelle ?", "C'est le nom que verront les autres joueurs.", input, "Entrer", () => {
      const name = sanitizeName(input.value);
      if (!name) return ERROR_LABELS.name_invalid;
      store.setName(name);
      this.editName = false;
      this.connect();
      this.render();
      return null;
    });
  }
}
