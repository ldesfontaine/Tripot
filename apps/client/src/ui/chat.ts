import type { ClientState } from "../net/client.js";
import { h } from "./dom.js";
import type { Shell } from "./screen.js";

/* Chat de la salle. La zone de saisie est créée une fois : un ping ou un message ne l'efface pas. */

export class ChatDock {
  private readonly toggle = h("button", { class: "chat-toggle" });
  private readonly list = h("ol", { class: "chat-list", attrs: { "aria-live": "polite" } });
  private readonly input = h("input", { attrs: { placeholder: "Écrire aux joueurs", maxlength: 300, "aria-label": "Message" } });
  private readonly panel = h("div", { class: "chat-panel", attrs: { hidden: true } }, this.list, this.input);
  readonly el = h("aside", { class: "chat", attrs: { hidden: true } }, this.panel, this.toggle);
  private seen = 0;
  private shown = "";
  private room = "";

  constructor(shell: Shell) {
    this.toggle.addEventListener("click", () => {
      this.panel.hidden = !this.panel.hidden;
      const s = shell.state();
      if (s) this.update(s);
      if (!this.panel.hidden) this.input.focus();
    });
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") this.toggle.click();
      if (e.key !== "Enter" || !this.input.value.trim()) return;
      shell.act({ t: "room.chat", text: this.input.value });
      this.input.value = "";
    });
  }

  update(s: ClientState | null): void {
    const room = s?.room;
    this.el.hidden = !room;
    if (!room) return;
    if (room.code !== this.room) {
      this.room = room.code;
      this.seen = 0;
    }
    const last = room.chat.at(-1)?.at ?? 0;
    // Un mot de la table elle-même (partie fermée par une mise à jour) se montre sans qu'on ouvre le chat.
    if (room.phase === "lobby" && room.chat.some((m) => !m.from && m.at > this.seen)) this.panel.hidden = false;
    const open = !this.panel.hidden;
    if (open) this.seen = Math.max(this.seen, last);
    const unread = room.chat.filter((m) => m.at > this.seen && m.from !== s.playerId).length;
    const label = open ? "Fermer" : unread ? `Chat, ${unread} nouveau${unread > 1 ? "x" : ""}` : "Chat";
    if (this.toggle.textContent !== label) this.toggle.textContent = label;
    this.toggle.classList.toggle("unread", !open && unread > 0);
    const key = `${room.code}:${last}:${room.chat.length}`;
    if (!open || key === this.shown) return;
    this.shown = key;
    this.list.replaceChildren(...room.chat.map((m) => h("li", {}, h("strong", {}, m.name), ` ${m.text}`)));
    this.list.scrollTop = this.list.scrollHeight;
  }
}
