import "server-only";
import { createHmac, timingSafeEqual } from "crypto";
import { cookies, headers } from "next/headers";
import type { NextResponse } from "next/server";
import { getBioConfig, getPasskeys } from "./store";

export const COOKIE = "pf_session";
const MONTH = 60 * 24 * 30;

function secret() {
  return process.env.APP_PASSWORD || "";
}

export function passwordRequired() {
  return Boolean(secret());
}

const sign = (v: string) => createHmac("sha256", secret()).update(`pluggy-finance-session-v2|${v}`).digest("hex");

export function checkPassword(pw: string) {
  const a = Buffer.from(pw || "");
  const b = Buffer.from(secret());
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Por quantos minutos a sessão vale sem uso: com biometria ativa, o que você escolheu; sem, 30 dias. */
export async function sessionMinutes() {
  try {
    const keys = await getPasskeys();
    if (!keys.length) return MONTH;
    return (await getBioConfig()).lockMinutes;
  } catch {
    return MONTH;
  }
}

export async function setSession(res: NextResponse) {
  const minutes = await sessionMinutes();
  const exp = Date.now() + minutes * 60_000;
  const value = `${exp}.${sign(String(exp))}`;
  res.cookies.set(COOKIE, value, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: Math.ceil(minutes * 60),
  });
}

export async function isAuthed() {
  if (!passwordRequired()) return true;
  const c = (await cookies()).get(COOKIE)?.value || "";
  const [exp, mac] = c.split(".");
  if (!exp || !mac || Number(exp) < Date.now()) return false;
  const good = sign(exp);
  return mac.length === good.length && timingSafeEqual(Buffer.from(mac), Buffer.from(good));
}

/** Domínio e origem do app (necessários para a biometria / WebAuthn). */
export async function rpInfo() {
  const h = await headers();
  const host = (h.get("x-forwarded-host") || h.get("host") || "localhost").split(",")[0].trim();
  const proto = (h.get("x-forwarded-proto") || (host.startsWith("localhost") ? "http" : "https")).split(",")[0].trim();
  return { rpID: host.replace(/:\d+$/, ""), origin: h.get("origin") || `${proto}://${host}` };
}
