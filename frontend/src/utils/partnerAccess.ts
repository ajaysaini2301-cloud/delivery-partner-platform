import type { AuthUser } from '../api'

export function isPartnerApproved(user: AuthUser): boolean {
  return user.partner_approval_status === 'approved'
}

export function isActivePartnerWorkspace(user: AuthUser): boolean {
  return (
    user.roles.includes('partner') &&
    user.active_role === 'partner' &&
    isPartnerApproved(user)
  )
}

export function partnerOnboardingPath(user: AuthUser): string {
  return user.partner_approval_status === 'rejected'
    ? '/partner/profile?tab=status'
    : '/partner/profile'
}

export function partnerApprovalLabel(status: string | null): string {
  switch (status) {
    case 'approved':
      return 'Approved'
    case 'pending':
      return 'Approval pending'
    case 'rejected':
      return 'Rejected'
    default:
      return 'Profile not started'
  }
}
