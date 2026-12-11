import BioLogin from "@/components/BioLogin";
import { getPasskeys } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { erro } = await searchParams;
  const hasBio = (await getPasskeys().catch(() => [])).length > 0;
  return (
    <main className="login">
      <div className="card login-card">
        <div className="logo">◐</div>
        <h1>Minhas Finanças</h1>
        {hasBio && <BioLogin />}
        <details open={!hasBio || Boolean(erro)} className="pw">
          {hasBio && <summary className="muted small">Entrar com senha</summary>}
          <form method="post" action="/api/login" className="login-form">
            {!hasBio && <p className="muted">Digite a senha do app</p>}
            <input type="password" name="password" placeholder="Senha" autoComplete="current-password" required autoFocus={!hasBio} />
            {erro && <p className="err">Senha incorreta</p>}
            <button type="submit" className="btn primary">Entrar</button>
          </form>
        </details>
      </div>
    </main>
  );
}
