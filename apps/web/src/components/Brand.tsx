export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <defs>
        <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#22e3ff" />
          <stop offset="1" stopColor="#7c5cff" />
        </linearGradient>
      </defs>
      <path d="M32 5 55.4 18.5v27L32 59 8.6 45.5v-27z" fill="rgba(34,227,255,.06)" stroke="url(#lg)" strokeWidth="2.5" />
      <g className="logo-sweep">
        <path d="M32 32 L32 14 A18 18 0 0 1 47.6 23 Z" fill="url(#lg)" opacity=".55" />
      </g>
      <circle cx="32" cy="32" r="11" fill="none" stroke="url(#lg)" strokeWidth="1.6" opacity=".6" />
      <circle cx="32" cy="32" r="3.4" fill="#2ff5a0" />
    </svg>
  );
}

export function Brand({ large = false, tagline }: { large?: boolean; tagline: string }) {
  return (
    <div className={`brand ${large ? 'brand-lg' : ''}`}>
      <LogoMark size={large ? 64 : 34} />
      {/* Brand wordmark and tagline are English by design: lang="en" keeps CSS uppercasing from
          applying locale rules (in Turkish, "i" would otherwise become "İ"). */}
      <div className="brand-text" lang="en" translate="no">
        <span className="brand-name">
          SUPER <b>IP</b> SCANNER
        </span>
        <span className="brand-sub">{tagline}</span>
      </div>
    </div>
  );
}

export function Radar({ active, size = 180 }: { active: boolean; size?: number }) {
  return (
    <div className={`radar ${active ? 'on' : ''}`} style={{ width: size, height: size }}>
      <div className="radar-ring r1" />
      <div className="radar-ring r2" />
      <div className="radar-ring r3" />
      <div className="radar-cross" />
      <div className="radar-sweep" />
      <span className="radar-blip b1" />
      <span className="radar-blip b2" />
      <span className="radar-blip b3" />
      <div className="radar-core" />
    </div>
  );
}
