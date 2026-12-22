/*
 * Ce que la page retient. L'identité n'en fait pas partie : la session tient dans un cookie que le code
 * de la page ne peut pas lire. Un lien d'invitation ou de salle ne vit que le temps de servir, dans cet onglet.
 */

const LINK = "tripot.lien";
const SALON = "tripot.salle";
const ROOM = "tripot.code";
const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;

/** Avant les comptes : invitation, lien de salle, pseudo, et jeton de place (propre à l'onglet). */
const OLD_INVITE = "tripot.invite";
const OLD_SALON = "tripot.salon";
const OLD_NAME = "tripot.name";
const OLD_SEAT = "tripot.session";

/**
 * Lit le fragment d'URL (#invite=…, #salon=…, #room=…) puis l'efface de la barre d'adresse et de
 * l'historique. Le fragment n'est jamais envoyé au serveur HTTP ni dans le Referer. Vrai s'il y avait un lien.
 */
export function consumeHash(): boolean {
  const params = new URLSearchParams(location.hash.slice(1));
  let found = false;
  for (const [name, key] of [["invite", LINK], ["salon", SALON]] as const) {
    const token = params.get(name);
    if (!token || !TOKEN_RE.test(token)) continue;
    sessionStorage.setItem(key, token);
    found = true;
  }
  const room = params.get("room");
  if (room) sessionStorage.setItem(ROOM, room.slice(0, 8));
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  return found || !!room;
}

const oldSeat = (): string | null => {
  try {
    return (JSON.parse(sessionStorage.getItem(OLD_SEAT) ?? "null") as { resume?: string } | null)?.resume ?? null;
  } catch {
    return null;
  }
};

export const store = {
  /** Lien à usage unique reçu et pas encore utilisé. */
  link: () => sessionStorage.getItem(LINK),
  dropLink: () => sessionStorage.removeItem(LINK),
  /** Salle où entrer dès la connexion. */
  salon: () => sessionStorage.getItem(SALON),
  dropSalon: () => sessionStorage.removeItem(SALON),
  room: () => sessionStorage.getItem(ROOM),
  takeRoom: (): string | null => {
    const code = sessionStorage.getItem(ROOM);
    sessionStorage.removeItem(ROOM);
    return code;
  },
  /** Accès d'avant les comptes gardés par ce navigateur : ils servent encore, une fois. */
  oldLinks: (): string[] => [localStorage.getItem(OLD_INVITE), oldSeat()].filter((t): t is string => !!t && TOKEN_RE.test(t)),
  oldName: () => localStorage.getItem(OLD_NAME) ?? "",
  dropOld: () => {
    for (const key of [OLD_INVITE, OLD_SALON, OLD_NAME]) localStorage.removeItem(key);
    sessionStorage.removeItem(OLD_SEAT);
  },
};
