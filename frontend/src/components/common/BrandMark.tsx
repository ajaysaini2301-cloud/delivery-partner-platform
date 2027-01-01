interface BrandProps {
  className?: string
}

/**
 * The platform's app icon (served from /public/app-icon.png, a resized copy of the supplied artwork).
 * It is already an orange rounded square, so a white ring and soft shadow keep it visible on the orange sidebars.
 */
export function BrandBadge({ className = 'h-11 w-11' }: BrandProps) {
  return (
    <img
      src="/app-icon.png"
      alt="Delivery Partner Platform"
      width={192}
      height={192}
      draggable={false}
      className={`shrink-0 rounded-[23%] object-cover ring-2 ring-white/90 shadow-[0_8px_20px_rgba(122,40,0,0.25)] ${className}`}
    />
  )
}
