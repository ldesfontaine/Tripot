const INVITE_KEY = "tripot.invite";
const NAME_KEY = "tripot.name";
const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;

/** Extrait un jeton d'invitation d'un lien collé (…/#invite=XXX) ou d'un jeton brut. */
export function extractInvite(raw: string): string | null {
  const m = /invite=([A-Za-z0-9_-]+)/.exec(raw);
  const t = (m?.[1] ?? raw).trim();
  return TOKEN_RE.test(t) ? t : null;
}

/**
 * Lit le fragment d'URL (#invite=…, #room=…) puis l'efface de la barre d'adresse.
 * Le fragment n'est jamais envoyé au serveur HTTP ni dans le Referer.
 */
export function consumeHash(): { room: string | null } {
  const params = new URLSearchParams(location.hash.slice(1));
  const invite = params.get("invite");
  if (invite) {
    const t = extractInvite(invite);
    if (t) localStorage.setItem(INVITE_KEY, t);
  }
  const room = params.get("room");
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  return { room };
}

export const store = {
  invite: (): string | null => localStorage.getItem(INVITE_KEY),
  setInvite: (t: string) => localStorage.setItem(INVITE_KEY, t),
  clearInvite: () => localStorage.removeItem(INVITE_KEY),
  name: (): string => localStorage.getItem(NAME_KEY) ?? "",
  setName: (n: string) => localStorage.setItem(NAME_KEY, n),
};
