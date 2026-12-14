"use client";

import { useEffect, useRef, useState } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { IFinger } from "./icons";

export default function BioLogin() {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tried = useRef(false);

  const go = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const opts = await (await fetch("/api/passkey/login", { cache: "no-store" })).json();
      if (opts.error) throw new Error(opts.error);
      const resp = await startAuthentication({ optionsJSON: opts });
      const r = await fetch("/api/passkey/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(resp) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Falhou");
      location.replace("/");
    } catch (e: any) {
      setMsg(e?.name === "NotAllowedError" ? "Cancelado. Toque para tentar de novo." : e.message || "Não foi possível usar a biometria.");
      setBusy(false);
    }
  };

  // tenta abrir a biometria assim que a tela aparece
  useEffect(() => {
    if (tried.current) return;
    tried.current = true;
    go();
  }, []); // eslint-disable-line

  return (
    <div className="bio">
      <button type="button" className="btn primary bio-btn" onClick={go} disabled={busy}>
        <IFinger size={22} /> {busy ? "Aguardando biometria…" : "Entrar com biometria"}
      </button>
      {msg && <p className="err">{msg}</p>}
    </div>
  );
}
