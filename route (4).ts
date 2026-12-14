import { NextResponse } from "next/server";
import { generateRegistrationOptions, verifyRegistrationResponse } from "@simplewebauthn/server";
import { cookies } from "next/headers";
import { isAuthed, rpInfo, setSession } from "@/lib/auth";
import { getPasskeys, savePasskeys, storeEnabled } from "@/lib/store";

export const dynamic = "force-dynamic";
const CH = "pf_chal_reg";

/** Passo 1: gera o desafio para cadastrar a biometria deste aparelho. */
export async function GET() {
  if (!(await isAuthed())) return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  if (!storeEnabled) return NextResponse.json({ error: "Ligue o banco de dados na Vercel para usar biometria." }, { status: 400 });
  const { rpID } = await rpInfo();
  const keys = await getPasskeys();
  const options = await generateRegistrationOptions({
    rpName: "Minhas Finanças",
    rpID,
    userName: "minhas-financas",
    userDisplayName: "Minhas Finanças",
    userID: new Uint8Array(new TextEncoder().encode("minhas-financas-owner")) as Uint8Array<ArrayBuffer>,
    attestationType: "none",
    excludeCredentials: keys.map((k) => ({ id: k.id, transports: k.transports })),
    authenticatorSelection: { residentKey: "preferred", userVerification: "required", authenticatorAttachment: "platform" },
  });
  const res = NextResponse.json(options);
  res.cookies.set(CH, options.challenge, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 300 });
  return res;
}

/** Passo 2: confere a resposta do aparelho e guarda a chave pública. */
export async function POST(req: Request) {
  if (!(await isAuthed())) return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  const expectedChallenge = (await cookies()).get(CH)?.value;
  if (!expectedChallenge) return NextResponse.json({ error: "Desafio expirou, tente de novo." }, { status: 400 });
  const { response, label } = await req.json();
  const { rpID, origin } = await rpInfo();
  try {
    const v = await verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
    if (!v.verified) throw new Error("Não verificado");
    const c = v.registrationInfo.credential;
    const keys = await getPasskeys();
    keys.push({
      id: c.id,
      publicKey: Buffer.from(c.publicKey).toString("base64url"),
      counter: c.counter,
      transports: c.transports,
      label: String(label || "Aparelho").slice(0, 60),
      createdAt: new Date().toISOString(),
    });
    await savePasskeys(keys);
    const res = NextResponse.json({ ok: true });
    res.cookies.delete(CH);
    await setSession(res); // a partir de agora a sessão segue o tempo de trava
    return res;
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
