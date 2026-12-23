import { PASSWORD_MAX, PASSWORD_MIN, ACCOUNT_ERRORS, sanitizeName, type AccountError, type LinkInfo, type Me } from "@tripot/shared";
import { AccountRefusal, Offline, ask } from "../net/account.js";
import { h } from "./dom.js";
import type { Screen } from "./screen.js";

/*
 * La porte du Tripot : connexion, création de compte et nouveau mot de passe. Le décor est une image ;
 * le judas s'ouvre quand on arrive et se referme, par politesse, pendant qu'on tape son mot de passe.
 */

export type Gate =
  | { k: "login"; notice?: string; /** Aucun compte sur ce serveur. */ empty?: boolean }
  /** `returning` : la personne jouait déjà avant les comptes, avec un simple lien. */
  | { k: "signup"; token: string; link: LinkInfo; returning?: boolean }
  | { k: "password"; token: string; link: LinkInfo };

interface DoorOptions {
  gate: Gate;
  /** Un lien de salle attend derrière la porte. */
  table: boolean;
  entered: (me: Me) => void;
  /** Depuis une invitation : « j'ai déjà un compte ». */
  toLogin: () => void;
}

/** Champ avec son étiquette, son aide et son erreur, reliés pour les lecteurs d'écran. */
export function labelled(id: string, label: string, input: HTMLInputElement, hint = "") {
  const note = h("p", { class: "field-note", attrs: { id: `${id}-note` } }, hint);
  input.id = id;
  input.setAttribute("aria-describedby", note.id);
  return {
    el: h("div", { class: "door-field" }, h("label", { attrs: { for: id } }, label), input.type === "password" ? h("div", { class: "secret" }, input, reveal(input)) : input, note),
    input,
    /** Erreur sous le champ ; vide, l'aide revient. */
    say(error: string): void {
      note.textContent = error || hint;
      note.classList.toggle("bad", !!error);
      input.setAttribute("aria-invalid", String(!!error));
    },
  };
}

/** Bouton qui montre le mot de passe ; il ne prend pas la place du champ dans l'ordre du clavier. */
function reveal(input: HTMLInputElement): HTMLElement {
  const b = h("button", { class: "link", attrs: { type: "button", "aria-label": "Montrer le mot de passe", "aria-pressed": "false" } }, "Montrer");
  b.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    b.textContent = show ? "Cacher" : "Montrer";
    b.setAttribute("aria-pressed", String(show));
    input.focus();
  });
  return b;
}

export const passwordInput = (autocomplete: "current-password" | "new-password"): HTMLInputElement =>
  h("input", { attrs: { type: "password", name: autocomplete === "current-password" ? "password" : "new-password", autocomplete, required: true, maxlength: PASSWORD_MAX * 2, ...(autocomplete === "new-password" ? { minlength: PASSWORD_MIN, passwordrules: `minlength: ${PASSWORD_MIN};` } : {}) } });

export const PASSWORD_HINT = `${PASSWORD_MIN} caractères au minimum. Trois ou quatre mots sans rapport font très bien l'affaire.`;

/**
 * Envoi d'un formulaire de compte : un seul à la fois, l'erreur sous le bon champ, et un compte à rebours
 * quand le serveur demande d'attendre. `place` rend l'endroit où montrer l'erreur.
 */
export function submitter(button: HTMLButtonElement, place: (code: AccountError | null) => { say(error: string): void; input?: HTMLInputElement }, clear: () => void): (run: () => Promise<void>) => Promise<void> {
  let busy = false;
  const cool = async (seconds: number, say: (t: string) => void) => {
    for (let left = seconds; left > 0 && button.isConnected; left--) {
      say(`${ACCOUNT_ERRORS.slow_down} Réessaie dans ${left} s.`);
      await new Promise((r) => setTimeout(r, 1000));
    }
    say("");
  };
  return async (run) => {
    if (busy) return;
    busy = button.disabled = true;
    clear();
    try {
      await run();
    } catch (e) {
      const refusal = e instanceof AccountRefusal ? e : null;
      const at = place(refusal?.code ?? null);
      if (refusal?.wait) await cool(refusal.wait, at.say);
      else {
        at.say(e instanceof Error ? e.message : ACCOUNT_ERRORS.internal);
        at.input?.focus();
        at.input?.select();
      }
    } finally {
      busy = button.disabled = false;
    }
  };
}

/**
 * Création de compte et nouveau mot de passe consomment un lien. Si la réponse se perd en route (VPN qui
 * hoquette), on ne sait pas si c'est fait : on redemande, et un lien « déjà utilisé » veut alors dire que oui.
 * Il ne reste qu'à se connecter avec ce qu'on vient de choisir.
 */
async function once(send: () => Promise<Me>, login: () => Promise<Me>): Promise<Me> {
  try {
    return await send();
  } catch (e) {
    if (!(e instanceof Offline)) throw e;
    await new Promise((r) => setTimeout(r, 1000));
    return send().catch((again) => {
      if (again instanceof AccountRefusal && again.code === "link") return login();
      throw again;
    });
  }
}

export function doorScreen(o: DoorOptions): Screen {
  const { gate } = o;
  const login = gate.k === "login";
  const text = {
    login: { title: "Qui va là ?", go: "Entrer", body: o.table ? "Une table t'attend. Connecte-toi pour la rejoindre." : "" },
    signup: {
      title: gate.k === "signup" && gate.link.host ? "À toi d'ouvrir" : "On t'attendait",
      go: "Créer mon compte",
      body: gate.k === "signup" && gate.returning ? "Le Tripot a maintenant des comptes. Choisis un mot de passe, et tu retrouves ta place." : "Choisis un pseudo et un mot de passe : ils te serviront à revenir.",
    },
    password: { title: "Nouveau mot de passe", go: "Enregistrer et entrer", body: gate.k === "password" ? `Pour le compte de ${gate.link.name}. Ses autres appareils seront déconnectés.` : "" },
  }[gate.k];

  const name = labelled("pseudo", "Pseudo", h("input", { attrs: { type: "text", name: "username", autocomplete: "username", required: true, maxlength: 24, spellcheck: "false", autocapitalize: "none" } }));
  if (gate.k !== "login") name.input.value = gate.link.name;
  // Le gestionnaire de mots de passe a besoin du pseudo, même quand il n'y a rien à taper.
  if (gate.k === "password") name.input.readOnly = true;
  const password = labelled("mot-de-passe", "Mot de passe", passwordInput(login ? "current-password" : "new-password"), login ? "" : PASSWORD_HINT);
  const keep = h("input", { attrs: { type: "checkbox", name: "keep", checked: true } });
  const go = h("button", { class: "btn primary big", attrs: { type: "submit" } }, text.go);
  const error = h("p", { class: "door-error", attrs: { role: "alert" } }, gate.k === "login" ? (gate.notice ?? "") : "");
  const sayAll = (t: string) => void (error.textContent = t);

  const send = submitter(
    go,
    (code) => (code?.startsWith("name_") ? name : code?.startsWith("password_") ? password : { say: sayAll, ...(code === "credentials" ? { input: password.input } : {}) }),
    () => [name.say, password.say, sayAll].forEach((say) => say("")),
  );
  const submit = (e: Event) => {
    e.preventDefault();
    void send(async () => {
      const body = { password: password.input.value, keep: keep.checked };
      const enter = () => ask("login", { ...body, name: name.input.value });
      if (gate.k === "password") return o.entered(await once(() => ask("reset", { ...body, token: gate.token }), enter));
      if (login) return o.entered(await enter());
      if (!sanitizeName(name.input.value)) throw new AccountRefusal("name_invalid");
      if ([...body.password].length < PASSWORD_MIN) throw new AccountRefusal("password_short");
      o.entered(await once(() => ask("signup", { ...body, token: gate.token, name: name.input.value }), enter));
    });
  };
  password.input.addEventListener("keyup", (e) => {
    const caps = e.getModifierState?.("CapsLock");
    if (caps) password.say("Verr. Maj est activé.");
    else if (password.input.getAttribute("aria-invalid") === "true" && e.key === "CapsLock") password.say("");
  });

  const form = h(
    "form",
    { class: "door-form", attrs: { method: "post", novalidate: true, "aria-labelledby": "porte" }, on: { submit } },
    h("p", { class: "door-sign" }, h("img", { attrs: { src: "/logo.svg", alt: "", width: 30, height: 30 } }), "Tripot"),
    h("h1", { attrs: { id: "porte" } }, text.title),
    text.body ? h("p", { class: "door-body" }, text.body) : null,
    error,
    gate.k === "password" ? null : name.el,
    password.el,
    gate.k === "password" ? h("div", { class: "door-hidden" }, name.input) : null,
    h("div", { class: "door-go" }, go, h("label", { class: "door-keep" }, keep, "Rester connecté sur ce PC")),
    login
      ? h("p", { class: "door-help" }, gate.empty ? "Personne n'a encore de compte ici. Le lien pour créer celui de l'hôte est affiché dans la console du serveur." : "Première visite, ou mot de passe oublié ? Demande un lien à la personne qui t'invite.")
      : gate.k === "signup"
        ? h("p", { class: "door-help" }, h("button", { class: "link", attrs: { type: "button" }, on: { click: o.toLogin } }, "J'ai déjà un compte"))
        : null,
  );
  const view = doorView(form, () => document.activeElement === password.input && password.input.type === "password");
  queueMicrotask(() => (gate.k === "password" || (gate.k === "signup" && name.input.value) ? password.input : name.input).focus({ preventScroll: true }));
  return view;
}

/** Le décor autour d'un formulaire. Le judas regarde, sauf quand `shy` le lui interdit. */
export function doorView(form: HTMLFormElement, shy: () => boolean): { el: HTMLElement; destroy: () => void } {
  const judas = h("div", { class: "judas shut", attrs: { "aria-hidden": "true" } }, h("img", { attrs: { src: "/art/judas.webp", alt: "", draggable: "false" } }));
  const look = () => judas.classList.toggle("shut", shy());
  const opening = window.setTimeout(look, 500);
  form.addEventListener("focusin", look);
  form.addEventListener("focusout", () => setTimeout(look, 0));

  return {
    el: h("section", { class: "door" }, h("div", { class: "door-view" }, h("img", { class: "door-art", attrs: { src: "/art/porte.webp", alt: "", draggable: "false" } }), judas, form)),
    destroy: () => clearTimeout(opening),
  };
}
