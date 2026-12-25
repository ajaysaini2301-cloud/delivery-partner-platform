import type { ApprovalStatus, KycStatus } from '../../types/partner'
import {
  APPROVAL_STATUS_LABELS,
  APPROVAL_STATUS_STYLES,
  KYC_STATUS_LABELS,
  KYC_STATUS_STYLES,
} from '../../utils/partnerPresentation'

interface AdminApplicationStatusChipProps {
  kycStatus: KycStatus
  approvalStatus: ApprovalStatus
  className?: string
}

function compositeStatus(kycStatus: KycStatus, approvalStatus: ApprovalStatus) {
  const approvalConflict =
    (approvalStatus === 'approved' && kycStatus !== 'approved') ||
    (approvalStatus === 'rejected' && kycStatus !== 'rejected')

  if (approvalConflict) {
    return {
      label: `${KYC_STATUS_LABELS[kycStatus]} · ${APPROVAL_STATUS_LABELS[approvalStatus]}`,
      style: APPROVAL_STATUS_STYLES[approvalStatus],
      title: 'KYC status and approval status differ; review carefully.',
    }
  }

  return {
    label: KYC_STATUS_LABELS[kycStatus],
    style: KYC_STATUS_STYLES[kycStatus],
    title:
      approvalStatus === 'pending'
        ? 'Approval pending final KYC review'
        : APPROVAL_STATUS_LABELS[approvalStatus],
  }
}

export default function AdminApplicationStatusChip({
  kycStatus,
  approvalStatus,
  className = '',
}: AdminApplicationStatusChipProps) {
  const status = compositeStatus(kycStatus, approvalStatus)
  return (
    <span
      title={status.title}
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${status.style} ${className}`}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {status.label}
    </span>
  )
}
