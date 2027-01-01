import { useEffect, useState } from 'react'
import { Link, useNavigate, useOutletContext } from 'react-router-dom'
import { getApiError } from '../../api'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import { partnerService } from '../../services/partnerService'
import type { PartnerOutletContext, PartnerProfileResponse } from '../../types/partner'
import { partnerErrorMessage } from '../../utils/partnerPresentation'
import { PartnerProfileForm } from './EditPartnerProfilePage'

function PartnerEditProfilePage() {
  const { onLoggedOut } = useOutletContext<PartnerOutletContext>()
  const navigate = useNavigate()
  const [profileData, setProfileData] = useState<PartnerProfileResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    partnerService
      .getProfile()
      .then((result) => {
        if (!cancelled) setProfileData(result)
      })
      .catch((failure) => {
        if (cancelled) return
        const apiError = getApiError(failure)
        if (apiError.status === 401) {
          onLoggedOut('Your session has expired. Please log in again.', true)
          return
        }
        setError(partnerErrorMessage(apiError.message))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const profile = profileData?.profile ?? null
  const locked = profileData !== null && profile !== null && !profile.editable

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/partner/profile"
          className="text-sm font-semibold text-[#C2410C] hover:text-[#9A3412] hover:underline focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
        >
          ← Back to profile
        </Link>
        <p className="mt-4 text-sm font-semibold text-[#C2410C]">Partner workspace</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">
          {profile ? 'Edit partner profile' : 'Add partner details'}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
          Update the personal and address details used for partner verification and delivery operations.
        </p>
      </div>

      {loading && !profileData && <LoadingCard label="Loading your profile…" />}

      {!loading && error && !profileData && (
        <ErrorCard message={error} onRetry={() => setReloadKey((current) => current + 1)} />
      )}

      {profileData && (
        <section
          aria-labelledby="edit-profile-form-title"
          className="rounded-2xl border border-[#F1E8DF] bg-white p-5 shadow-[0_4px_20px_rgba(120,72,30,0.05)]"
        >
          <h2 id="edit-profile-form-title" className="font-semibold text-slate-900">
            {profile ? 'Partner details' : 'Start your partner onboarding'}
          </h2>
          {error && (
            <div className="mt-4">
              <ErrorCard message={error} onRetry={() => setReloadKey((current) => current + 1)} />
            </div>
          )}
          {locked ? (
            <>
              <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
                Profile edits are locked while your KYC application is under review or approved.
              </p>
              <Link
                to="/partner/profile"
                className="mt-4 inline-flex rounded-xl border border-[#EFE5DA] bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-[#FFF8F1] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
              >
                Back to profile
              </Link>
            </>
          ) : (
            <PartnerProfileForm
              profile={profile}
              onSaved={() => {
                navigate('/partner/profile', {
                  replace: true,
                  state: { notice: 'Partner profile saved.' },
                })
              }}
              onCancel={() => navigate('/partner/profile')}
              onLocked={() => navigate('/partner/profile', { replace: true })}
              onLoggedOut={onLoggedOut}
            />
          )}
        </section>
      )}
    </div>
  )
}

export default PartnerEditProfilePage
