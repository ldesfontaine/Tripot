import { PLAYER_COLORS, type AccountError, type Me } from "@tripot/shared";
import { ask } from "../net/account.js";
import { h, hex } from "./dom.js";
import { PASSWORD_HINT, labelled, passwordInput, submitter } from "./door.js";
import { modal } from "./kit.js";

/* « Mon compte » : la couleur préférée, le mot de passe, la sortie. Rien d'autre. */

export const COLOR_NAMES = ["Orange", "Mauve", "Ambre", "Rose", "Bleu", "Crème", "Framboise", "Violet"];

export function accountPanel(root: HTMLElement, me: Me, o: { changed: (me: Me) => void; toast: (t: string) => void; leave: (everywhere: boolean) => void }): () => void {
  let color = me.color;
  const options: (number | null)[] = [null, ...PLAYER_COLORS];
  const dots = options.map((c) => {
    const input = h("input", { attrs: { type: "radio", name: "couleur", checked: c === color, "aria-label": c === null ? "Peu importe" : COLOR_NAMES[PLAYER_COLORS.indexOf(c as (typeof PLAYER_COLORS)[number])]! } });
    input.addEventListener("change", () => {
      const before = color;
      color = c;
      ask("color", { color: c }).then(o.changed, (e: Error) => {
        color = before;
        o.toast(e.message);
      });
    });
    const face = h("span", { class: c === null ? "any" : "" }, c === null ? "Peu importe" : "");
    if (c !== null) face.style.backgroundColor = hex(c);
    return h("label", {}, input, face);
  });

  const user = h("input", { attrs: { type: "text", name: "username", autocomplete: "username", readonly: true, tabindex: -1, "aria-hidden": "true" } });
  user.value = me.name;
  const current = labelled("actuel", "Mot de passe actuel", passwordInput("current-password"));
  const next = labelled("nouveau", "Nouveau mot de passe", passwordInput("new-password"), PASSWORD_HINT);
  const save = h("button", { class: "btn", attrs: { type: "submit" } }, "Changer le mot de passe");
  const send = submitter(save, (code: AccountError | null) => (code === "password_wrong" || !code?.startsWith("password_") ? current : next), () => [current, next].forEach((f) => f.say("")));
  const form = h(
    "form",
    {
      class: "account-password",
      attrs: { method: "post", novalidate: true },
      on: {
        submit(e) {
          e.preventDefault();
          void send(async () => {
            o.changed(await ask("password", { current: current.input.value, next: next.input.value }));
            form.reset();
            close();
            o.toast("Mot de passe changé. Tes autres appareils sont déconnectés.");
          });
        },
      },
    },
    h("div", { class: "door-hidden" }, user),
    current.el,
    next.el,
    save,
  );

  const close = modal(root, "account", [
    h("header", {}, h("h1", {}, me.name), h("button", { class: "link", on: { click: () => close() } }, "Fermer")),
    h("section", {}, h("h2", {}, "Ma couleur"), h("div", { class: "colors", attrs: { role: "radiogroup", "aria-label": "Couleur préférée" } }, ...dots), h("p", { class: "muted small" }, "Tu l'auras à table si personne ne l'a prise avant toi.")),
    h("section", {}, h("h2", {}, "Mot de passe"), form),
    h("footer", { class: "row" }, h("button", { class: "btn", on: { click: () => (close(), o.leave(false)) } }, "Se déconnecter"), h("button", { class: "btn danger", on: { click: () => (close(), o.leave(true)) } }, "Se déconnecter partout")),
  ]);
  return close;
}
