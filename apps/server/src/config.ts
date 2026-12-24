import { isIP } from "node:net";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { NO_LAG, type LagConfig } from "@tripot/shared";
import { iceConfig, type IceConfig } from "./ice.js";
import { isLoopback, isPrivateAddress, trustedProxies, type TrustedProxies } from "./net.js";

export interface ServerConfig {
  host: string;
  port: number;
  /** URL publique (pour afficher les liens d'invitation). */
  publicUrl: string;
  /** Vrai si elle est donnée par la configuration, et non déduite de l'adresse d'écoute. */
  publicUrlGiven: boolean;
  tls: { certFile: string; keyFile: string } | null;
  /** Proxys dont on lit X-Forwarded-For. Aucun par défaut. */
  proxies: TrustedProxies;
  /** Origines autorisées (demandes HTTP et WebSocket). Vide = même hôte que l'en-tête Host. */
  allowedOrigins: string[];
  dataDir: string;
  /** Dossier du client buildé. null = ne sert pas de fichiers (mode dev, Vite s'en charge). */
  staticDir: string | null;
  lag: LagConfig;
  /** Pour relier deux joueurs directement ; ne sert que si l'option est allumée dans l'administration. */
  ice: IceConfig;
  limits: {
    maxConnections: number;
    maxConnectionsPerIp: number;
    /** WebSocket ouverts par des pages pas encore connectées, toutes adresses confondues. */
    maxStrangers: number;
    /** Prises réseau, au total et par adresse. */
    maxSockets: number;
    maxSocketsPerIp: number;
    maxRooms: number;
    /** Invités présents venus d'une même adresse, toutes salles confondues. */
    maxGuestsPerIp: number;
    connectionsPerMinutePerIp: number;
  };
}

function num(v: string | undefined, def: number, min: number, max: number): number {
  if (v === undefined || v === "") return def;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`Valeur hors bornes : ${v} (attendu ${min}..${max})`);
  return n;
}

function bool(v: string | undefined): boolean {
  return v === "1" || v === "true" || v === "yes";
}

/** Racine du dépôt, que l'on tourne depuis src/ (tsx) ou dist/ (build). */
const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

export function loadConfig(env: NodeJS.ProcessEnv = process.env, cwd = REPO_ROOT): ServerConfig {
  const host = env.TRIPOT_HOST ?? "127.0.0.1";
  if (isIP(host) === 0) throw new Error(`TRIPOT_HOST doit être une adresse IP : ${host}`);
  const port = num(env.TRIPOT_PORT, 8787, 0, 65535);
  const certFile = env.TRIPOT_TLS_CERT;
  const keyFile = env.TRIPOT_TLS_KEY;
  if (Boolean(certFile) !== Boolean(keyFile)) throw new Error("TRIPOT_TLS_CERT et TRIPOT_TLS_KEY vont ensemble.");
  const tls = certFile && keyFile ? { certFile, keyFile } : null;

  // Garde-fou : jamais de HTTP en clair sur une interface publique.
  const publicBind = !isLoopback(host) && !isPrivateAddress(host);
  if (publicBind && !tls && !bool(env.TRIPOT_ALLOW_INSECURE_PUBLIC)) {
    throw new Error(
      `Refus d'écouter en clair sur ${host} (interface non privée). Mets TLS (TRIPOT_TLS_CERT/KEY) ` +
        "ou passe par un reverse proxy / VPN en restant sur 127.0.0.1.",
    );
  }

  const scheme = tls ? "https" : "http";
  const shownHost = host === "0.0.0.0" || host === "::" ? "localhost" : host.includes(":") ? `[${host}]` : host;
  const staticDir =
    env.TRIPOT_STATIC_DIR === "none" ? null : resolve(cwd, env.TRIPOT_STATIC_DIR ?? "apps/client/dist");

  return {
    host,
    port,
    publicUrl: (env.TRIPOT_PUBLIC_URL ?? `${scheme}://${shownHost}:${port}`).replace(/\/+$/, ""),
    publicUrlGiven: Boolean(env.TRIPOT_PUBLIC_URL),
    tls,
    // TRIPOT_TRUST_PROXY=1, plus ancien : un proxy sur cette même machine.
    proxies: trustedProxies([env.TRIPOT_TRUSTED_PROXIES ?? "", bool(env.TRIPOT_TRUST_PROXY) ? "127.0.0.0/8,::1" : ""].join(",")),
    allowedOrigins: (env.TRIPOT_ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    dataDir: resolve(cwd, env.TRIPOT_DATA_DIR ?? "data"),
    staticDir,
    lag: {
      latencyMs: num(env.TRIPOT_LAG_MS, NO_LAG.latencyMs, 0, 5000),
      jitterMs: num(env.TRIPOT_JITTER_MS, NO_LAG.jitterMs, 0, 2000),
      loss: num(env.TRIPOT_LOSS, NO_LAG.loss, 0, 0.5),
    },
    ice: iceConfig(env),
    limits: {
      maxConnections: num(env.TRIPOT_MAX_CONNECTIONS, 200, 1, 10_000),
      maxConnectionsPerIp: num(env.TRIPOT_MAX_CONNECTIONS_PER_IP, 12, 1, 1000),
      maxStrangers: num(env.TRIPOT_MAX_STRANGERS, 50, 1, 10_000),
      maxSockets: num(env.TRIPOT_MAX_SOCKETS, 800, 10, 100_000),
      maxSocketsPerIp: num(env.TRIPOT_MAX_SOCKETS_PER_IP, 600, 10, 100_000),
      maxRooms: num(env.TRIPOT_MAX_ROOMS, 50, 1, 10_000),
      maxGuestsPerIp: num(env.TRIPOT_MAX_GUESTS_PER_IP, 24, 1, 1000),
      connectionsPerMinutePerIp: num(env.TRIPOT_CONNECTIONS_PER_MINUTE_PER_IP, 90, 1, 10_000),
    },
  };
}
