import { useState } from 'react'
import type { FormEvent } from 'react'
import { getApiError } from '../../api'
import LocationPickerField from '../../components/maps/LocationPickerField'
import { latestAdultDateOfBirth, validatePartnerProfile } from '../../schemas/partnerValidation'
import type { ProfileFieldErrors, ProfileFormValues } from '../../schemas/partnerValidation'
import { partnerService } from '../../services/partnerService'
import type {
  Gender,
  PartnerProfile,
  PartnerProfileResponse,
} from '../../types/partner'
import { GENDER_LABELS, partnerErrorMessage } from '../../utils/partnerPresentation'

const EMPTY_VALUES: ProfileFormValues = {
  date_of_birth: '',
  gender: '',
  address_line: '',
  city: '',
  state: '',
  pincode: '',
}

function fieldClass(hasError: boolean): string {
  return `mt-1.5 block w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#F25C05] focus:ring-4 focus:ring-[#F25C05]/15 disabled:bg-[#FAF7F3] ${
    hasError ? 'border-rose-400' : 'border-[#EFE5DA]'
  }`
}

interface PartnerProfileFormProps {
  profile: PartnerProfile | null
  onSaved: (result: PartnerProfileResponse) => void
  onCancel: () => void
  onLocked: () => void
  onLoggedOut: (message?: string, isError?: boolean) => void
}

export function PartnerProfileForm({
  profile,
  onSaved,
  onCancel,
  onLocked,
  onLoggedOut,
}: PartnerProfileFormProps) {
  const [values, setValues] = useState<ProfileFormValues>(() =>
    profile
      ? {
          date_of_birth: profile.date_of_birth,
          gender: profile.gender,
          address_line: profile.address_line,
          city: profile.city,
          state: profile.state,
          pincode: profile.pincode,
        }
      : EMPTY_VALUES,
  )
  const [errors, setErrors] = useState<ProfileFieldErrors>({})
  const [saving, setSaving] = useState(false)
  const [submitError, setSubmitError] = useState('')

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
      const result = await partnerService.updateProfile({
        date_of_birth: values.date_of_birth.trim(),
        gender,
        address_line: values.address_line.trim(),
        city: values.city.trim(),
        state: values.state.trim(),
        pincode: values.pincode.trim(),
      })
      onSaved(result)
    } catch (error) {
      const apiError = getApiError(error)
      if (apiError.status === 401) {
        onLoggedOut('Your session has expired. Please log in again.', true)
        return
      }
      if (apiError.message === 'kyc_locked') onLocked()
      setSubmitError(partnerErrorMessage(apiError.message))
    } finally {
      setSaving(false)
    }
  }

  const maxDateOfBirth = latestAdultDateOfBirth()

  return (
    <form onSubmit={handleSubmit} noValidate className="mt-4 border-t border-[#F3ECE5] pt-4">
      <p className="text-sm leading-6 text-slate-500">
        Fields marked with an asterisk are required. Date of birth must show you are at least 18 years old.
      </p>

      {submitError && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-800"
        >
          {submitError}
        </div>
      )}

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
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
          <LocationPickerField
            id="address_line"
            label="Address *"
            address={values.address_line}
            onAddressChange={(value) => updateField('address_line', value)}
            onSelectLocation={(selection) => {
              if (selection.address) updateField('address_line', selection.address)
              if (selection.city) updateField('city', selection.city)
              if (selection.state) updateField('state', selection.state)
              if (selection.pincode) {
                const digits = selection.pincode.replace(/\D/g, '').slice(0, 6)
                if (digits) updateField('pincode', digits)
              }
            }}
            onBlur={() => validateField('address_line')}
            error={errors.address_line}
            hint="5–255 characters. Pick a suggestion or press Find location to fill city, state and pincode."
            placeholder="House / flat, street and locality"
            maxLength={255}
            showCurrentLocation={false}
          />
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
            placeholder="302001"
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
              6-digit Indian pincode, e.g. 302001 for Jaipur.
            </p>
          )}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center rounded-xl bg-[#F25C05] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saving && (
            <span
              aria-hidden="true"
              className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
            />
          )}
          {saving ? 'Saving…' : 'Save changes'}
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={onCancel}
          className="rounded-xl border border-[#EFE5DA] bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-[#FFF8F1] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:cursor-not-allowed disabled:opacity-60"
        >
          Cancel
        </button>
      </div>
    </form>
  )
}
