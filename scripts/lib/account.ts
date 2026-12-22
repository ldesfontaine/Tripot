/*
 * Un navigateur sans fenêtre, pour les robots, le client texte et les tests : il crée son compte ou se
 * connecte par les mêmes demandes HTTP que la page, garde ses cookies et ouvre le WebSocket avec. Rien
 * ici ne contourne la connexion : il faut un vrai lien d'invitation ou un vrai mot de passe.
 */
import { randomBytes } from "node:crypto";

export interface Reply<T = any> {
  status: number;
  body: T;
  /** En-têtes Set-Cookie bruts. */
  set: string[];
}

export class Visitor {
  readonly origin: string;
  readonly jar = new Map<string, string>();

  constructor(url: string, cookies: Record<string, string> = {}) {
    this.origin = new URL(url).origin;
    for (const [k, v] of Object.entries(cookies)) this.jar.set(k, v);
  }

  get cookie(): string {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  /** En-têtes d'ouverture du WebSocket. */
  get headers(): Record<string, string> {
    return { Origin: this.origin, ...(this.jar.size ? { Cookie: this.cookie } : {}) };
  }

  get wsUrl(): string {
    return `${this.origin.replace(/^http/, "ws")}/ws`;
  }

  async call<T = any>(path: string, init: RequestInit = {}): Promise<Reply<T>> {
    const res = await fetch(`${this.origin}${path}`, { ...init, headers: { ...this.headers, ...(init.headers as Record<string, string>) } });
    const set = res.headers.getSetCookie();
    for (const c of set) {
      const [, k, v, rest] = /^([^=]+)=([^;]*)(.*)$/.exec(c)!;
      if (!v || /Max-Age=0\b/.test(rest!)) this.jar.delete(k!);
      else this.jar.set(k!, v);
    }
    const text = await res.text();
    return { status: res.status, body: (text.startsWith("{") || text === "null" ? JSON.parse(text) : text) as T, set };
  }

  session = () => this.call("/api/session");

  post<T = any>(name: string, body: unknown, headers: Record<string, string> = {}): Promise<Reply<T>> {
    return this.call<T>(`/api/${name}`, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", ...headers } });
  }

  async must<T = any>(name: string, body: unknown): Promise<T> {
    const r = await this.post<T>(name, body);
    if (r.status !== 200) throw new Error(`${name} refusé : ${JSON.stringify(r.body)}`);
    return r.body;
  }
}

export const linkToken = (link: string): string => /#invite=([\w-]+)/.exec(link)?.[1] ?? link;

/** Mot de passe jetable d'un robot. */
export const robotPassword = (): string => randomBytes(12).toString("base64url");

/** Crée un compte avec un lien d'invitation à usage unique. */
export async function signup(link: string, name: string, password = robotPassword()): Promise<Visitor> {
  const v = new Visitor(link);
  await v.must("signup", { token: linkToken(link), name, password, keep: true });
  return v;
}

export async function login(url: string, name: string, password: string): Promise<Visitor> {
  const v = new Visitor(url);
  await v.must("login", { name, password, keep: true });
  return v;
}
