import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useOutletContext } from 'react-router-dom'
import { getApiError } from '../../api'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import KycStatusBadge from '../../components/partner/KycStatusBadge'
import UploadProgressBar from '../../components/partner/UploadProgressBar'
import { validateProfilePhotoFile } from '../../schemas/partnerValidation'
import { partnerService } from '../../services/partnerService'
import type { PartnerOutletContext, PartnerProfileResponse, UploadProgress } from '../../types/partner'
import {
  GENDER_LABELS,
  KYC_STATUS_LABELS,
  PROFILE_FIELD_LABELS,
  formatBytes,
  formatDateOnly,
  formatDateTime,
  partnerErrorMessage,
} from '../../utils/partnerPresentation'

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'P'
  return parts
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('')
}

function PartnerProfilePage() {
  const { onLoggedOut } = useOutletContext<PartnerOutletContext>()
  const location = useLocation()
  const locationState = location.state as { notice?: unknown } | null
  const flashNotice = typeof locationState?.notice === 'string' ? locationState.notice : ''

  const [data, setData] = useState<PartnerProfileResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  const [photoUrl, setPhotoUrl] = useState<string | null>(null)
  const [photoLoading, setPhotoLoading] = useState(false)
  const [photoError, setPhotoError] = useState('')
  const [photoRefreshKey, setPhotoRefreshKey] = useState(0)

  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoFileError, setPhotoFileError] = useState('')
  const [photoUploadError, setPhotoUploadError] = useState('')
  const [photoSuccess, setPhotoSuccess] = useState('')
  const [photoUploading, setPhotoUploading] = useState(false)
  const [photoProgress, setPhotoProgress] = useState<UploadProgress | null>(null)
  const photoInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadError('')
    partnerService
      .getProfile()
      .then((result) => {
        if (!cancelled) setData(result)
      })
      .catch((error) => {
        if (cancelled) return
        const apiError = getApiError(error)
        if (apiError.status === 401) {
          onLoggedOut('Your session has expired. Please log in again.', true)
          return
        }
        setLoadError(partnerErrorMessage(apiError.message))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const profile = data?.profile ?? null
  const hasPhoto = profile?.has_profile_photo ?? false

  useEffect(() => {
    if (!hasPhoto) {
      setPhotoUrl((current) => {
        if (current) URL.revokeObjectURL(current)
        return null
      })
      setPhotoLoading(false)
      setPhotoError('')
      return
    }

    let cancelled = false
    let objectUrl: string | null = null
    setPhotoLoading(true)
    setPhotoError('')
    partnerService
      .getProfilePhotoBlob()
      .then((blob) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(blob)
        setPhotoUrl((current) => {
          if (current) URL.revokeObjectURL(current)
          return objectUrl
        })
      })
      .catch((error) => {
        if (cancelled) return
        const apiError = getApiError(error)
        if (apiError.status === 401) {
          onLoggedOut('Your session has expired. Please log in again.', true)
          return
        }
        setPhotoUrl((current) => {
          if (current) URL.revokeObjectURL(current)
          return null
        })
        setPhotoError('Your profile photo could not be loaded. Try refreshing the page.')
      })
      .finally(() => {
        if (!cancelled) setPhotoLoading(false)
      })

    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [hasPhoto, photoRefreshKey])

  function handlePhotoFileChange(selected: File | null) {
    setPhotoFile(selected)
    setPhotoUploadError('')
    setPhotoSuccess('')
    if (!selected) {
      setPhotoFileError('Choose a profile photo to upload.')
      return
    }
    setPhotoFileError(validateProfilePhotoFile(selected) ?? '')
  }

  async function handlePhotoUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (photoUploading) return
    setPhotoUploadError('')
    setPhotoSuccess('')

    if (!photoFile) {
      setPhotoFileError('Choose a profile photo to upload.')
      return
    }
    const validation = validateProfilePhotoFile(photoFile)
    setPhotoFileError(validation ?? '')
    if (validation) return

    setPhotoUploading(true)
    setPhotoProgress({ loaded: 0, total: null, percent: null })
    try {
      const result = await partnerService.uploadProfilePhoto(photoFile, setPhotoProgress)
      setData(result)
      setPhotoFile(null)
      setPhotoFileError('')
      if (photoInputRef.current) photoInputRef.current.value = ''
      setPhotoSuccess('Profile photo uploaded.')
      setPhotoRefreshKey((current) => current + 1)
    } catch (error) {
      const apiError = getApiError(error)
      if (apiError.status === 401) {
        onLoggedOut('Your session has expired. Please log in again.', true)
        return
      }
      const message = partnerErrorMessage(apiError.message)
      if (
        apiError.message === 'unsupported_file_type' ||
        apiError.message === 'invalid_file_content' ||
        apiError.message === 'file_too_large'
      ) {
        setPhotoFileError(message)
      } else {
        setPhotoUploadError(message)
      }
    } finally {
      setPhotoUploading(false)
      setPhotoProgress(null)
    }
  }

  const statusLabel = data ? KYC_STATUS_LABELS[data.kyc.status] : ''
  const fileInputClass = (hasError: boolean) =>
    `mt-1.5 block w-full cursor-pointer rounded-xl border bg-white text-sm text-slate-600 file:mr-3 file:cursor-pointer file:rounded-l-xl file:border-0 file:border-r file:border-solid file:border-slate-200 file:bg-slate-50 file:px-3.5 file:py-2.5 file:text-sm file:font-semibold file:text-slate-700 hover:file:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 ${
      hasError ? 'border-rose-400' : 'border-slate-200'
    }`

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-indigo-700">Partner onboarding</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">Partner profile</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
            Keep your partner details accurate. A complete profile and profile photo are required before
            submitting KYC for review.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data && <KycStatusBadge status={data.kyc.status} />}
          <Link
            to="/partner/kyc/status"
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            KYC status
          </Link>
        </div>
      </div>

      {flashNotice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-800"
        >
          {flashNotice}
        </div>
      )}

      {loading && !data && <LoadingCard label="Loading your profile…" />}

      {!loading && loadError && !data && (
        <ErrorCard message={loadError} onRetry={() => setReloadKey((current) => current + 1)} />
      )}

      {data && (
        <>
          {loadError && <ErrorCard message={loadError} onRetry={() => setReloadKey((current) => current + 1)} />}

          <section
            aria-labelledby="profile-completion-title"
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 id="profile-completion-title" className="font-semibold text-slate-900">
                  Profile completion
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {data.profile_completion.completed
                    ? 'Your profile is complete.'
                    : 'Complete the remaining items to unlock KYC submission.'}
                </p>
              </div>
              <span className="text-2xl font-semibold tabular-nums text-indigo-700">
                {data.profile_completion.percentage}%
              </span>
            </div>
            <div
              className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"
              role="progressbar"
              aria-label="Profile completion"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={data.profile_completion.percentage}
            >
              <div
                className="h-full rounded-full bg-indigo-600 transition-[width]"
                style={{ width: `${data.profile_completion.percentage}%` }}
              />
            </div>
            {data.profile_completion.missing_fields.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-500">Missing:</span>
                {data.profile_completion.missing_fields.map((field) => (
                  <span
                    key={field}
                    className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800"
                  >
                    {PROFILE_FIELD_LABELS[field] ?? field}
                  </span>
                ))}
              </div>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-[1.3fr_0.7fr]">
            <div className="space-y-6">
              <section
                aria-labelledby="partner-details-title"
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 id="partner-details-title" className="font-semibold text-slate-900">
                      Partner details
                    </h2>
                    <p className="mt-1 text-sm text-slate-500">
                      Used for partner verification and delivery operations.
                    </p>
                  </div>
                  <Link
                    to="/partner/profile/edit"
                    className="rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200"
                  >
                    {profile ? 'Edit profile' : 'Add details'}
                  </Link>
                </div>

                {!profile ? (
                  <p className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-600">
                    No partner details saved yet. Add your date of birth, gender and address to get started.
                  </p>
                ) : (
                  <>
                    {!profile.editable && (
                      <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
                        Profile edits are locked while KYC status is{' '}
                        <span className="font-semibold">{statusLabel}</span>.
                      </div>
                    )}
                    <dl className="mt-4 grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
                      <div>
                        <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                          Date of birth
                        </dt>
                        <dd className="mt-1 font-medium text-slate-900">
                          {formatDateOnly(profile.date_of_birth)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Gender</dt>
                        <dd className="mt-1 font-medium text-slate-900">{GENDER_LABELS[profile.gender]}</dd>
                      </div>
                      <div className="sm:col-span-2">
                        <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Address</dt>
                        <dd className="mt-1 break-words font-medium text-slate-900">{profile.address_line}</dd>
                      </div>
                      <div>
                        <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">City</dt>
                        <dd className="mt-1 font-medium text-slate-900">{profile.city}</dd>
                      </div>
                      <div>
                        <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">State</dt>
                        <dd className="mt-1 font-medium text-slate-900">{profile.state}</dd>
                      </div>
                      <div>
                        <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Pincode</dt>
                        <dd className="mt-1 font-medium text-slate-900">{profile.pincode}</dd>
                      </div>
                      <div>
                        <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                          Last updated
                        </dt>
                        <dd className="mt-1 font-medium text-slate-900">{formatDateTime(profile.updated_at)}</dd>
                      </div>
                    </dl>
                  </>
                )}
              </section>

              <section
                aria-labelledby="account-details-title"
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <h2 id="account-details-title" className="font-semibold text-slate-900">
                  Account details
                </h2>
                <p className="mt-1 text-sm leading-6 text-slate-500">
                  Read-only here. Full name and verified contact details are managed by your account.
                </p>
                <dl className="mt-4 grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Full name</dt>
                    <dd className="mt-1 font-medium text-slate-900">{data.account.full_name}</dd>
                  </div>
                  {data.account.mobile && (
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Mobile</dt>
                      <dd className="mt-1 font-medium text-slate-900">{data.account.mobile}</dd>
                    </div>
                  )}
                  {data.account.email && (
                    <div className={data.account.mobile ? 'sm:col-span-2' : undefined}>
                      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Email</dt>
                      <dd className="mt-1 break-all font-medium text-slate-900">{data.account.email}</dd>
                    </div>
                  )}
                </dl>
              </section>
            </div>

            <div className="space-y-6">
              <section
                aria-labelledby="profile-photo-title"
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <h2 id="profile-photo-title" className="font-semibold text-slate-900">
                  Profile photo
                </h2>
                <p className="mt-1 text-sm leading-6 text-slate-500">
                  Required for 100% completion and KYC submission. JPEG, PNG or WebP up to 2 MB.
                </p>

                <div className="mt-4 flex items-center gap-4">
                  {photoLoading ? (
                    <div className="grid h-24 w-24 shrink-0 place-items-center rounded-2xl border border-slate-200 bg-slate-50">
                      <span
                        aria-hidden="true"
                        className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-700"
                      />
                      <span className="sr-only">Loading profile photo</span>
                    </div>
                  ) : photoUrl ? (
                    <img
                      src={photoUrl}
                      alt="Your profile photo"
                      className="h-24 w-24 shrink-0 rounded-2xl border border-slate-200 object-cover"
                    />
                  ) : (
                    <div
                      aria-hidden="true"
                      className="grid h-24 w-24 shrink-0 place-items-center rounded-2xl bg-indigo-100 text-2xl font-semibold text-indigo-800"
                    >
                      {initialsFor(data.account.full_name)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-800">
                      {profile?.has_profile_photo ? 'Photo on file' : 'No photo uploaded'}
                    </p>
                    {profile?.has_profile_photo && (
                      <p className="mt-1 text-xs leading-5 text-slate-500">Private to your account</p>
                    )}
                    {photoError && (
                      <p role="alert" className="mt-1 text-xs text-rose-700">
                        {photoError}
                      </p>
                    )}
                  </div>
                </div>

                {!profile ? (
                  <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-600">
                    Save your partner details first, then upload a profile photo.
                  </p>
                ) : !profile.editable ? (
                  <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-600">
                    Photo changes are locked while KYC status is {statusLabel}.
                  </p>
                ) : (
                  <form
                    onSubmit={handlePhotoUpload}
                    noValidate
                    className="mt-4 space-y-3 border-t border-slate-100 pt-4"
                  >
                    <div>
                      <label htmlFor="profile_photo_file" className="text-sm font-medium text-slate-700">
                        {profile.has_profile_photo ? 'Replace photo' : 'Upload photo'}
                      </label>
                      <input
                        ref={photoInputRef}
                        id="profile_photo_file"
                        name="photo"
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                        disabled={photoUploading}
                        onChange={(event) => handlePhotoFileChange(event.target.files?.[0] ?? null)}
                        aria-invalid={Boolean(photoFileError)}
                        aria-describedby={photoFileError ? 'profile_photo_error' : 'profile_photo_hint'}
                        className={fileInputClass(Boolean(photoFileError))}
                      />
                      <p id="profile_photo_hint" className="mt-1 text-xs leading-5 text-slate-500">
                        The server checks the actual file content, not just the extension.
                      </p>
                      {photoFile && (
                        <p className="mt-1 text-xs text-slate-600">
                          Selected: <span className="font-medium">{photoFile.name}</span> (
                          {formatBytes(photoFile.size)})
                        </p>
                      )}
                      {photoFileError && (
                        <p id="profile_photo_error" role="alert" className="mt-1 text-xs text-rose-700">
                          {photoFileError}
                        </p>
                      )}
                    </div>

                    {photoUploadError && (
                      <div
                        role="alert"
                        className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-800"
                      >
                        {photoUploadError}
                      </div>
                    )}
                    {photoSuccess && (
                      <div
                        role="status"
                        className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-800"
                      >
                        {photoSuccess}
                      </div>
                    )}
                    {photoUploading && (
                      <UploadProgressBar progress={photoProgress} label="Uploading profile photo…" />
                    )}

                    <button
                      type="submit"
                      disabled={photoUploading}
                      className="inline-flex items-center rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {photoUploading
                        ? 'Uploading…'
                        : profile.has_profile_photo
                          ? 'Replace photo'
                          : 'Upload photo'}
                    </button>
                  </form>
                )}
              </section>

              <section
                aria-labelledby="profile-kyc-links-title"
                className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-5"
              >
                <h2 id="profile-kyc-links-title" className="font-semibold text-slate-900">
                  KYC verification
                </h2>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="text-sm text-slate-600">Current status:</span>
                  <KycStatusBadge status={data.kyc.status} />
                </div>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Upload your documents and follow review updates in the KYC workspace.
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link
                    to="/partner/kyc"
                    className="rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200"
                  >
                    KYC documents
                  </Link>
                  <Link
                    to="/partner/kyc/status"
                    className="rounded-xl border border-indigo-200 bg-white px-4 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    Review status
                  </Link>
                </div>
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

export default PartnerProfilePage
