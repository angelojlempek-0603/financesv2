import { NextResponse } from "next/server";
import { generateAuthenticationOptions, verifyAuthenticationResponse } from "@simplewebauthn/server";
import { cookies } from "next/headers";
import { rpInfo, setSession } from "@/lib/auth";
import { getPasskeys, savePasskeys } from "@/lib/store";

export const dynamic = "force-dynamic";
const CH = "pf_chal_auth";

/** Passo 1: desafio para entrar com a biometria. */
export async function GET() {
  const keys = await getPasskeys();
  if (!keys.length) return NextResponse.json({ error: "Nenhuma biometria cadastrada." }, { status: 400 });
  const { rpID } = await rpInfo();
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: "required",
    allowCredentials: keys.map((k) => ({ id: k.id, transports: k.transports as any })),
  });
  const res = NextResponse.json(options);
  res.cookies.set(CH, options.challenge, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 300 });
  return res;
}

/** Passo 2: confere a assinatura do aparelho e abre a sessão. */
export async function POST(req: Request) {
  const expectedChallenge = (await cookies()).get(CH)?.value;
  if (!expectedChallenge) return NextResponse.json({ error: "Desafio expirou, tente de novo." }, { status: 400 });
  const response = await req.json();
  const keys = await getPasskeys();
  const key = keys.find((k) => k.id === response.id);
  if (!key) return NextResponse.json({ error: "Biometria não reconhecida neste app." }, { status: 400 });
  const { rpID, origin } = await rpInfo();
  try {
    const v = await verifyAuthenticationResponse({
      response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
      credential: { id: key.id, publicKey: new Uint8Array(Buffer.from(key.publicKey, "base64url")) as Uint8Array<ArrayBuffer>, counter: key.counter, transports: key.transports },
    });
    if (!v.verified) throw new Error("Não verificado");
    key.counter = v.authenticationInfo.newCounter;
    await savePasskeys(keys);
    const res = NextResponse.json({ ok: true });
    res.cookies.delete(CH);
    await setSession(res);
    return res;
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
