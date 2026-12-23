import type { KycStatus } from '../../types/partner'
import { KYC_STATUS_LABELS, KYC_STATUS_STYLES } from '../../utils/partnerPresentation'

interface KycStatusBadgeProps {
  status: KycStatus
  className?: string
}

export default function KycStatusBadge({ status, className = '' }: KycStatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${KYC_STATUS_STYLES[status]} ${className}`}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {KYC_STATUS_LABELS[status]}
    </span>
  )
}
