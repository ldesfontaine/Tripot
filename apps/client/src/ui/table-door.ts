import { GAMES, sanitizeName, type TableInfo } from "@tripot/shared";
import { AccountRefusal, ask } from "../net/account.js";
import { h } from "./dom.js";
import { doorView, labelled, submitter } from "./door.js";
import type { Screen } from "./screen.js";

/*
 * La porte, pour qui arrive par le lien d'une salle sans avoir de compte : un pseudo, et on est à table. Qui
 * revient d'un autre navigateur demande plutôt sa place ; l'hôte décide.
 */

/** Pendant qu'on lit cet écran, la salle bouge : un ami se fait couper, l'hôte répond, une place se libère. */
const LOOK_EVERY = 2500;

interface TableDoor {
  token: string;
  table: TableInfo;
  /** Ce navigateur a sa place. */
  entered: () => void;
  /** Le lien ne vaut plus rien, ou l'hôte ne veut plus de ce navigateur. */
  lost: (e: AccountRefusal) => void;
  toLogin: () => void;
}

const same = (a: string, b: string) => a.localeCompare(b, "fr", { sensitivity: "base" }) === 0;

export function tableDoorScreen(o: TableDoor): Screen {
  let table = o.table;
  let gone = false;
  const name = labelled("pseudo", "Ton pseudo", h("input", { attrs: { type: "text", name: "nickname", autocomplete: "nickname", required: true, maxlength: 24, spellcheck: "false", autocapitalize: "none" } }));
  const go = h("button", { class: "btn primary big", attrs: { type: "submit" } }, "Entrer dans la salle");
  const body = h("p", { class: "door-body" });
  const suggest = h("button", { class: "link", attrs: { type: "button", hidden: true } });
  const entry = h("div", { class: "door-entry" }, name.el, suggest, h("div", { class: "door-go" }, go));
  const news = h("p", { class: "door-error", attrs: { role: "alert" } });
  const back = h("div", { class: "door-back" });
  const title = h("h1", { attrs: { id: "porte" } });

  /** Range une réponse du serveur ; un refus définitif quitte cet écran. */
  const take = (t: TableInfo) => {
    if (gone) return;
    table = t;
    if (t.seat !== null) {
      gone = true;
      o.entered();
    } else draw();
  };
  const refused = (e: unknown) => {
    if (gone || !(e instanceof AccountRefusal) || (e.code !== "room_closed" && e.code !== "kicked")) return false;
    gone = true;
    o.lost(e);
    return true;
  };

  let asking = false;
  const claim = async (seat: string | null) => {
    if (asking) return;
    asking = true;
    news.textContent = "";
    try {
      take(await ask("claim", { token: o.token, seat }));
    } catch (e) {
      if (!refused(e)) news.textContent = e instanceof AccountRefusal && e.wait ? `Trop de demandes. Réessaie dans ${e.wait} s.` : (e as Error).message;
    } finally {
      asking = false;
    }
  };

  let drawn = "";
  function draw(): void {
    const key = JSON.stringify(table);
    if (key === drawn) return;
    drawn = key;
    const host = table.host?.name;
    const waiting = table.claim && !table.claim.refused ? table.claim : null;
    title.textContent = waiting ? "Un instant" : "Qui va là ?";
    body.textContent = waiting
      ? table.host?.here
        ? `${host} doit accepter pour te rendre la place de ${waiting.name}. Reste sur cette page.`
        : `Tu demandes la place de ${waiting.name}. L'hôte est absent : il verra ta demande à son retour. Reste sur cette page.`
      : table.full
        ? `« ${table.name} » est complète. Tu pourras entrer dès qu'une place se libère.`
        : table.closed
          ? "L'hôte ne laisse plus entrer de nouveaux invités."
          : table.playing
            ? `Une partie de ${GAMES[table.game].name} est en cours dans « ${table.name} ». Entre, tu joueras la suivante.`
            : `« ${table.name} » t'attend pour ${GAMES[table.game].name}. Choisis un pseudo, c'est tout.`;
    entry.hidden = !!waiting || table.closed || table.full;
    if (waiting) back.replaceChildren(h("button", { class: "btn", attrs: { type: "button" }, on: { click: () => void claim(null) } }, "Annuler ma demande"));
    else
      back.replaceChildren(
        ...(table.claim ? [h("p", { class: "door-error" }, `L'hôte n'a pas accepté pour la place de ${table.claim.name}. Vois avec lui.`)] : []),
        ...(table.away.length
          ? [
              h("p", {}, "Tu jouais déjà, depuis un autre navigateur ?"),
              h("div", { class: "row wrap" }, ...table.away.map((a) => h("button", { class: "btn", attrs: { type: "button", "data-seat": a.name }, on: { click: () => void claim(a.id) } }, `Reprendre la place de ${a.name}`))),
            ]
          : []),
      );
    back.hidden = !back.childElementCount;
  }

  const send = submitter(
    go,
    (code) => (code?.startsWith("name_") ? name : { say: (t) => void (news.textContent = t) }),
    () => {
      name.say("");
      news.textContent = "";
      suggest.hidden = true;
    },
  );
  const submit = (e: Event) => {
    e.preventDefault();
    if (entry.hidden) return;
    void send(async () => {
      const wanted = name.input.value;
      if (!sanitizeName(wanted)) throw new AccountRefusal("name_invalid");
      try {
        take(await ask("guest", { token: o.token, name: wanted }));
      } catch (e) {
        if (refused(e)) return;
        if (e instanceof AccountRefusal && e.suggest) {
          const { suggest: free } = e;
          suggest.hidden = false;
          suggest.textContent = `Prendre « ${free} »`;
          suggest.onclick = () => {
            name.input.value = free;
            go.click();
          };
          if (table.away.some((a) => same(a.name, wanted.trim()))) throw new Error(`${wanted.trim()} a déjà sa place ici. Si c'est toi, reprends-la plus bas ; sinon, choisis un autre pseudo.`);
        }
        throw e;
      }
    });
  };

  const form = h(
    "form",
    { class: "door-form", attrs: { method: "post", novalidate: true, "aria-labelledby": "porte" }, on: { submit } },
    h("p", { class: "door-sign" }, h("img", { attrs: { src: "/logo.svg", alt: "", width: 30, height: 30 } }), "Tripot"),
    title,
    body,
    news,
    entry,
    back,
    h("p", { class: "door-help" }, h("button", { class: "link", attrs: { type: "button" }, on: { click: o.toLogin } }, "J'ai un compte")),
  );
  draw();
  const poll = window.setInterval(() => void ask("table", { token: o.token }).then(take, refused), LOOK_EVERY);
  const view = doorView(form, () => false);
  queueMicrotask(() => name.input.focus({ preventScroll: true }));
  return {
    el: view.el,
    destroy: () => {
      gone = true;
      clearInterval(poll);
      view.destroy();
    },
  };
}
