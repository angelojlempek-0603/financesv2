"use client";

import { useEffect, useState } from "react";

export type ThemeMode = "auto" | "light" | "dark";
export const KEY = "pf_theme";

const sysDark = () => typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
export const resolve = (m: ThemeMode): "light" | "dark" => (m === "auto" ? (sysDark() ? "dark" : "light") : m);

function apply(m: ThemeMode) {
  const r = resolve(m);
  document.documentElement.dataset.theme = r;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", r === "dark" ? "#160c0f" : "#f8f2f1");
  return r;
}

/** Tema claro/escuro/automático, salvo no aparelho. */
export function useTheme() {
  const [mode, setModeState] = useState<ThemeMode>("auto");
  const [resolved, setResolved] = useState<"light" | "dark">("dark");
  useEffect(() => {
    let m: ThemeMode = "auto";
    try { m = (localStorage.getItem(KEY) as ThemeMode) || "auto"; } catch {}
    setModeState(m);
    setResolved(apply(m));
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => setResolved(apply((localStorage.getItem(KEY) as ThemeMode) || "auto"));
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const setMode = (m: ThemeMode) => {
    try { localStorage.setItem(KEY, m); } catch {}
    setModeState(m);
    setResolved(apply(m));
  };
  return { mode, resolved, setMode };
}

