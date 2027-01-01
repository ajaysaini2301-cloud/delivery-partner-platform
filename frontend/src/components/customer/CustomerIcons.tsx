import type { ReactNode, SVGProps } from 'react'

export type CustomerIconName =
  | 'home'
  | 'book'
  | 'orders'
  | 'pin'
  | 'wallet'
  | 'tag'
  | 'support'
  | 'gift'
  | 'logout'
  | 'bell'
  | 'help'
  | 'chevron-down'
  | 'chevron-right'
  | 'menu'
  | 'close'
  | 'calendar'
  | 'box'
  | 'check'
  | 'arrow-right'
  | 'chat'
  | 'navigation'
  | 'clock'
  | 'truck'
  | 'star'
  | 'user'
  | 'arrow-left'
  | 'send'
  | 'wave'
  | 'trend-up'
  | 'bot'
  | 'plus'
  | 'x-circle'
  | 'wrench'
  | 'settings'
  | 'file'
  | 'upload'

const ICONS: Record<CustomerIconName, ReactNode> = {
  home: (
    <>
      <path d="M3.5 10.5 12 3l8.5 7.5" />
      <path d="M5.5 9.5V20h13V9.5" />
      <path d="M9.5 20v-5.5h5V20" />
    </>
  ),
  book: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  orders: (
    <>
      <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" />
      <path d="m4.5 7.8 7.5 4.2 7.5-4.2M12 12v9" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s7-5.2 7-11a7 7 0 1 0-14 0c0 5.8 7 11 7 11Z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  wallet: (
    <>
      <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6.5A2.5 2.5 0 0 1 4 16.5v-9Z" />
      <path d="M4 8h16M15 12h5" />
      <circle cx="16" cy="12" r=".6" fill="currentColor" stroke="none" />
    </>
  ),
  tag: (
    <>
      <path d="m20 13-7 7-9-9V4h7l9 9Z" />
      <circle cx="8.5" cy="8.5" r="1.3" />
    </>
  ),
  support: (
    <>
      <path d="M4 13v-1a8 8 0 0 1 16 0v1" />
      <path d="M4 13h2.5A1.5 1.5 0 0 1 8 14.5v3A1.5 1.5 0 0 1 6.5 19H5a1 1 0 0 1-1-1v-5ZM20 13h-2.5a1.5 1.5 0 0 0-1.5 1.5v3a1.5 1.5 0 0 0 1.5 1.5H19a1 1 0 0 0 1-1v-5Z" />
      <path d="M17 19.5c0 1.4-2 2.5-5 2.5" />
    </>
  ),
  gift: (
    <>
      <rect x="3.5" y="8" width="17" height="4" rx="1" />
      <path d="M5 12v8h14v-8M12 8v12" />
      <path d="M12 8c-1.5-3.5-5.5-3-5.5-.5 0 1.2 1.7.5 5.5.5Zm0 0c1.5-3.5 5.5-3 5.5-.5 0 1.2-1.7.5-5.5.5Z" />
    </>
  ),
  logout: (
    <>
      <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" />
      <path d="m14 8 4 4-4 4M18 12H9" />
    </>
  ),
  bell: (
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z" />
      <path d="M10 21h4" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.7 9a2.5 2.5 0 1 1 4 2c-1.1.8-1.7 1.4-1.7 2.5" />
      <circle cx="12" cy="17" r=".7" fill="currentColor" stroke="none" />
    </>
  ),
  'chevron-down': <path d="m7 10 5 5 5-5" />,
  'chevron-right': <path d="m9 6 6 6-6 6" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path d="M7.5 3v4M16.5 3v4M3.5 10h17" />
    </>
  ),
  box: (
    <>
      <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" />
      <path d="m4.5 7.8 7.5 4.2 7.5-4.2M12 12v9" />
    </>
  ),
  check: <path d="m5 12.5 4.2 4.2L19 7" />,
  'arrow-right': <path d="M5 12h14M13 6l6 6-6 6" />,
  chat: (
    <>
      <path d="M20 12a8 8 0 0 1-8 8H5l2-3a8 8 0 1 1 13-5Z" />
      <path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01" strokeWidth="2.6" />
    </>
  ),
  navigation: <path d="m3.5 11 17-7-7 17-2.5-7.5L3.5 11Z" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  truck: (
    <>
      <path d="M3 6.5h10.5v9.5H3zM13.5 9.5H18l3 3v3.5h-7.5z" />
      <circle cx="7" cy="17.5" r="1.8" />
      <circle cx="17" cy="17.5" r="1.8" />
    </>
  ),
  star: <path d="m12 3.8 2.55 5.17 5.7.83-4.13 4.02.98 5.68L12 16.82 6.9 19.5l.98-5.68L3.75 9.8l5.7-.83L12 3.8Z" />,
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </>
  ),
  'arrow-left': <path d="M19 12H5M11 6l-6 6 6 6" />,
  send: (
    <>
      <path d="M21 3 3 10.5l7 3 3 7L21 3Z" />
      <path d="m10 13.5 11-10.5" />
    </>
  ),
  wave: (
    <>
      <path d="M7.8 12.4V6.6a1.4 1.4 0 0 1 2.8 0v4.3" />
      <path d="M10.6 10.9V5.2a1.4 1.4 0 0 1 2.8 0v5.2" />
      <path d="M13.4 10.4V6a1.4 1.4 0 0 1 2.8 0v4.9" />
      <path d="M16.2 10.9V8.1a1.4 1.4 0 0 1 2.8 0v5.4c0 3.9-2.5 6.5-6 6.5-2.4 0-4-.9-5.4-2.9l-3.3-4.5a1.5 1.5 0 0 1 2.3-1.9l1.8 1.8" />
      <path d="M2.4 6.7c.3-1.2 1-2.2 2-2.9M2.2 10.7c.3-.9.8-1.6 1.5-2.2" />
    </>
  ),
  'trend-up': (
    <>
      <path d="m3.5 16.5 5.5-5.5 3.8 3.8 7.7-7.7" />
      <path d="M15.5 7.1h5v5" />
    </>
  ),
  bot: (
    <>
      <rect x="4" y="8" width="16" height="12" rx="4" />
      <path d="M12 8V5" />
      <circle cx="12" cy="4" r="1" fill="currentColor" stroke="none" />
      <path d="M9 13.5h.01M15 13.5h.01" strokeWidth="2.5" />
      <path d="M9.5 17h5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  'x-circle': (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m15 9-6 6M9 9l6 6" />
    </>
  ),
  wrench: (
    <>
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.2-3.2a6 6 0 0 1-7.8 7.8l-7.6 7.6a2.1 2.1 0 0 1-3-3l7.6-7.6a6 6 0 0 1 7.8-7.8l-3.2 3.2Z" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.86l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.86-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.35a1.7 1.7 0 0 0-1.86.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.86 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.65 9a1.7 1.7 0 0 0-.34-1.86l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.65a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15 4.65a1.7 1.7 0 0 0 1.86-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.35 9c.2.6.8 1.03 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.56 1.03Z" />
    </>
  ),
  file: (
    <>
      <path d="M14 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5L14 3.5Z" />
      <path d="M14 3.5v5h5M8.5 13h7M8.5 16.5h4.5" />
    </>
  ),
  upload: (
    <>
      <path d="M12 16V4M7 9l5-5 5 5" />
      <path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </>
  ),
}

interface CustomerIconProps extends SVGProps<SVGSVGElement> {
  name: CustomerIconName
}

export function CustomerIcon({ name, className = 'h-5 w-5', ...rest }: CustomerIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...rest}
    >
      {ICONS[name]}
    </svg>
  )
}
