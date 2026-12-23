export function adminErrorMessage(code: string): string {
  switch (code) {
    case 'network_error':
      return 'Could not reach the server. Check that the backend is running and try again.'
    case 'request_failed':
      return 'We could not complete that request. Please try again.'
    case 'too_many_login_attempts':
      return 'Too many failed login attempts. Wait 15 minutes and try again.'
    case 'invalid_admin_credentials':
      return 'The email/mobile number or password is incorrect.'
    case 'admin_access_denied':
      return 'This Admin account is not active. Ask the system owner to check the Admin provisioning.'
    case 'admin_authentication_required':
    case 'unauthenticated':
      return 'Your Admin session has expired. Please log in again.'
    case 'invalid_request':
      return 'Some details are missing or invalid. Review the form and try again.'
    case 'invalid_admin_data':
      return 'Enter a valid Admin name, email, mobile number and password.'
    case 'admin_already_exists':
      return 'An account with this email address or mobile number already exists.'
    case 'invalid_filter':
      return 'Some filters are invalid. Clear them and try again.'
    case 'invalid_pagination':
      return 'That page is not valid. Go back to the first page and try again.'
    case 'partner_application_not_found':
      return 'That partner application could not be found.'
    case 'invalid_review_data':
      return 'The review details are invalid. Add a reason where required and choose at least one document for resubmission.'
    case 'invalid_kyc_transition':
      return 'That review action is no longer allowed for this application. Refresh the application and check its current status.'
    case 'self_review_forbidden':
      return 'You cannot review your own partner application.'
    case 'reviewer_not_authorized':
      return 'This account is not authorized to record review decisions.'
    case 'reviewer_not_found':
    case 'partner_profile_not_found':
      return 'The application could not be found.'
    case 'profile_photo_not_found':
      return 'No profile photo has been uploaded for this partner.'
    case 'profile_photo_unavailable':
      return 'The profile photo file is currently unavailable.'
    case 'document_not_found':
      return 'That KYC document could not be found.'
    case 'document_file_unavailable':
      return 'The KYC document file is currently unavailable.'
    case 'server_configuration_error':
    case 'internal_server_error':
      return 'The server could not complete that request. Please try again later.'
    default:
      return 'We could not complete that request. Please try again.'
  }
}

export function safeAdminRedirect(value: unknown): string {
  if (typeof value !== 'string') return '/admin/applications'
  if (value === '/admin' || value === '/admin/applications') return value
  if (/^\/admin\/applications(\/[0-9]+)?(\?.*)?$/.test(value)) return value
  return '/admin/applications'
}
