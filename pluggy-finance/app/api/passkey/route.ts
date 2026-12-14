import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { getBioConfig, getPasskeys, saveBioConfig, savePasskeys, storeEnabled } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Situação da biometria. */
export async function GET() {
  if (!(await isAuthed())) return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  if (!storeEnabled) return NextResponse.json({ available: false, passkeys: [], lockMinutes: 5 });
  const [keys, cfg] = await Promise.all([getPasskeys(), getBioConfig()]);
  return NextResponse.json({ available: true, passkeys: keys.map((k) => ({ id: k.id, label: k.label, createdAt: k.createdAt })), ...cfg });
}

/** Altera o tempo de trava. */
export async function PATCH(req: Request) {
  if (!(await isAuthed())) return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  const { lockMinutes } = await req.json();
  const m = Number(lockMinutes);
  if (!(m >= 1 && m <= 60 * 24 * 30)) return NextResponse.json({ error: "valor inválido" }, { status: 400 });
  await saveBioConfig({ lockMinutes: m });
  return NextResponse.json({ ok: true });
}

/** Remove um aparelho (id) ou todos. */
export async function DELETE(req: Request) {
  if (!(await isAuthed())) return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  const keys = await getPasskeys();
  await savePasskeys(id ? keys.filter((k) => k.id !== id) : []);
  return NextResponse.json({ ok: true });
}
