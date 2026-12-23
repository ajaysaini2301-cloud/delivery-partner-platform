import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useOutletContext } from 'react-router-dom'
import { getApiError } from '../../api'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import KycStatusBadge from '../../components/partner/KycStatusBadge'
import { latestAdultDateOfBirth, validatePartnerProfile } from '../../schemas/partnerValidation'
import type { ProfileFieldErrors, ProfileFormValues } from '../../schemas/partnerValidation'
import { partnerService } from '../../services/partnerService'
import type { Gender, KycStatus, PartnerOutletContext, ProfileAccount } from '../../types/partner'
import { GENDER_LABELS, KYC_STATUS_LABELS, partnerErrorMessage } from '../../utils/partnerPresentation'

const INITIAL_VALUES: ProfileFormValues = {
  date_of_birth: '',
  gender: '',
  address_line: '',
  city: '',
  state: '',
  pincode: '',
}

function fieldClass(hasError: boolean): string {
  return `mt-1.5 block w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100 disabled:bg-slate-50 ${
    hasError ? 'border-rose-400' : 'border-slate-200'
  }`
}

function EditPartnerProfilePage() {
  const { onLoggedOut } = useOutletContext<PartnerOutletContext>()
  const navigate = useNavigate()
  const [values, setValues] = useState<ProfileFormValues>(INITIAL_VALUES)
  const [errors, setErrors] = useState<ProfileFieldErrors>({})
  const [account, setAccount] = useState<ProfileAccount | null>(null)
  const [kycStatus, setKycStatus] = useState<KycStatus | null>(null)
  const [locked, setLocked] = useState(false)
  const [initialLoading, setInitialLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [saving, setSaving] = useState(false)
  const [submitError, setSubmitError] = useState('')

  useEffect(() => {
    let cancelled = false
    setInitialLoading(true)
    setLoadError('')
    partnerService
      .getProfile()
      .then((result) => {
        if (cancelled) return
        setAccount(result.account)
        setKycStatus(result.kyc.status)
        const profile = result.profile
        if (profile) {
          setValues({
            date_of_birth: profile.date_of_birth,
            gender: profile.gender,
            address_line: profile.address_line,
            city: profile.city,
            state: profile.state,
            pincode: profile.pincode,
          })
          setLocked(!profile.editable)
        } else {
          setValues(INITIAL_VALUES)
          setLocked(false)
        }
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
        if (!cancelled) setInitialLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  function updateField<K extends keyof ProfileFormValues>(field: K, value: ProfileFormValues[K]) {
    setValues((current) => ({ ...current, [field]: value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
    setSubmitError('')
  }

  function validateField(field: keyof ProfileFormValues) {
    const nextErrors = validatePartnerProfile(values)
    setErrors((current) => ({ ...current, [field]: nextErrors[field] }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const nextErrors = validatePartnerProfile(values)
    setErrors(nextErrors)
    setSubmitError('')
    const gender = values.gender
    if (Object.keys(nextErrors).length > 0 || !gender) return

    setSaving(true)
    try {
      await partnerService.updateProfile({
        date_of_birth: values.date_of_birth.trim(),
        gender,
        address_line: values.address_line.trim(),
        city: values.city.trim(),
        state: values.state.trim(),
        pincode: values.pincode.trim(),
      })
      navigate('/partner/profile', { state: { notice: 'Partner profile saved.' } })
    } catch (error) {
      const apiError = getApiError(error)
      if (apiError.status === 401) {
        onLoggedOut('Your session has expired. Please log in again.', true)
        return
      }
      if (apiError.message === 'kyc_locked') setLocked(true)
      setSubmitError(partnerErrorMessage(apiError.message))
    } finally {
      setSaving(false)
    }
  }

  const maxDateOfBirth = latestAdultDateOfBirth()

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-indigo-700">Partner onboarding</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">Edit partner profile</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
            Enter the details used for partner verification. Changes are saved to your partner profile only.
          </p>
        </div>
        <Link
          to="/partner/profile"
          className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          Back to profile
        </Link>
      </div>

      {initialLoading && <LoadingCard label="Loading your profile…" />}

      {!initialLoading && loadError && (
        <ErrorCard message={loadError} onRetry={() => setReloadKey((current) => current + 1)} />
      )}

      {!initialLoading && !loadError && locked && (
        <section
          role="status"
          className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm leading-6 text-amber-900"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">Profile editing is locked</h2>
            {kycStatus && <KycStatusBadge status={kycStatus} />}
          </div>
          <p className="mt-2">
            {kycStatus === 'rejected'
              ? 'This KYC decision is final and the profile is read-only.'
              : `Profile details cannot be changed while KYC status is ${kycStatus ? KYC_STATUS_LABELS[kycStatus] : 'under review or final'}.`}
          </p>
          <Link
            to="/partner/profile"
            className="mt-4 inline-flex rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200"
          >
            View profile
          </Link>
        </section>
      )}

      {!initialLoading && !loadError && !locked && (
        <>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900">Account details</h2>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              Full name and verified contact details belong to your account and are read-only here.
            </p>
            {account && (
              <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Full name</dt>
                  <dd className="mt-0.5 font-medium text-slate-800">{account.full_name}</dd>
                </div>
                {account.email && (
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Email</dt>
                    <dd className="mt-0.5 break-all font-medium text-slate-800">{account.email}</dd>
                  </div>
                )}
                {account.mobile && (
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Mobile</dt>
                    <dd className="mt-0.5 font-medium text-slate-800">{account.mobile}</dd>
                  </div>
                )}
              </dl>
            )}
          </section>

          <form
            onSubmit={handleSubmit}
            noValidate
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
          >
            <div className="mb-5">
              <h2 className="text-lg font-semibold text-slate-900">Partner details</h2>
              <p className="mt-1 text-sm leading-6 text-slate-500">
                Fields marked with an asterisk are required. Date of birth must show you are at least 18 years old.
              </p>
            </div>

            {submitError && (
              <div
                role="alert"
                className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-800"
              >
                {submitError}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="date_of_birth" className="text-sm font-medium text-slate-700">
                  Date of birth <span aria-hidden="true">*</span>
                </label>
                <input
                  id="date_of_birth"
                  name="date_of_birth"
                  type="date"
                  min="1900-01-01"
                  max={maxDateOfBirth}
                  required
                  value={values.date_of_birth}
                  onChange={(event) => updateField('date_of_birth', event.target.value)}
                  onBlur={() => validateField('date_of_birth')}
                  aria-invalid={Boolean(errors.date_of_birth)}
                  aria-describedby={errors.date_of_birth ? 'date_of_birth_error' : 'date_of_birth_hint'}
                  className={fieldClass(Boolean(errors.date_of_birth))}
                />
                {errors.date_of_birth ? (
                  <p id="date_of_birth_error" role="alert" className="mt-1 text-xs text-rose-700">
                    {errors.date_of_birth}
                  </p>
                ) : (
                  <p id="date_of_birth_hint" className="mt-1 text-xs text-slate-500">
                    You must be at least 18 years old.
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="gender" className="text-sm font-medium text-slate-700">
                  Gender <span aria-hidden="true">*</span>
                </label>
                <select
                  id="gender"
                  name="gender"
                  required
                  value={values.gender}
                  onChange={(event) => updateField('gender', event.target.value as Gender | '')}
                  onBlur={() => validateField('gender')}
                  aria-invalid={Boolean(errors.gender)}
                  aria-describedby={errors.gender ? 'gender_error' : undefined}
                  className={fieldClass(Boolean(errors.gender))}
                >
                  <option value="">Select gender</option>
                  <option value="male">{GENDER_LABELS.male}</option>
                  <option value="female">{GENDER_LABELS.female}</option>
                  <option value="other">{GENDER_LABELS.other}</option>
                </select>
                {errors.gender && (
                  <p id="gender_error" role="alert" className="mt-1 text-xs text-rose-700">
                    {errors.gender}
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="address_line" className="text-sm font-medium text-slate-700">
                  Address <span aria-hidden="true">*</span>
                </label>
                <input
                  id="address_line"
                  name="address_line"
                  type="text"
                  autoComplete="street-address"
                  maxLength={255}
                  required
                  value={values.address_line}
                  onChange={(event) => updateField('address_line', event.target.value)}
                  onBlur={() => validateField('address_line')}
                  placeholder="House / flat, street and locality"
                  aria-invalid={Boolean(errors.address_line)}
                  aria-describedby={errors.address_line ? 'address_line_error' : 'address_line_hint'}
                  className={fieldClass(Boolean(errors.address_line))}
                />
                {errors.address_line ? (
                  <p id="address_line_error" role="alert" className="mt-1 text-xs text-rose-700">
                    {errors.address_line}
                  </p>
                ) : (
                  <p id="address_line_hint" className="mt-1 text-xs text-slate-500">
                    5–255 characters. Use a single line for the street address.
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="city" className="text-sm font-medium text-slate-700">
                  City <span aria-hidden="true">*</span>
                </label>
                <input
                  id="city"
                  name="city"
                  type="text"
                  autoComplete="address-level2"
                  maxLength={100}
                  required
                  value={values.city}
                  onChange={(event) => updateField('city', event.target.value)}
                  onBlur={() => validateField('city')}
                  aria-invalid={Boolean(errors.city)}
                  aria-describedby={errors.city ? 'city_error' : undefined}
                  className={fieldClass(Boolean(errors.city))}
                />
                {errors.city && (
                  <p id="city_error" role="alert" className="mt-1 text-xs text-rose-700">
                    {errors.city}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="state" className="text-sm font-medium text-slate-700">
                  State <span aria-hidden="true">*</span>
                </label>
                <input
                  id="state"
                  name="state"
                  type="text"
                  autoComplete="address-level1"
                  maxLength={100}
                  required
                  value={values.state}
                  onChange={(event) => updateField('state', event.target.value)}
                  onBlur={() => validateField('state')}
                  aria-invalid={Boolean(errors.state)}
                  aria-describedby={errors.state ? 'state_error' : undefined}
                  className={fieldClass(Boolean(errors.state))}
                />
                {errors.state && (
                  <p id="state_error" role="alert" className="mt-1 text-xs text-rose-700">
                    {errors.state}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="pincode" className="text-sm font-medium text-slate-700">
                  Pincode <span aria-hidden="true">*</span>
                </label>
                <input
                  id="pincode"
                  name="pincode"
                  type="text"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  maxLength={6}
                  required
                  value={values.pincode}
                  onChange={(event) =>
                    updateField('pincode', event.target.value.replace(/\D/g, '').slice(0, 6))
                  }
                  onBlur={() => validateField('pincode')}
                  placeholder="411001"
                  aria-invalid={Boolean(errors.pincode)}
                  aria-describedby={errors.pincode ? 'pincode_error' : 'pincode_hint'}
                  className={fieldClass(Boolean(errors.pincode))}
                />
                {errors.pincode ? (
                  <p id="pincode_error" role="alert" className="mt-1 text-xs text-rose-700">
                    {errors.pincode}
                  </p>
                ) : (
                  <p id="pincode_hint" className="mt-1 text-xs text-slate-500">
                    6-digit Indian pincode.
                  </p>
                )}
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving && (
                  <span
                    aria-hidden="true"
                    className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
                  />
                )}
                {saving ? 'Saving…' : 'Save changes'}
              </button>
              <Link
                to="/partner/profile"
                className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                Cancel
              </Link>
              <p className="text-xs leading-5 text-slate-500">Profile photo is managed on the profile page.</p>
            </div>
          </form>
        </>
      )}
    </div>
  )
}

export default EditPartnerProfilePage
