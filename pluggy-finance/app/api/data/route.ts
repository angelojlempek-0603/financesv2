import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { isConfigured, loadFinanceData } from "@/lib/pluggy";
import { demoData } from "@/lib/demo";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await isAuthed())) return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  const force = new URL(req.url).searchParams.has("force");
  try {
    const data = isConfigured() ? await loadFinanceData(force) : demoData();
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || String(e) }, { status: 500 });
  }
}
