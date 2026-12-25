import { redirect } from "next/navigation";
import BioLogin from "@/components/BioLogin";
import PasswordField from "@/components/PasswordField";
import { ILock, Logo } from "@/components/icons";
import { isAuthed } from "@/lib/auth";
import { getPasskeys } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { erro } = await searchParams;
  // já está logado (ex.: gesto de voltar do celular): volta direto para o app
  if (await isAuthed()) redirect("/");
  const hasBio = (await getPasskeys().catch(() => [])).length > 0;
  const hour = Number(new Date().toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "America/Sao_Paulo" }));
  const hello = hour < 5 ? "Boa noite" : hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  return (
    <main className="login">
      <div className="login-grid" aria-hidden="true">
        {Array.from({ length: 35 }, (_, i) => <i key={i} className={i === 17 ? "today" : ""} style={{ opacity: i === 17 ? 1 : ((i * 37) % 11) / 16 + 0.08 }} />)}
      </div>
      <section className="login-panel">
        <Logo size={52} />
        <p className="login-hello">{hello}</p>
        <h1>Minhas Finanças</h1>
        <p className="login-sub">Contas, cartões e investimentos num lugar só.</p>
        {hasBio && <BioLogin />}
        {hasBio ? (
          <details open={Boolean(erro)} className="pw">
            <summary>Entrar com senha</summary>
            <LoginForm erro={erro} />
          </details>
        ) : (
          <LoginForm erro={erro} autoFocus />
        )}
        <p className="login-foot"><ILock size={14} /> Só leitura: o app não movimenta nada nos seus bancos.</p>
      </section>
    </main>
  );
}

function LoginForm({ erro, autoFocus }: { erro?: string; autoFocus?: boolean }) {
  return (
    <form method="post" action="/api/login" className="login-form">
      <PasswordField autoFocus={autoFocus} />
      {erro && <p className="err" role="alert">{erro === "espera" ? "Muitas tentativas. Espere 15 minutos e tente de novo, ou entre com a biometria, se já ativou." : "Senha incorreta. Confira maiúsculas e espaços."}</p>}
      <button type="submit" className="btn primary">Entrar</button>
    </form>
  );
}
