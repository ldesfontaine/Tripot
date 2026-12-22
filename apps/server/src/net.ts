import { readFileSync } from "node:fs";
import { BlockList, isIP } from "node:net";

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

/** Passerelle par défaut de cette machine (Linux) : vue d'un conteneur, c'est la machine qui l'héberge. */
export function defaultGateway(table = readRoutes()): string | null {
  for (const line of table.split("\n").slice(1)) {
    const [, dest, gateway] = line.trim().split(/\s+/);
    if (dest === "00000000" && gateway && /^[0-9A-F]{8}$/i.test(gateway) && gateway !== "00000000") return gateway.match(/../g)!.reverse().map((x) => parseInt(x, 16)).join(".");
  }
  return null;
}

function readRoutes(): string {
  try {
    return readFileSync("/proc/net/route", "utf8");
  } catch {
    return "";
  }
}

/** Proxys dont on croit l'en-tête X-Forwarded-For. */
export interface TrustedProxies {
  has(ip: string | undefined): boolean;
  /** Pour l'afficher au démarrage. */
  names: string[];
}

/**
 * Liste d'adresses ou de réseaux (10.0.0.5, 172.20.0.0/16), séparés par des virgules. « passerelle » désigne la
 * passerelle par défaut : la machine hôte, pour un proxy installé devant un conteneur.
 */
export function trustedProxies(raw: string, gateway: () => string | null = defaultGateway): TrustedProxies {
  const list = new BlockList();
  const names: string[] = [];
  for (const item of raw.split(",").map((x) => x.trim()).filter(Boolean)) {
    const found = item === "passerelle" ? gateway() : item;
    if (!found) throw new Error("TRIPOT_TRUSTED_PROXIES : aucune passerelle par défaut trouvée ; donne l'adresse du proxy.");
    const [ip = "", bits] = found.split("/");
    const v = isIP(ip);
    const size = bits === undefined ? (v === 6 ? 128 : 32) : /^\d{1,3}$/.test(bits) ? Number(bits) : -1;
    // Un réseau immense ferait croire n'importe quel visiteur : c'est toujours une erreur.
    if (!v || size < (v === 6 ? 32 : 8) || size > (v === 6 ? 128 : 32)) throw new Error(`TRIPOT_TRUSTED_PROXIES : « ${item} » n'est ni une adresse, ni un réseau raisonnable (/8 à /32, /32 à /128 en IPv6).`);
    list.addSubnet(ip, size, v === 6 ? "ipv6" : "ipv4");
    names.push(found);
  }
  return {
    names,
    has(raw) {
      const ip = normalizeIp(raw ?? "");
      const v = isIP(ip);
      return v !== 0 && list.check(ip, v === 6 ? "ipv6" : "ipv4");
    },
  };
}

/**
 * IP du client. X-Forwarded-For n'est lu que si la connexion vient d'un proxy déclaré, de droite à gauche en
 * sautant les proxys déclarés : la première autre adresse est celle que notre proxy a vue, le reste a pu être
 * inventé par le client.
 */
export function clientIp(remote: string | undefined, xff: string | string[] | undefined, proxies: TrustedProxies): string {
  const direct = normalizeIp(remote ?? "unknown");
  if (xff === undefined || !proxies.has(direct)) return direct;
  const chain = (Array.isArray(xff) ? xff.join(",") : xff).split(",").map((s) => normalizeIp(s.trim())).filter(Boolean);
  for (const ip of chain.reverse()) {
    if (!isIP(ip)) return direct;
    if (!proxies.has(ip)) return ip;
  }
  return direct;
}

/**
 * Source d'une adresse, pour les limites. Une adresse IPv6 publique en vaut des milliards : on compte par
 * réseau /64. Sur un réseau privé (VPN), chaque appareil a la sienne : on compte par adresse.
 */
export function networkOf(raw: string): string {
  const ip = normalizeIp(raw);
  if (isIP(ip) !== 6 || isPrivateAddress(ip) || isLoopback(ip)) return ip;
  const [head = "", tail] = ip.split("%")[0]!.split("::");
  const left = head.split(":").filter(Boolean);
  const right = tail === undefined ? [] : tail.split(":").filter(Boolean);
  const full = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${full.slice(0, 4).map((x) => parseInt(x, 16).toString(16)).join(":")}::/64`;
}

/**
 * Vérifie que la demande vient de notre page (en-tête Origin). `publicHost` : nom public du site, s'il est
 * connu. Un autre nom de domaine est alors refusé : un site malveillant peut faire pointer le sien vers notre
 * adresse (« DNS rebinding »), pas se faire passer pour une adresse IP.
 */
export function originAllowed(origin: string | undefined, host: string | undefined, allowed: string[], publicHost: string | null = null): boolean {
  if (!origin) return false;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (allowed.length > 0) return allowed.includes(url.origin);
  if (host === undefined || url.host.toLowerCase() !== host.toLowerCase()) return false;
  return publicHost === null || url.hostname === publicHost || url.hostname === "localhost" || isIP(url.hostname.replace(/^\[|\]$/g, "")) !== 0;
}
