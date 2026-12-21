import {
  ERROR_LABELS,
  GAMES,
  GAME_IDS,
  SETTINGS_FIELDS,
  sanitizeName,
  normalizeRoomCode,
  type AnySettings,
  type GameId,
  type RoomView,
  type SettingField,
} from "@tripot/shared";
import { GAME_SCREENS } from "../games/registry.js";
import { DemoScene } from "../demo/scene.js";
import { isMuted, setMuted, sfx } from "../sound.js";
import { isUnsupportedDevice } from "../device.js";
import { GameClient, wsUrl, type ClientState } from "../net/client.js";
import { extractInvite, store } from "../storage.js";
import { loadLag, mountLagPanel } from "./devlag.js";
import { clear, h, hex } from "./dom.js";

interface Screen {
  el: HTMLElement;
  update?(s: ClientState): void;
  destroy?(): void;
}

export class App {
  private client: GameClient | null = null;
  private screen: Screen | null = null;
  private screenKey = "";
  private readonly main = h("main", { class: "screen" });
  private readonly ping = h("div", { class: "ping", attrs: { role: "status" } });
  private readonly banner = h("div", { class: "banner", attrs: { role: "status", "aria-live": "polite" } });
  private readonly toasts = h("div", { class: "toasts", attrs: { "aria-live": "assertive" } });
  private readonly pauseBtn = h("button", { class: "mute", attrs: { hidden: true, title: "Mettre la partie en pause (hôte)" } });
  private readonly pauseOverlay = h("div", { class: "pause-overlay", attrs: { hidden: true } });
  private demo = false;
  private editName = false;
  private inviteError: string | null = null;

  constructor(
    private readonly root: HTMLElement,
    private pendingRoom: string | null,
  ) {
    const mute = h("button", { class: "mute", attrs: { "aria-label": "Couper le son", title: "Son (M)" } });
    const syncMute = () => {
      mute.textContent = isMuted() ? "son coupé" : "son";
      mute.classList.toggle("off", isMuted());
    };
    mute.addEventListener("click", () => {
      setMuted(!isMuted());
      syncMute();
    });
    window.addEventListener("keydown", (e) => {
      if (e.key.toLowerCase() === "m" && !(e.target instanceof HTMLInputElement)) mute.click();
    });
    syncMute();
    root.append(
      h("header", { class: "topbar" }, h("div", { class: "brand" }, h("span", { class: "brand-dot" }), "Tripot"), h("div", { class: "row" }, this.pauseBtn, mute, this.ping)),
      this.pauseOverlay,
      this.banner,
      this.main,
      this.toasts,
    );
    this.pauseBtn.addEventListener("click", () => {
      const room = this.client?.state.room;
      if (room) this.client?.act({ t: "room.pause", paused: !room.paused });
    });
    if (import.meta.env.DEV) mountLagPanel(root, (lag) => this.client?.setLag(lag));
  }

  start(): void {
    if (!isUnsupportedDevice() && store.auth() && sanitizeName(store.name())) this.connect();
    this.render();
  }

  private connect(): void {
    const auth = store.auth();
    const name = sanitizeName(store.name());
    if (!auth || !name) return;
    if (this.client) {
      this.client.restart({ auth, name });
      return;
    }
    this.client = new GameClient(wsUrl(), auth, name, import.meta.env.DEV ? loadLag() : undefined);
    this.client.subscribe(() => this.render());
    this.client.onError((code, msg) => {
      sfx.error();
      this.toast(msg ?? ERROR_LABELS[code]);
    });
    this.client.connect();
  }

  private toast(text: string): void {
    const t = h("div", { class: "toast" }, text);
    this.toasts.append(t);
    setTimeout(() => t.classList.add("out"), 3200);
    setTimeout(() => t.remove(), 3600);
  }

  private render(): void {
    const s = this.client?.state;
    this.renderHud(s);

    if (s?.fatal === "unauthorized") {
      store.clearInvite();
      store.clearSalon();
      this.inviteError = "Ce lien n'est plus valide (invitation révoquée ou salon fermé). Demande un nouveau lien.";
      this.client = null;
    } else if (s?.fatal === "name_invalid") {
      this.editName = true;
    }

    let key: string;
    if (isUnsupportedDevice()) key = "mobile";
    else if (!store.auth()) key = "invite";
    else if (this.editName || !sanitizeName(store.name())) key = "name";
    else if (!s || (s.playerId === null && s.status !== "closed")) key = "connecting";
    else if (s.fatal === "replaced") key = "replaced";
    else if (s.fatal === "bad_version") key = "version";
    else if (this.demo) key = "demo";
    else if (!s.room) key = "home";
    else if (s.room.phase === "lobby") key = `room`;
    else key = `${GAME_SCREENS[s.room.game] ? "game" : "playing"}:${s.room.code}`;

    if (key !== this.screenKey) {
      this.screen?.destroy?.();
      clear(this.main);
      this.screenKey = key;
      this.screen = this.build(key);
      this.main.append(this.screen.el);
      this.main.dataset.screen = key.split(":")[0];
    }
    // Lien de salon régénéré par l'hôte : on garde le nouveau pour les reconnexions.
    if (s?.room && store.salon() && store.salon() !== s.room.salon && s.status === "online") store.setSalon(s.room.salon);
    if (s) this.screen?.update?.(s);
    this.renderPause(s);

    // Lien #room=CODE : on rejoint automatiquement une fois connecté.
    if (s?.status === "online" && !s.room && this.pendingRoom) {
      const code = this.pendingRoom;
      this.pendingRoom = null;
      this.client?.act({ t: "room.join", code });
    }
  }

  /** Pause (commune à tous les jeux) : bouton pour l'hôte, voile pour tout le monde. */
  private renderPause(s: ClientState | undefined): void {
    const room = s?.room;
    const playing = room?.phase === "playing" && !!GAME_SCREENS[room.game] && !this.demo;
    const host = this.me()?.host ?? false;
    this.pauseBtn.hidden = !(playing && host);
    this.pauseBtn.textContent = room?.paused ? "reprendre" : "pause";
    const show = playing && !!room?.paused;
    if (show === !this.pauseOverlay.hidden) return;
    this.pauseOverlay.hidden = !show;
    clear(this.pauseOverlay);
    if (!show) return;
    this.pauseOverlay.append(
      h(
        "div",
        { class: "card center" },
        h("h1", { class: "display" }, "Partie en pause"),
        h("p", { class: "muted" }, "Tout est sauvegardé. On reprend quand tout le monde est là."),
        host
          ? h("button", { class: "btn primary", on: { click: () => this.client?.act({ t: "room.pause", paused: false }) } }, "Reprendre la partie")
          : h("p", { class: "muted" }, "L'hôte relancera la partie."),
      ),
    );
  }

  private renderHud(s: ClientState | undefined): void {
    clear(this.ping);
    clear(this.banner);
    this.banner.hidden = true;
    if (!s) return;
    if (s.status === "online" && s.rtt !== null) {
      const level = s.stalled ? "bad" : s.rtt < 100 ? "good" : s.rtt < 220 ? "mid" : "bad";
      this.ping.dataset.level = level;
      this.ping.append(h("span", { class: "ping-dot" }), `${Math.round(s.rtt)} ms`);
      this.ping.title = `RTT lissé ${Math.round(s.rtt)} ms · gigue ${Math.round(s.jitter)} ms`;
    } else if (s.status === "reconnecting" || s.status === "connecting") {
      this.ping.dataset.level = "bad";
      this.ping.append(h("span", { class: "ping-dot" }), "…");
    }
    if (s.status === "reconnecting") {
      this.banner.hidden = false;
      this.banner.append("Connexion perdue, reconnexion en cours… tes actions sont gardées.");
    } else if (s.stalled) {
      this.banner.hidden = false;
      this.banner.append("Connexion instable.");
    }
  }

  private build(key: string): Screen {
    switch (key.split(":")[0]) {
      case "mobile":
        return this.message("Tripot se joue sur ordinateur", "Ouvre ce lien depuis un PC avec clavier et souris.");
      case "invite":
        return this.inviteScreen();
      case "name":
        return this.nameScreen();
      case "connecting":
        return this.message("Connexion…", "");
      case "replaced":
        return this.message("Session ouverte ailleurs", "Tu joues depuis un autre onglet.", {
          label: "Jouer ici",
          run: () => this.client?.restart(),
        });
      case "version":
        return this.message("Nouvelle version disponible", "", { label: "Recharger", run: () => location.reload() });
      case "home":
        return this.homeScreen();
      case "room":
        return this.roomScreen();
      case "demo":
        return this.sceneScreen(null);
      case "game": {
        const factory = GAME_SCREENS[this.client!.state.room!.game]!;
        const scr = factory({ client: this.client!, isHost: () => this.me()?.host ?? false, toast: (t) => this.toast(t) });
        return { el: scr.el, update: (st) => scr.update(st), destroy: () => scr.destroy() };
      }
      default:
        return this.sceneScreen(this.client?.state.room ?? null);
    }
  }

  private message(title: string, body: string, action?: { label: string; run: () => void }): Screen {
    return {
      el: h(
        "section",
        { class: "card center" },
        h("h1", {}, title),
        body ? h("p", { class: "muted" }, body) : null,
        action ? h("button", { class: "btn primary", on: { click: action.run } }, action.label) : null,
      ),
    };
  }

  private inviteScreen(): Screen {
    const input = h("input", { attrs: { placeholder: "Colle ton lien d'invitation", autocomplete: "off", spellcheck: "false" } });
    const err = h("p", { class: "error" }, this.inviteError ?? "");
    const submit = () => {
      const t = extractInvite(input.value);
      if (!t) {
        err.textContent = "Lien non reconnu.";
        return;
      }
      if (t.kind === "salon") store.setSalon(t.token);
      else store.setInvite(t.token);
      this.inviteError = null;
      this.connect();
      this.render();
    };
    input.addEventListener("keydown", (e) => e.key === "Enter" && submit());
    input.addEventListener("paste", () => setTimeout(submit, 0));
    setTimeout(() => input.focus(), 0);
    return {
      el: h(
        "section",
        { class: "card center" },
        h("h1", {}, "Sur invitation"),
        h("p", { class: "muted" }, "Tripot est privé. Ouvre le lien reçu, ou colle-le ici."),
        h("p", { class: "muted small" }, "Tu héberges ? Le lien d'hôte s'affiche dans la console du serveur (`pnpm invite host` pour en générer un)."),
        input,
        err,
      ),
    };
  }

  private nameScreen(): Screen {
    const input = h("input", { attrs: { placeholder: "Ton pseudo", maxlength: 16, autocomplete: "nickname" } });
    input.value = store.name();
    const err = h("p", { class: "error" });
    const submit = () => {
      const name = sanitizeName(input.value);
      if (!name) {
        err.textContent = ERROR_LABELS.name_invalid;
        return;
      }
      store.setName(name);
      this.editName = false;
      this.connect();
      this.render();
    };
    input.addEventListener("keydown", (e) => e.key === "Enter" && submit());
    setTimeout(() => input.select(), 0);
    return {
      el: h(
        "section",
        { class: "card center" },
        h("h1", {}, "Comment on t'appelle ?"),
        h("div", { class: "row" }, input, h("button", { class: "btn primary", on: { click: submit } }, "Entrer")),
        err,
      ),
    };
  }

  private homeScreen(): Screen {
    const hello = h("h1", { class: "display" });
    const games = h(
      "div",
      { class: "games" },
      ...GAME_IDS.map((id, i) =>
        h(
          "button",
          {
            class: `game-card g${i}`,
            on: { click: () => this.client?.act({ t: "room.create", game: id }) },
          },
          h("span", { class: "game-kind" }, GAMES[id].kind === "board" ? "Plateau" : "Temps réel"),
          h("span", { class: "game-name" }, GAMES[id].name),
          h("span", { class: "game-tag" }, GAMES[id].tagline),
          h("span", { class: "game-cta" }, "Créer un salon →"),
        ),
      ),
    );
    const code = h("input", {
      class: "code-input",
      attrs: { placeholder: "CODE", maxlength: 7, autocomplete: "off", spellcheck: "false", "aria-label": "Code du salon" },
    });
    code.addEventListener("input", () => {
      code.value = code.value.toUpperCase();
      const c = normalizeRoomCode(code.value);
      if (c) {
        this.client?.act({ t: "room.join", code: c });
        code.value = "";
      }
    });
    return {
      el: h(
        "section",
        { class: "home" },
        hello,
        h("p", { class: "muted" }, "Choisis un jeu pour ouvrir un salon, ou entre le code d'un pote."),
        games,
        h(
          "div",
          { class: "home-foot" },
          h("label", { class: "join" }, "Rejoindre", code),
          h(
            "div",
            { class: "row" },
            h("button", { class: "btn ghost", on: { click: () => ((this.editName = true), this.render()) } }, "Changer de pseudo"),
            h("button", { class: "btn ghost", on: { click: () => ((this.demo = true), this.render()) } }, "Banc d'essai 60 fps"),
          ),
        ),
      ),
      update: (s) => {
        hello.textContent = `Salut ${s.name ?? ""}.`;
      },
    };
  }

  private roomScreen(): Screen {
    const title = h("h1", { class: "display" });
    const codeBtn = h("button", { class: "room-code", attrs: { title: "Copier le lien du salon" } });
    const gamePicker = h("div", { class: "segmented" });
    const settings = h("div", { class: "settings" });
    const players = h("ul", { class: "players" });
    const readyBtn = h("button", { class: "btn" });
    const startBtn = h("button", { class: "btn primary" }, "Lancer la partie");
    const leaveBtn = h("button", { class: "btn ghost" }, "Quitter");
    const linkInput = h("input", { class: "salon-link", attrs: { readonly: true, "aria-label": "Lien d'invitation du salon" } });
    const relinkBtn = h("button", { class: "btn ghost small", attrs: { title: "Crée un nouveau lien ; l'ancien ne marche plus (les joueurs déjà là restent)." } }, "Nouveau lien");
    relinkBtn.addEventListener("click", () => {
      this.client?.act({ t: "room.relink" });
      this.toast("Nouveau lien créé : l'ancien est révoqué.");
    });
    linkInput.addEventListener("focus", () => linkInput.select());
    let room: RoomView | null = null;
    let fieldsFor = "";
    const controls = new Map<string, (v: unknown, enabled: boolean) => void>();

    codeBtn.addEventListener("click", () => {
      if (!room) return;
      const link = `${location.origin}/#salon=${room.salon}`;
      navigator.clipboard?.writeText(link).then(
        () => this.toast("Lien d'invitation du salon copié : envoie-le à tes potes."),
        () => this.toast(`Lien du salon : ${link}`),
      );
    });
    readyBtn.addEventListener("click", () => {
      const me = this.me();
      if (me) this.client?.act({ t: "room.ready", ready: !this.optimisticReady(me.id, me.ready) });
    });
    startBtn.addEventListener("click", () => this.client?.act({ t: "room.start" }));
    leaveBtn.addEventListener("click", () => this.client?.act({ t: "room.leave" }));

    const sendSetting = (key: string, value: number | boolean | string) =>
      this.client?.act({ t: "room.settings", settings: { [key]: value } });

    const buildFields = (game: GameId) => {
      clear(settings);
      controls.clear();
      for (const f of SETTINGS_FIELDS[game]) {
        const [el, set] = settingControl(f, sendSetting);
        controls.set(f.key, set);
        settings.append(el);
      }
    };

    return {
      el: h(
        "section",
        { class: "room" },
        h(
          "div",
          { class: "room-head" },
          h("div", {}, h("p", { class: "eyebrow" }, "Salon"), title),
          codeBtn,
        ),
        h(
          "div",
          { class: "room-grid" },
          h("div", { class: "card" }, h("h2", {}, "Jeu"), gamePicker, h("h2", {}, "Règles"), settings),
          h(
            "div",
            { class: "card" },
            h("h2", {}, "Joueurs"),
            players,
            h("h2", {}, "Inviter"),
            h("p", { class: "muted small" }, "Envoie ce lien : il ouvre directement ce salon."),
            h("div", { class: "row" }, linkInput, relinkBtn),
            h("div", { class: "row end" }, leaveBtn, readyBtn, startBtn),
          ),
        ),
      ),
      update: (s) => {
        room = s.room;
        if (!room) return;
        const me = this.me();
        const isHost = me?.host ?? false;
        title.textContent = GAMES[room.game].name;
        linkInput.value = `${location.origin}/#salon=${room.salon}`;
        relinkBtn.hidden = !isHost;
        codeBtn.replaceChildren(h("span", { class: "eyebrow" }, "Code · clic = copier le lien d'invitation"), room.code);

        // Choix du jeu (hôte uniquement), avec affichage optimiste.
        const pendingGame = [...s.pending].reverse().find((p) => p.action.t === "room.game");
        const shownGame = pendingGame?.action.t === "room.game" ? pendingGame.action.game : room.game;
        clear(gamePicker);
        for (const id of GAME_IDS) {
          gamePicker.append(
            h(
              "button",
              {
                class: id === shownGame ? "seg active" : "seg",
                attrs: { disabled: !isHost },
                on: { click: () => this.client?.act({ t: "room.game", game: id }) },
              },
              GAMES[id].name,
            ),
          );
        }

        const k = `${room.game}:${isHost}`;
        if (k !== fieldsFor) {
          fieldsFor = k;
          buildFields(room.game);
        }
        const shown = this.optimisticSettings(room.settings, s);
        for (const [key, set] of controls) set((shown as Record<string, unknown>)[key], isHost);

        clear(players);
        for (const p of room.players) {
          const ready = p.host || this.optimisticReady(p.id, p.ready);
          players.append(
            h(
              "li",
              { class: `player${p.connected ? "" : " away"}${p.id === me?.id ? " me" : ""}` },
              h("span", { class: "swatch", attrs: { "data-color": hex(p.color) } }),
              h("span", { class: "pname" }, p.name),
              p.host ? h("span", { class: "tag" }, "hôte") : null,
              !p.connected ? h("span", { class: "tag warn" }, "reconnexion…") : null,
              h("span", { class: ready ? "state ok" : "state" }, ready ? "prêt" : "pas prêt"),
            ),
          );
        }
        // Couleurs joueurs via CSSOM (pas d'attribut style inline : CSP stricte).
        players.querySelectorAll<HTMLElement>(".swatch").forEach((el) => {
          el.style.backgroundColor = el.dataset.color ?? "";
        });

        const others = room.players.filter((p) => !p.host);
        const allReady = others.every((p) => this.optimisticReady(p.id, p.ready));
        const enough = room.players.length >= GAMES[room.game].minPlayers;
        readyBtn.hidden = isHost;
        if (me) readyBtn.textContent = this.optimisticReady(me.id, me.ready) ? "Pas prêt finalement" : "Je suis prêt";
        startBtn.hidden = !isHost;
        startBtn.disabled = !(allReady && enough);
        startBtn.title = enough ? (allReady ? "" : "En attente des joueurs") : `Il faut ${GAMES[room.game].minPlayers} joueurs minimum`;
      },
    };
  }

  private sceneScreen(room: RoomView | null): Screen {
    const host = h("div", { class: "stage" });
    const bar = h("div", { class: "stage-bar" });
    let scene: DemoScene | null = null;
    let destroyed = false;
    let lastPlayers = "";
    const players = () => (this.client?.state.room?.players ?? []).map((p) => ({ name: p.name, color: p.color }));

    if (room) {
      bar.append(
        h("span", {}, h("strong", {}, GAMES[room.game].name), " · bientôt jouable, en attendant on s'échauffe"),
        h("button", { class: "btn ghost", on: { click: () => this.client?.act({ t: "room.end" }) } }, "Retour au salon"),
      );
    } else {
      bar.append(
        h("span", {}, h("strong", {}, "Banc d'essai"), " · clique pour des confettis"),
        h("button", { class: "btn ghost", on: { click: () => ((this.demo = false), this.render()) } }, "Retour"),
      );
    }
    void document.fonts.ready.then(async () => {
      const sc = await DemoScene.create(host, players());
      if (destroyed) sc.destroy();
      else scene = sc;
    });
    return {
      el: h("section", { class: "scene" }, bar, host),
      update: (s) => {
        const list = (s.room?.players ?? []).map((p) => ({ name: p.name, color: p.color }));
        const key = JSON.stringify(list);
        if (key !== lastPlayers) {
          lastPlayers = key;
          scene?.setPlayers(list);
        }
        const me = this.me();
        bar.querySelector("button")?.toggleAttribute("hidden", Boolean(room) && !me?.host);
      },
      destroy: () => {
        destroyed = true;
        scene?.destroy();
      },
    };
  }

  private me() {
    const s = this.client?.state;
    return s?.room?.players.find((p) => p.id === s.playerId) ?? null;
  }

  /** Mon « prêt » tel qu'il sera une fois mes actions en vol confirmées (UI optimiste). */
  private optimisticReady(playerId: string, serverValue: boolean): boolean {
    const s = this.client?.state;
    if (!s || playerId !== s.playerId) return serverValue;
    const last = [...s.pending].reverse().find((p) => p.action.t === "room.ready");
    return last?.action.t === "room.ready" ? last.action.ready : serverValue;
  }

  private optimisticSettings(base: AnySettings, s: ClientState): AnySettings {
    let out = { ...base } as Record<string, unknown>;
    for (const p of s.pending) if (p.action.t === "room.settings") out = { ...out, ...p.action.settings };
    return out as AnySettings;
  }
}

function settingControl(
  f: SettingField,
  send: (key: string, value: number | boolean | string) => void,
): [HTMLElement, (v: unknown, enabled: boolean) => void] {
  const label = h("span", { class: "field-label" }, f.label);
  if (f.type === "bool") {
    const btn = h("button", { class: "switch", attrs: { role: "switch" } });
    let cur = false;
    btn.addEventListener("click", () => send(f.key, !cur));
    return [
      h("div", { class: "field" }, label, btn),
      (v, enabled) => {
        cur = Boolean(v);
        btn.setAttribute("aria-checked", String(cur));
        btn.disabled = !enabled;
      },
    ];
  }
  if (f.type === "enum") {
    const box = h("div", { class: "segmented small" });
    const btns = f.options.map((o) => {
      const b = h("button", { class: "seg", on: { click: () => send(f.key, o.value) } }, o.label);
      box.append(b);
      return [o.value, b] as const;
    });
    return [
      h("div", { class: "field" }, label, box),
      (v, enabled) => {
        for (const [val, b] of btns) {
          b.classList.toggle("active", val === v);
          b.disabled = !enabled;
        }
      },
    ];
  }
  const value = h("span", { class: "stepper-value" });
  let cur = 0;
  const step = (dir: number) => send(f.key, Math.min(f.max, Math.max(f.min, cur + dir * f.step)));
  const minus = h("button", { class: "step", attrs: { "aria-label": "moins" }, on: { click: () => step(-1) } }, "−");
  const plus = h("button", { class: "step", attrs: { "aria-label": "plus" }, on: { click: () => step(1) } }, "+");
  return [
    h("div", { class: "field" }, label, h("div", { class: "stepper" }, minus, value, plus)),
    (v, enabled) => {
      cur = Number(v);
      value.textContent = cur === 0 && f.zeroLabel ? f.zeroLabel : `${cur.toLocaleString("fr-FR")}${f.unit ? ` ${f.unit}` : ""}`;
      minus.disabled = !enabled || cur <= f.min;
      plus.disabled = !enabled || cur >= f.max;
    },
  ];
}
