interface ArtProps {
  className?: string
}

/** Line-art delivery scooter used by the customer sidebar brand. */
export function ScooterLogo({ className = 'h-9 w-9' }: ArtProps) {
  return (
    <svg
      viewBox="0 0 52 42"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="31" r="6" />
      <circle cx="39" cy="31" r="6" />
      <path d="M12 31h9l5-13h9l4 8" />
      <path d="M27.5 14h7.5l2.5-6h4" />
      <path d="M37 31l5-17" />
      <path d="M18 25h10" />
      <rect x="23" y="8" width="9" height="7.5" rx="1.6" />
      <path d="M8 35h8M35 35h8" />
    </svg>
  )
}

/** Small rider scooter illustration for the "Book a Delivery" promo card. */
export function RiderIllustration({ className = 'h-40 w-auto' }: ArtProps) {
  return (
    <svg viewBox="0 0 360 250" fill="none" className={className} aria-hidden="true">
      {/* City backdrop */}
      <rect x="14" y="128" width="36" height="94" rx="4" fill="#F9C9A3" opacity="0.75" />
      <rect x="24" y="142" width="8" height="10" rx="2" fill="#FFF4E8" />
      <rect x="38" y="142" width="8" height="10" rx="2" fill="#FFF4E8" />
      <rect x="24" y="162" width="8" height="10" rx="2" fill="#FFF4E8" />
      <rect x="38" y="162" width="8" height="10" rx="2" fill="#FFF4E8" />
      <rect x="58" y="148" width="30" height="74" rx="4" fill="#F7BC8D" opacity="0.7" />
      <rect x="66" y="160" width="7" height="9" rx="2" fill="#FFF4E8" />
      <rect x="78" y="160" width="7" height="9" rx="2" fill="#FFF4E8" />
      <rect x="66" y="178" width="7" height="9" rx="2" fill="#FFF4E8" />
      <rect x="286" y="138" width="38" height="84" rx="4" fill="#F9C9A3" opacity="0.75" />
      <rect x="296" y="152" width="8" height="10" rx="2" fill="#FFF4E8" />
      <rect x="310" y="152" width="8" height="10" rx="2" fill="#FFF4E8" />
      <rect x="296" y="172" width="8" height="10" rx="2" fill="#FFF4E8" />
      <rect x="310" y="172" width="8" height="10" rx="2" fill="#FFF4E8" />

      {/* Ground shadow */}
      <ellipse cx="190" cy="228" rx="142" ry="10" fill="#E68A3C" opacity="0.28" />
      <rect x="0" y="224" width="360" height="8" rx="4" fill="#F2B27F" opacity="0.55" />

      {/* Wheels */}
      <circle cx="108" cy="198" r="32" fill="#2B211A" />
      <circle cx="108" cy="198" r="18" fill="#FFF7EF" />
      <circle cx="108" cy="198" r="8" fill="#C9B7A5" />
      <circle cx="270" cy="198" r="32" fill="#2B211A" />
      <circle cx="270" cy="198" r="18" fill="#FFF7EF" />
      <circle cx="270" cy="198" r="8" fill="#C9B7A5" />

      {/* Rear delivery box */}
      <rect x="52" y="102" width="72" height="64" rx="12" fill="#F25C05" stroke="#C2410C" strokeWidth="4" />
      <path d="M52 128h72" stroke="#C2410C" strokeWidth="4" />
      <rect x="78" y="113" width="20" height="9" rx="3" fill="#FFF3E6" />
      <path d="M62 166h52" stroke="#D94E00" strokeWidth="4" strokeLinecap="round" />

      {/* Rear rack + fender */}
      <path d="M112 166h24l8 18h-42c0-10 4-18 10-18Z" fill="#E95300" />
      <path d="M104 184h26" stroke="#2B211A" strokeWidth="7" strokeLinecap="round" />

      {/* Scooter body */}
      <path d="M126 180c2-28 26-46 58-46h40l14 46H126Z" fill="#F25C05" />
      <path d="M126 180h102" stroke="#D94E00" strokeWidth="5" strokeLinecap="round" />
      <path d="M242 152l20-48h22l5 16h-15l-10 32h-22Z" fill="#F25C05" />
      <path d="M250 110h34" stroke="#2B211A" strokeWidth="9" strokeLinecap="round" />
      <circle cx="288" cy="110" r="7" fill="#FFF3E6" stroke="#2B211A" strokeWidth="3" />

      {/* Footboard + seat */}
      <path d="M216 180h46l-5 13h-48Z" fill="#2B211A" />
      <path d="M160 136h68c10 0 16 7 16 13H160Z" fill="#2B211A" />

      {/* Rider leg */}
      <path d="M196 140c18 0 30 12 38 24l18 8" stroke="#1F2937" strokeWidth="19" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M246 170l16 7" stroke="#FFF3E6" strokeWidth="17" strokeLinecap="round" />
      <path d="M244 174l24 10" stroke="#2B211A" strokeWidth="10" strokeLinecap="round" />

      {/* Rider torso */}
      <path d="M178 140c-6-34 8-60 34-60 20 0 31 16 33 38l2 22h-69Z" fill="#FBBF24" />
      <path d="M210 84c6 14 7 32 4 52" stroke="#F59E0B" strokeWidth="5" strokeLinecap="round" />
      <path d="M214 100h24v18h-24z" fill="#FFF3E6" opacity="0.75" />
      <path d="M214 100h24" stroke="#E0A100" strokeWidth="3" />

      {/* Rider arm to handlebar */}
      <path d="M222 104c14 4 28 8 44 12" stroke="#FBBF24" strokeWidth="17" strokeLinecap="round" />
      <circle cx="268" cy="116" r="8" fill="#F2C29B" stroke="#D99A6C" strokeWidth="2" />

      {/* Neck + head */}
      <path d="M216 76h18v14h-18z" fill="#F2C29B" />
      <circle cx="226" cy="60" r="22" fill="#F2C29B" />
      <path d="M203 58c0-17 12-29 27-29 14 0 24 10 25 25-10-7-20-9-30-7-8 2-15 6-22 11Z" fill="#F25C05" />
      <path d="M246 50c5 4 8 10 8 17 5-5 6-13 2-19-3-4-7-6-11-7l1 9Z" fill="#D94E00" />
      <path d="M218 64c3 2 6 3 10 3" stroke="#B97448" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="226" cy="61" r="2.2" fill="#3B2A20" />
      <path d="M206 56c10-9 28-10 41-3" stroke="#FFF3E6" strokeWidth="5" strokeLinecap="round" opacity="0.85" />

      {/* Motion lines */}
      <path d="M20 186h26M8 198h30M28 210h18" stroke="#F25C05" strokeWidth="4" strokeLinecap="round" opacity="0.35" />
    </svg>
  )
}
