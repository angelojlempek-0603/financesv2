import "server-only";
import { Redis } from "@upstash/redis";

// A integração Upstash da Vercel cria KV_REST_API_URL/TOKEN; o Upstash direto usa UPSTASH_REDIS_REST_URL/TOKEN.
const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

// DEV_MEMORY_STORE=1 usa memória (só para testes locais; perde tudo ao reiniciar)
const g = globalThis as unknown as { __pfMem?: Map<string, unknown> };
const mem = (g.__pfMem ??= new Map<string, unknown>());
const memStore = { get: async (k: string) => mem.get(k) ?? null, set: async (k: string, v: unknown) => void mem.set(k, v) };

export const storeEnabled = Boolean(url && token) || process.env.DEV_MEMORY_STORE === "1";
const redis: { get: (k: string) => Promise<unknown>; set: (k: string, v: any) => Promise<unknown> } | null =
  url && token ? new Redis({ url, token }) : process.env.DEV_MEMORY_STORE === "1" ? memStore : null;
const KEY = "pf:settings:v1";

export async function readSettings(): Promise<unknown | null> {
  if (!redis) return null;
  return (await redis.get(KEY)) ?? null;
}

export async function writeSettings(value: unknown) {
  if (!redis) throw new Error("Banco de dados não configurado");
  await redis.set(KEY, value);
}

// ---------- tentativas de senha ----------
const WINDOW = 15 * 60; // segundos
const hits = new Map<string, { n: number; end: number }>(); // sem banco de dados, conta na memória do servidor
/** Conta mais uma tentativa e diz quantas já foram nos últimos 15 minutos. */
export async function countTry(who: string): Promise<number> {
  const slot = Math.floor(Date.now() / 1000 / WINDOW);
  const key = `pf:login:${who}:${slot}`;
  if (url && token) {
    try {
      const r = new Redis({ url, token });
      const n = await r.incr(key);
      if (n === 1) await r.expire(key, WINDOW);
      return n;
    } catch { /* banco fora do ar: segue pela memória */ }
  }
  for (const [k, v] of hits) if (v.end < Date.now()) hits.delete(k);
  const h = hits.get(key) || { n: 0, end: Date.now() + WINDOW * 1000 };
  h.n++;
  hits.set(key, h);
  return h.n;
}
export async function clearTries(who: string) {
  const key = `pf:login:${who}:${Math.floor(Date.now() / 1000 / WINDOW)}`;
  hits.delete(key);
  if (url && token) await new Redis({ url, token }).del(key).catch(() => 0);
}

// ---------- biometria (passkeys) ----------
export interface StoredPasskey {
  id: string;
  publicKey: string; // base64url
  counter: number;
  transports?: string[];
  label: string;
  createdAt: string;
}
const PK = "pf:passkeys:v1";
const BIO = "pf:bio:v1";

export async function getPasskeys(): Promise<StoredPasskey[]> {
  if (!redis) return [];
  return ((await redis.get(PK)) as StoredPasskey[] | null) || [];
}
export async function savePasskeys(list: StoredPasskey[]) {
  if (!redis) throw new Error("Banco de dados não configurado");
  await redis.set(PK, list);
}
export async function getBioConfig(): Promise<{ lockMinutes: number }> {
  const def = { lockMinutes: 5 };
  if (!redis) return def;
  return { ...def, ...(((await redis.get(BIO)) as object | null) || {}) };
}
export async function saveBioConfig(c: { lockMinutes: number }) {
  if (!redis) throw new Error("Banco de dados não configurado");
  await redis.set(BIO, c);
}

