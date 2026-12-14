import { NextResponse } from "next/server";
import { isAuthed, passwordRequired, setSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Mantém a sessão viva enquanto o app está aberto; responde 401 quando a trava venceu. */
export async function POST() {
  if (!(await isAuthed())) return NextResponse.json({ ok: false }, { status: 401 });
  const res = NextResponse.json({ ok: true });
  if (passwordRequired()) await setSession(res);
  return res;
}
