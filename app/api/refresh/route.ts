import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { isConfigured, refreshItems } from "@/lib/pluggy";

export const dynamic = "force-dynamic";

export async function POST() {
  if (!(await isAuthed())) return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  if (!isConfigured()) return NextResponse.json({ results: ["Modo demonstração: nada para sincronizar."] });
  try {
    return NextResponse.json({ results: await refreshItems() });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
