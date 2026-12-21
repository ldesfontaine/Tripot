const INVITE_KEY = "tripot.invite";
const NAME_KEY = "tripot.name";
const SALON_KEY = "tripot.salon";
const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;

/** Extrait un jeton d'un lien collé (…/#invite=XXX ou …/#salon=XXX) ou d'un jeton brut. */
export function extractInvite(raw: string): { kind: "invite" | "salon"; token: string } | null {
  const m = /(invite|salon)=([A-Za-z0-9_-]+)/.exec(raw);
  const t = (m?.[2] ?? raw).trim();
  if (!TOKEN_RE.test(t)) return null;
  return { kind: m?.[1] === "salon" ? "salon" : "invite", token: t };
}

/**
 * Lit le fragment d'URL (#invite=…, #room=…) puis l'efface de la barre d'adresse.
 * Le fragment n'est jamais envoyé au serveur HTTP ni dans le Referer.
 */
export function consumeHash(): { room: string | null } {
  const params = new URLSearchParams(location.hash.slice(1));
  const invite = params.get("invite");
  if (invite && TOKEN_RE.test(invite)) localStorage.setItem(INVITE_KEY, invite);
  const salon = params.get("salon");
  if (salon && TOKEN_RE.test(salon)) localStorage.setItem(SALON_KEY, salon);
  const room = params.get("room");
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  return { room };
}

export const store = {
  invite: (): string | null => localStorage.getItem(INVITE_KEY),
  setInvite: (t: string) => localStorage.setItem(INVITE_KEY, t),
  clearInvite: () => localStorage.removeItem(INVITE_KEY),
  salon: (): string | null => localStorage.getItem(SALON_KEY),
  setSalon: (t: string) => localStorage.setItem(SALON_KEY, t),
  clearSalon: () => localStorage.removeItem(SALON_KEY),
  /** Identifiants à présenter au serveur : invitation perso et/ou lien de salon. */
  auth: () => {
    const invite = localStorage.getItem(INVITE_KEY);
    const salon = localStorage.getItem(SALON_KEY);
    return invite || salon ? { ...(invite ? { invite } : {}), ...(salon ? { salon } : {}) } : null;
  },
  name: (): string => localStorage.getItem(NAME_KEY) ?? "",
  setName: (n: string) => localStorage.setItem(NAME_KEY, n),
};
