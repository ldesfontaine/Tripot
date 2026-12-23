/*
 * Cookies de la plateforme. Un cookie ne distingue pas les ports : deux Tripot sur la même machine
 * (la version en service et une version essayée à côté) porteraient le même. D'où le port dans le nom.
 * En HTTPS, le préfixe __Host- interdit à tout autre site ou sous-domaine de les poser.
 */

export interface CookieJar {
  session: string | null;
  device: string | null;
  /** Place d'invité, dans une seule salle. */
  guest: string | null;
}

const TOKEN = /^[A-Za-z0-9_-]{16,128}$/;

const names = (host: string | undefined, secure: boolean) => {
  const port = /:(\d+)$/.exec(host ?? "")?.[1];
  const end = port ? `-${port}` : "";
  const start = secure ? "__Host-" : "";
  return { session: `${start}tripot${end}`, device: `${start}tripot-pc${end}`, guest: `${start}tripot-invite${end}` };
};

/** Lit les cookies d'une demande. `secureOnly` : le site est en HTTPS, un cookie posé en clair est ignoré. */
export function readCookies(header: string | undefined, host: string | undefined, secureOnly: boolean): CookieJar {
  const all = new Map<string, string>();
  for (const part of (header ?? "").split(";")) {
    const k = part.indexOf("=");
    if (k > 0) all.set(part.slice(0, k).trim(), part.slice(k + 1).trim());
  }
  const pick = (key: keyof CookieJar): string | null => {
    const v = all.get(names(host, true)[key]) ?? (secureOnly ? undefined : all.get(names(host, false)[key]));
    return v && TOKEN.test(v) ? v : null;
  };
  return { session: pick("session"), device: pick("device"), guest: pick("guest") };
}

/** En-tête Set-Cookie. `maxAge` en ms ; null : le cookie disparaît avec le navigateur ; 0 : effacé. */
export function setCookie(key: keyof CookieJar, value: string, host: string | undefined, secure: boolean, maxAge: number | null): string {
  const age = maxAge === null ? "" : `; Max-Age=${Math.floor(maxAge / 1000)}`;
  return `${names(host, secure)[key]}=${value}; Path=/; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}${age}`;
}
