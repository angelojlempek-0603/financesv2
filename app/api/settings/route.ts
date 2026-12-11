import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { readSettings, storeEnabled, writeSettings } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAuthed())) return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  if (!storeEnabled) return NextResponse.json({ enabled: false });
  try {
    return NextResponse.json({ enabled: true, settings: await readSettings() });
  } catch (e: any) {
    return NextResponse.json({ enabled: true, error: e.message }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  if (!(await isAuthed())) return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  if (!storeEnabled) return NextResponse.json({ enabled: false });
  const body = await req.text();
  if (body.length > 2_000_000) return NextResponse.json({ error: "configurações grandes demais" }, { status: 413 });
  try {
    await writeSettings(JSON.parse(body));
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
