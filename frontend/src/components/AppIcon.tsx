export function AppIcon({ className = "w-7 h-7" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 512 512"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="ydt-bg" x1="40" y1="24" x2="472" y2="488" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E1F26" />
          <stop offset="100%" stopColor="#111216" />
        </linearGradient>
        <linearGradient id="ydt-accent" x1="110" y1="120" x2="402" y2="392" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF5A4E" />
          <stop offset="100%" stopColor="#E11D48" />
        </linearGradient>
      </defs>
      <rect x="20" y="20" width="472" height="472" rx="112" fill="url(#ydt-bg)" stroke="#2E303B" strokeWidth="14" />
      <rect x="86" y="102" width="340" height="210" rx="34" fill="#181920" stroke="#343746" strokeWidth="12" />
      <path d="M222 154L322 207L222 260V154Z" fill="url(#ydt-accent)" />
      <rect x="86" y="346" width="340" height="58" rx="18" fill="#171820" stroke="#2D303D" strokeWidth="10" />
      <rect x="150" y="346" width="212" height="58" rx="14" fill="#FF5A4E" fillOpacity="0.26" stroke="#FF5A4E" strokeWidth="12" />
      <rect x="142" y="336" width="22" height="78" rx="9" fill="#FFF1F2" />
      <rect x="348" y="336" width="22" height="78" rx="9" fill="#FFF1F2" />
      <rect x="249" y="330" width="14" height="90" rx="7" fill="#FF5A4E" />
    </svg>
  );
}
