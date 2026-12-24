import type { ClientState } from "../net/client.js";
import { h } from "./dom.js";
import type { Shell } from "./screen.js";
import { typing } from "./sound-keys.js";

/*
 * Chat de la salle, le même pour les quatre jeux. Dans la salle, un bouton. En partie, rien à l'écran : une touche l'ouvre, et un signe discret dit
 * qui vient d'écrire. La zone de saisie est créée une fois : un ping ou un message ne l'efface pas.
 */

/** La lettre gravée, comme M et N pour le son : la même sur tous les claviers. */
const KEY = "t";
export const isChatKey = (e: Pick<KeyboardEvent, "key">): boolean => e.key.toLowerCase() === KEY;
/** Le signe reste le temps d'être vu (ms), puis se réduit à un point tant que le message n'est pas lu. */
const NOTICE = 6000;

export class ChatDock {
  private readonly toggle = h("button", { class: "chat-toggle", attrs: { title: "Touche T" } });
  private readonly list = h("ol", { class: "chat-list", attrs: { "aria-live": "polite" } });
  private readonly input = h("input", { attrs: { placeholder: "Écrire aux joueurs", maxlength: 300, "aria-label": "Message" } });
  private readonly panel = h("div", { class: "chat-panel", attrs: { hidden: true } }, this.list, this.input);
  readonly el = h("aside", { class: "chat", attrs: { hidden: true } }, this.panel, this.toggle);
  private seen = 0;
  private shown = "";
  private room = "";
  private playing = false;
  private noticed = 0;
  private timer = 0;

  constructor(private readonly shell: Shell) {
    this.toggle.addEventListener("click", () => this.show(this.panel.hidden));
    this.input.addEventListener("keydown", (e) => {
      // Ce qui s'écrit ici ne joue pas : Échap ferme le chat, pas le menu du jeu.
      e.stopPropagation();
      if (e.key === "Escape") return this.show(false);
      if (e.key !== "Enter") return;
      const text = this.input.value;
      this.input.value = "";
      if (text.trim()) shell.act({ t: "room.chat", text });
      // En partie, le message envoyé rend la main au jeu.
      if (this.playing) this.show(false);
    });
    window.addEventListener("keydown", (e) => {
      if (this.el.hidden || !isChatKey(e) || e.ctrlKey || e.metaKey || e.altKey || e.repeat || typing(e.target) || document.querySelector(".veil")) return;
      // Après les autres : une touche que le joueur a donnée à son jeu reste au jeu. Et la lettre ne s'écrit pas dans la zone.
      window.setTimeout(() => !e.defaultPrevented && this.show(this.panel.hidden));
    });
  }

  private show(open: boolean): void {
    this.panel.hidden = !open;
    const s = this.shell.state();
    if (s) this.update(s);
    if (open) this.input.focus();
    // Rendu à la page : la touche suivante est pour le jeu.
    else this.input.blur(), this.toggle.blur();
  }

  update(s: ClientState | null): void {
    const room = s?.room;
    this.el.hidden = !room;
    if (!room) return;
    if (room.code !== this.room) {
      this.room = room.code;
      this.seen = this.noticed = 0;
    }
    const playing = room.phase === "playing";
    // La partie commence : l'écran est au jeu.
    if (playing && !this.playing) this.panel.hidden = true;
    this.playing = playing;
    this.el.classList.toggle("play", playing);
    const last = room.chat.at(-1)?.at ?? 0;
    // Un mot de la table elle-même (partie fermée par une mise à jour) se montre sans qu'on ouvre le chat.
    if (room.phase === "lobby" && room.chat.some((m) => !m.from && m.at > this.seen)) this.panel.hidden = false;
    const open = !this.panel.hidden;
    if (open) this.seen = Math.max(this.seen, last);
    const fresh = room.chat.filter((m) => m.at > this.seen && m.from !== s.playerId);
    const [unread, from] = [fresh.length, fresh.at(-1)?.name ?? ""];
    const label = playing
      ? unread ? `${from || "La salle"} a écrit, touche T` : ""
      : open ? "Fermer" : unread ? `Chat, ${unread} nouveau${unread > 1 ? "x" : ""}` : "Chat";
    if (this.toggle.textContent !== label) this.toggle.textContent = label;
    this.toggle.classList.toggle("unread", !open && unread > 0);
    this.toggle.hidden = playing && (open || !unread);
    if (playing && unread && last > this.noticed) {
      this.noticed = last;
      this.toggle.classList.remove("small");
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.toggle.classList.add("small"), NOTICE);
    }
    if (!playing) this.toggle.classList.remove("small");
    const key = `${room.code}:${last}:${room.chat.length}`;
    if (!open || key === this.shown) return;
    this.shown = key;
    this.list.replaceChildren(...room.chat.map((m) => h("li", {}, h("strong", {}, m.name), ` ${m.text}`)));
    this.list.scrollTop = this.list.scrollHeight;
  }
}
