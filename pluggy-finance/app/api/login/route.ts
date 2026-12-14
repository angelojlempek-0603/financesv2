import { NextResponse } from "next/server";
import { checkPassword, setSession } from "@/lib/auth";

export async function POST(req: Request) {
  const form = await req.formData();
  const ok = checkPassword(String(form.get("password") || ""));
  const res = NextResponse.redirect(new URL(ok ? "/" : "/login?erro=1", req.url), 303);
  if (ok) await setSession(res);
  return res;
}
