// Ícones em traço (24×24), herdam a cor do texto.
type P = { size?: number; className?: string };
const S = ({ size = 22, className, children }: P & { children: React.ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    {children}
  </svg>
);

export const IHome = (p: P) => <S {...p}><path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z" /></S>;
export const IPie = (p: P) => <S {...p}><path d="M12 3v9h9" /><path d="M20.5 15.5A9 9 0 1 1 8.5 3.7" /></S>;
export const ICard = (p: P) => <S {...p}><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="M3 10h18M7 15h3" /></S>;
export const IForecast = (p: P) => <S {...p}><path d="M3 17 9 11l4 4 7-8" /><path d="M15 7h5v5" strokeDasharray="0" /></S>;
export const IInvest = (p: P) => <S {...p}><path d="M5 20V12M10 20V8M15 20v-5M20 20V5" /></S>;
export const ICalendar = (p: P) => <S {...p}><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></S>;
export const IGear = (p: P) => (
  <S {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </S>
);
export const IRefresh = (p: P) => <S {...p}><path d="M20 11a8 8 0 0 0-14.6-4.5L4 8" /><path d="M4 3.5V8h4.5" /><path d="M4 13a8 8 0 0 0 14.6 4.5L20 16" /><path d="M20 20.5V16h-4.5" /></S>;
export const ILogout = (p: P) => <S {...p}><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="M10 8l-4 4 4 4M6 12h10" /></S>;
export const ISun = (p: P) => <S {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" /></S>;
export const IMoon = (p: P) => <S {...p}><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></S>;
export const IAuto = (p: P) => <S {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5v17A8.5 8.5 0 0 0 12 3.5z" fill="currentColor" stroke="none" /></S>;
export const IFinger = (p: P) => (
  <S {...p}>
    <path d="M6.5 6.5A8 8 0 0 1 20 12v1.5" /><path d="M4 10.5A8 8 0 0 0 4 13" /><path d="M8 12a4 4 0 0 1 8 0v2a10 10 0 0 1-1.2 4.6" />
    <path d="M12 12v2.5a14 14 0 0 1-2.3 6" /><path d="M7.6 16.2A13 13 0 0 1 8 12" /><path d="M19.2 17.8a16 16 0 0 0 .8-3" />
  </S>
);
export const IEye = (p: P) => <S {...p}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3" /></S>;
export const IEyeOff = (p: P) => <S {...p}><path d="M3 3l18 18" /><path d="M10.6 5.6A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-3 3.6M6.3 6.6A16 16 0 0 0 2.5 12S6 18.5 12 18.5a9 9 0 0 0 4-.9" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></S>;
export const ILock = (p: P) => <S {...p}><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></S>;

/** Marca do app: a carteirinha sorridente (mesmo desenho do ícone instalado). */
export function Logo({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
      <rect width="512" height="512" rx="128" fill="#f6dde2" />
      <circle cx="318" cy="150" r="74" fill="#e9a93f" />
      <circle cx="318" cy="150" r="56" fill="#f6c766" />
      <rect x="92" y="196" width="328" height="228" rx="80" fill="#8a2a47" />
      <path d="M92 262c0-36 30-66 66-66h196c36 0 66 30 66 66v6c-46 30-104 46-164 46s-118-16-164-46z" fill="#5a1a2b" />
      <circle cx="256" cy="310" r="19" fill="#edb7bf" />
      <ellipse cx="200" cy="356" rx="16" ry="19" fill="#2b1218" />
      <ellipse cx="312" cy="356" rx="16" ry="19" fill="#2b1218" />
      <circle cx="205" cy="349" r="5.5" fill="#fff" />
      <circle cx="317" cy="349" r="5.5" fill="#fff" />
      <path d="M236 382c11 13 29 13 40 0" stroke="#2b1218" strokeWidth="10" fill="none" strokeLinecap="round" />
      <ellipse cx="160" cy="384" rx="22" ry="13" fill="#f08aa3" />
      <ellipse cx="352" cy="384" rx="22" ry="13" fill="#f08aa3" />
    </svg>
  );
}

export const IGoal = (p: { size?: number; className?: string }) => (
  <svg width={p.size ?? 22} height={p.size ?? 22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={p.className} aria-hidden="true">
    <circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1" fill="currentColor" />
  </svg>
);
export const ICart = (p: { size?: number }) => (
  <svg width={p.size ?? 20} height={p.size ?? 20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 4h2l2.2 10.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L20.5 8H6.2" /><circle cx="9.5" cy="19.5" r="1.3" /><circle cx="17" cy="19.5" r="1.3" />
  </svg>
);
export const IMeal = (p: { size?: number }) => (
  <svg width={p.size ?? 20} height={p.size ?? 20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 11v10" /><path d="M17 21V3c-2 1-3.5 3.5-3.5 7 0 2 1 3 3.5 3" />
  </svg>
);
export const ICash = (p: { size?: number }) => (
  <svg width={p.size ?? 20} height={p.size ?? 20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2.5" y="6" width="19" height="12" rx="2" /><circle cx="12" cy="12" r="2.6" /><path d="M6 9.5v5M18 9.5v5" />
  </svg>
);
