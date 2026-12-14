import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { isConfigured, loadFinanceData } from "@/lib/pluggy";
import { demoData } from "@/lib/demo";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Dados completos (com campos originais da Pluggy) para o arquivo de diagnóstico. */
export async function GET() {
  if (!(await isAuthed())) return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  try {
    const data = isConfigured() ? await loadFinanceData(true, true) : demoData();
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || String(e) }, { status: 500 });
  }
}
