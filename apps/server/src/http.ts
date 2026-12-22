import { readFileSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

export const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

export function securityHeaders(tls: boolean): Record<string, string> {
  const h: Record<string, string> = {
    "Content-Security-Policy": CSP,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  };
  if (tls) h["Strict-Transport-Security"] = "max-age=31536000";
  return h;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".glb": "model/gltf-binary",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".map": "application/json",
  ".txt": "text/plain; charset=utf-8",
};

const COMPRESSIBLE = new Set([".html", ".js", ".css", ".json", ".svg", ".txt", ".glb"]);

type Encoding = "br" | "gzip" | "identity";
interface CachedFile {
  mtime: number;
  bodies: Partial<Record<Encoding, Buffer>>;
}

function pickEncoding(accept: string | string[] | undefined, ext: string): Encoding {
  if (!COMPRESSIBLE.has(ext)) return "identity";
  const a = String(accept ?? "");
  return /\bbr\b/.test(a) ? "br" : /\bgzip\b/.test(a) ? "gzip" : "identity";
}

/** Résout un chemin d'URL dans `root` sans possibilité d'en sortir. null si invalide. */
export function safePath(root: string, urlPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath.split("?")[0] ?? "/");
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const base = resolve(root);
  const full = resolve(base, "." + normalize("/" + decoded));
  return full === base || full.startsWith(base + sep) ? full : null;
}

/** `api` : demandes de compte (/api/…), traitées avant les fichiers ; rend faux si l'adresse n'en est pas une. */
export function createHttpHandler(opts: { staticDir: string | null; tls: boolean; api?: (req: IncomingMessage, res: ServerResponse) => boolean }) {
  const headers = securityHeaders(opts.tls);
  // Le client buildé tient en quelques Mo : chaque fichier est lu et compressé une seule fois.
  const cache = new Map<string, CachedFile>();

  function body(file: string, mtime: number, enc: Encoding): Buffer {
    let c = cache.get(file);
    if (!c || c.mtime !== mtime) cache.set(file, (c = { mtime, bodies: {} }));
    const hit = c.bodies[enc];
    if (hit) return hit;
    const raw = (c.bodies.identity ??= readFileSync(file));
    return (c.bodies[enc] = enc === "br" ? brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }) : enc === "gzip" ? gzipSync(raw) : raw);
  }

  return (req: IncomingMessage, res: ServerResponse): void => {
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    const url = req.url ?? "/";
    if (opts.api?.(req, res)) return;

    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    if (url === "/healthz") {
      res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" }).end("ok");
      return;
    }
    if (!opts.staticDir) {
      res.writeHead(404).end();
      return;
    }

    let file = safePath(opts.staticDir, url);
    if (!file) {
      res.writeHead(400).end();
      return;
    }
    let st = tryStat(file);
    if (st?.isDirectory()) {
      file = join(file, "index.html");
      st = tryStat(file);
    }
    // SPA : toute route inconnue sans extension renvoie index.html.
    if (!st && extname(file) === "") {
      file = join(opts.staticDir, "index.html");
      st = tryStat(file);
    }
    if (!st?.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain" }).end("not found");
      return;
    }

    const ext = extname(file);
    // Les modèles 3D portent leur empreinte dans l'adresse, posée à la construction du client.
    const versioned = /^\/models\/[^?]+\?v=[0-9a-f]{10}$/.test(url);
    const enc = pickEncoding(req.headers["accept-encoding"], ext);
    let data: Buffer;
    try {
      data = body(file, st.mtimeMs, enc);
    } catch {
      res.writeHead(500).end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[ext] ?? "application/octet-stream",
      "Content-Length": data.length,
      "Cache-Control": url.startsWith("/assets/") || versioned ? "public, max-age=31536000, immutable" : "no-cache",
      ...(enc === "identity" ? {} : { "Content-Encoding": enc }),
      ...(COMPRESSIBLE.has(ext) ? { Vary: "Accept-Encoding" } : {}),
    });
    res.end(req.method === "HEAD" ? undefined : data);
  };
}

function tryStat(p: string) {
  try {
    return statSync(p);
  } catch {
    return undefined;
  }
}
