"use client";

import { useState } from "react";
import { IEye, IEyeOff } from "./icons";

export default function PasswordField({ autoFocus }: { autoFocus?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <div className="pw-field">
      <input type={show ? "text" : "password"} name="password" placeholder="Senha do app" autoComplete="current-password" required autoFocus={autoFocus} aria-label="Senha do app" />
      <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Ocultar senha" : "Mostrar senha"}>
        {show ? <IEyeOff size={19} /> : <IEye size={19} />}
      </button>
    </div>
  );
}
