import { isIP } from "node:net";

/** Retire le préfixe IPv4-mapped (::ffff:192.168.1.2 → 192.168.1.2). */
export function normalizeIp(ip: string): string {
  return ip.startsWith("::ffff:") && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip;
}

export function isLoopback(raw: string): boolean {
  const ip = normalizeIp(raw);
  return ip === "::1" || /^127\./.test(ip);
}

/** RFC 1918, CGNAT (100.64/10, utilisé par Tailscale), link-local, ULA IPv6. */
export function isPrivateAddress(raw: string): boolean {
  const ip = normalizeIp(raw);
  if (isIP(ip) === 4) {
    const [a = 0, b = 0] = ip.split(".").map(Number);
    return (
      a === 10 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254)
    );
  }
  if (isIP(ip) === 6) {
    const lower = ip.toLowerCase();
    return /^f[cd]/.test(lower) || lower.startsWith("fe80:");
  }
  return false;
}

/**
 * IP du client. Avec trustProxy, on ne lit X-Forwarded-For que si la connexion TCP vient
 * de la boucle locale (reverse proxy sur la même machine), et on prend l'entrée la plus à
 * droite (ajoutée par notre proxy, donc non falsifiable par le client).
 */
export function clientIp(remote: string | undefined, xff: string | string[] | undefined, trustProxy: boolean): string {
  const direct = normalizeIp(remote ?? "unknown");
  if (!trustProxy || !isLoopback(direct) || xff === undefined) return direct;
  const header = Array.isArray(xff) ? xff.join(",") : xff;
  const last = header.split(",").map((s) => s.trim()).filter(Boolean).pop();
  return last && isIP(normalizeIp(last)) ? normalizeIp(last) : direct;
}

/** Vérifie l'en-tête Origin d'une requête d'upgrade WebSocket (anti cross-site WebSocket hijacking). */
export function originAllowed(origin: string | undefined, host: string | undefined, allowed: string[]): boolean {
  if (!origin) return false;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (allowed.length > 0) return allowed.includes(url.origin);
  return host !== undefined && url.host.toLowerCase() === host.toLowerCase();
}
