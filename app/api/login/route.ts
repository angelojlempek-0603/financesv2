import { NextResponse } from "next/server";
import { checkPassword, setSession } from "@/lib/auth";
import { clearTries, countTry } from "@/lib/store";

const PER_IP = 8; // tentativas por aparelho a cada 15 minutos
const TOTAL = 60; // somando todos

export async function POST(req: Request) {
  const to = (path: string) => NextResponse.redirect(new URL(path, req.url), 303);
  const ip = (req.headers.get("x-forwarded-for") || "local").split(",")[0].trim();
  // conta antes de conferir: tentativas em paralelo não escapam
  const [mine, all] = await Promise.all([countTry(ip), countTry("todos")]);
  if (mine > PER_IP || all > TOTAL) return to("/login?erro=espera");
  const form = await req.formData();
  if (!checkPassword(String(form.get("password") || ""))) return to("/login?erro=1");
  await clearTries(ip);
  const res = to("/");
  await setSession(res);
  return res;
}
