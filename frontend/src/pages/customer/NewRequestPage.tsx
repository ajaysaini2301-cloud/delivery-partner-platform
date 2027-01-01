import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent, FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { getApiError } from '../../api'
import { CustomerIcon } from '../../components/customer/CustomerIcons'
import ServiceDropdown from '../../components/customer/ServiceDropdown'
import ServiceSearchSelect from '../../components/customer/ServiceSearchSelect'
import { ReviewModal, SummaryRow } from '../../components/customer/RequestFormParts'
import type { ReviewRow } from '../../components/customer/RequestFormParts'
import DeliveryMap from '../../components/maps/DeliveryMap'
import LocationPickerField from '../../components/maps/LocationPickerField'
import type { LocationPickerSelection } from '../../components/maps/LocationPickerField'
import { customerService } from '../../services/deliveryService'
import type { ServiceOptionItem, ServiceSearchItem } from '../../types/catalog'
import type {
  CreateQuoteRequestInput,
  CreateRequestInput,
  PricingMode,
  ServiceMode,
  TimingMode,
} from '../../types/delivery'
import { deliveryErrorMessage } from '../../utils/deliveryPresentation'
import { locationErrorMessage, reverseGeocode } from '../../utils/googleMaps'
import type { Coordinates } from '../../utils/googleMaps'

const input =
  'mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#F25C05] focus:ring-4 focus:ring-[#F25C05]/12'
const label = 'block text-xs font-semibold text-slate-600'
const card = 'rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_12px_rgba(15,23,42,0.04)]'

function pillClass(active: boolean): string {
  return `inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
    active ? 'bg-white text-[#C2410C] shadow-sm ring-1 ring-[#F25C05]/25' : 'text-slate-500 hover:text-slate-800'
  }`
}

const MAX_ATTACHMENTS = 5
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
const ALLOWED_ATTACHMENT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
const ATTACHMENT_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf'

const WORK_TYPE_OPTIONS: { value: ServiceMode; title: string }[] = [
  { value: 'on_site', title: 'On-site work' },
  { value: 'pickup_drop', title: 'Pickup & drop' },
]

interface SelectedAttachment {
  id: string
  file: File
  previewUrl: string | null
}

type Errors = Partial<Record<string, string>>
type LocationNotice = { tone: 'info' | 'error'; message: string }

function numberInRangeOrNull(value: string, min: number, max: number): number | null {
  if (value.trim() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null
}

function validNumberInRange(value: string, min: number, max: number): boolean {
  return numberInRangeOrNull(value, min, max) !== null
}

function formatScheduled(value: string): string {
  if (!value) return ''
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toLocaleString()
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

/**
 * Unified "Create New Request" page for both on-site work and pickup & drop.
 * The request is created only after the customer confirms the review dialog;
 * optional attachments are uploaded right after creation.
 */
function NewRequestPage() {
  const navigate = useNavigate()
  const errorSummaryRef = useRef<HTMLDivElement>(null)
  const pickupGeocodeSequence = useRef(0)
  const dropGeocodeSequence = useRef(0)
  const previewUrls = useRef<string[]>([])

  const [workType, setWorkType] = useState<ServiceMode>('on_site')
  const [selectedService, setSelectedService] = useState<ServiceSearchItem | null>(null)
  const [selectedOnSiteService, setSelectedOnSiteService] = useState<ServiceOptionItem | null>(null)
  const [onSiteTitle, setOnSiteTitle] = useState('')
  const [onSiteDetails, setOnSiteDetails] = useState('')
  const [pickupDescription, setPickupDescription] = useState('')
  const [pickupNotes, setPickupNotes] = useState('')

  const [workAddress, setWorkAddress] = useState('')
  const [workLocality, setWorkLocality] = useState('')
  const [workPoint, setWorkPoint] = useState<{ latitude: number; longitude: number } | null>(null)
  const [workLatitudeInput, setWorkLatitudeInput] = useState('')
  const [workLongitudeInput, setWorkLongitudeInput] = useState('')
  const [pickupAddress, setPickupAddress] = useState('')
  const [pickupLatitude, setPickupLatitude] = useState('')
  const [pickupLongitude, setPickupLongitude] = useState('')
  const [dropAddress, setDropAddress] = useState('')
  const [dropLatitude, setDropLatitude] = useState('')
  const [dropLongitude, setDropLongitude] = useState('')
  const [locationNotice, setLocationNotice] = useState<LocationNotice | null>(null)

  const [onSiteTimingMode, setOnSiteTimingMode] = useState<'flexible' | 'scheduled'>('flexible')
  const [onSiteScheduledAt, setOnSiteScheduledAt] = useState('')
  const [pickupTimingMode, setPickupTimingMode] = useState<TimingMode>('now')
  const [withinMinutes, setWithinMinutes] = useState('60')
  const [pickupScheduledAt, setPickupScheduledAt] = useState('')
  const [budget, setBudget] = useState('')
  const [pricingMode, setPricingMode] = useState<PricingMode>('fixed')
  const [price, setPrice] = useState('')

  const [attachments, setAttachments] = useState<SelectedAttachment[]>([])
  const [attachmentError, setAttachmentError] = useState('')
  const [dragActive, setDragActive] = useState(false)
  const [showRouteMap, setShowRouteMap] = useState(false)

  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState('')
  const [postCreateError, setPostCreateError] = useState('')
  const [reviewOpen, setReviewOpen] = useState(false)
  const [reviewError, setReviewError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitStage, setSubmitStage] = useState<'idle' | 'creating' | 'uploading'>('idle')
  const [uploadProgress, setUploadProgress] = useState('')
  const [createdId, setCreatedId] = useState<number | null>(null)

  useEffect(() => {
    return () => {
      previewUrls.current.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [])

  function clearErrors(...keys: string[]) {
    setErrors((current) => {
      if (!keys.some((key) => current[key])) return current
      const next = { ...current }
      for (const key of keys) delete next[key]
      return next
    })
    if (formError) setFormError('')
  }

  function changeWorkType(next: ServiceMode) {
    if (next === workType) return
    setWorkType(next)
    setSelectedService(null)
    setSelectedOnSiteService(null)
    setErrors({})
    setFormError('')
    setLocationNotice(null)
  }

  // ---- On-site work location
  function applyWorkSelection(selection: LocationPickerSelection) {
    setWorkPoint({ latitude: selection.latitude, longitude: selection.longitude })
    setWorkLatitudeInput(selection.latitude.toFixed(6))
    setWorkLongitudeInput(selection.longitude.toFixed(6))
    if (selection.address) setWorkAddress(selection.address)
    clearErrors('workAddress', 'workLocation')
  }

  function handleWorkLatitudeChange(value: string) {
    setWorkLatitudeInput(value)
    const latitude = numberInRangeOrNull(value, -90, 90)
    const longitude = numberInRangeOrNull(workLongitudeInput, -180, 180)
    setWorkPoint(latitude !== null && longitude !== null ? { latitude, longitude } : null)
    clearErrors('workLocation')
  }

  function handleWorkLongitudeChange(value: string) {
    setWorkLongitudeInput(value)
    const latitude = numberInRangeOrNull(workLatitudeInput, -90, 90)
    const longitude = numberInRangeOrNull(value, -180, 180)
    setWorkPoint(latitude !== null && longitude !== null ? { latitude, longitude } : null)
    clearErrors('workLocation')
  }

  // ---- Pickup & drop locations
  function applyPickupSelection(selection: LocationPickerSelection) {
    pickupGeocodeSequence.current += 1
    setPickupLatitude(selection.latitude.toFixed(6))
    setPickupLongitude(selection.longitude.toFixed(6))
    setPickupAddress(selection.address ?? '')
    setLocationNotice(null)
    clearErrors('pickupAddress', 'pickupLocation')
  }

  function applyDropSelection(selection: LocationPickerSelection) {
    dropGeocodeSequence.current += 1
    setDropLatitude(selection.latitude.toFixed(6))
    setDropLongitude(selection.longitude.toFixed(6))
    setDropAddress(selection.address ?? '')
    setLocationNotice(null)
    clearErrors('dropAddress', 'dropLocation')
  }

  function handlePickupAddressChange(value: string) {
    pickupGeocodeSequence.current += 1
    setPickupAddress(value)
    setPickupLatitude('')
    setPickupLongitude('')
    setLocationNotice(null)
    clearErrors('pickupAddress', 'pickupLocation')
  }

  function handleDropAddressChange(value: string) {
    dropGeocodeSequence.current += 1
    setDropAddress(value)
    setDropLatitude('')
    setDropLongitude('')
    setLocationNotice(null)
    clearErrors('dropAddress', 'dropLocation')
  }

  function handlePickupLatitudeChange(value: string) {
    pickupGeocodeSequence.current += 1
    setPickupLatitude(value)
    setLocationNotice(null)
    clearErrors('pickupLocation')
  }

  function handlePickupLongitudeChange(value: string) {
    pickupGeocodeSequence.current += 1
    setPickupLongitude(value)
    setLocationNotice(null)
    clearErrors('pickupLocation')
  }

  function handleDropLatitudeChange(value: string) {
    dropGeocodeSequence.current += 1
    setDropLatitude(value)
    setLocationNotice(null)
    clearErrors('dropLocation')
  }

  function handleDropLongitudeChange(value: string) {
    dropGeocodeSequence.current += 1
    setDropLongitude(value)
    setLocationNotice(null)
    clearErrors('dropLocation')
  }

  async function handlePickupDrag(coords: Coordinates) {
    const sequence = ++pickupGeocodeSequence.current
    setPickupLatitude(coords.latitude.toFixed(6))
    setPickupLongitude(coords.longitude.toFixed(6))
    clearErrors('pickupLocation')
    setLocationNotice({ tone: 'info', message: 'Updating pickup address…' })
    try {
      const address = await reverseGeocode(coords)
      if (sequence !== pickupGeocodeSequence.current) return
      if (address) {
        setPickupAddress(address)
        clearErrors('pickupAddress')
        setLocationNotice(null)
      } else {
        setPickupAddress('')
        setLocationNotice({
          tone: 'error',
          message: 'No address was found for the new pickup pin. Enter the pickup address manually.',
        })
      }
    } catch (failure) {
      if (sequence !== pickupGeocodeSequence.current) return
      setPickupAddress('')
      setLocationNotice({
        tone: 'error',
        message: `Pickup pin moved, but its address could not be fetched. ${locationErrorMessage(failure)}`,
      })
    }
  }

  async function handleDropDrag(coords: Coordinates) {
    const sequence = ++dropGeocodeSequence.current
    setDropLatitude(coords.latitude.toFixed(6))
    setDropLongitude(coords.longitude.toFixed(6))
    clearErrors('dropLocation')
    setLocationNotice({ tone: 'info', message: 'Updating drop-off address…' })
    try {
      const address = await reverseGeocode(coords)
      if (sequence !== dropGeocodeSequence.current) return
      if (address) {
        setDropAddress(address)
        clearErrors('dropAddress')
        setLocationNotice(null)
      } else {
        setDropAddress('')
        setLocationNotice({
          tone: 'error',
          message: 'No address was found for the new drop-off pin. Enter the drop-off address manually.',
        })
      }
    } catch (failure) {
      if (sequence !== dropGeocodeSequence.current) return
      setDropAddress('')
      setLocationNotice({
        tone: 'error',
        message: `Drop-off pin moved, but its address could not be fetched. ${locationErrorMessage(failure)}`,
      })
    }
  }

  // ---- Attachments
  function addFiles(files: File[]) {
    if (!files.length || submitting || createdId !== null) return
    const problems: string[] = []
    const next = [...attachments]
    for (const file of files) {
      if (next.length >= MAX_ATTACHMENTS) {
        problems.push('You can add up to 5 files.')
        break
      }
      if (!ALLOWED_ATTACHMENT_TYPES.includes(file.type)) {
        problems.push(`${file.name}: use a JPEG, PNG, WEBP image or a PDF document.`)
        continue
      }
      if (file.size === 0) {
        problems.push(`${file.name}: the file is empty.`)
        continue
      }
      if (file.size > MAX_ATTACHMENT_BYTES) {
        problems.push(`${file.name}: the file must be 10 MB or smaller.`)
        continue
      }
      const previewUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : null
      if (previewUrl) previewUrls.current.push(previewUrl)
      next.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        previewUrl,
      })
    }
    setAttachments(next)
    setAttachmentError(problems.join(' '))
  }

  function handleAttachmentChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    addFiles(files)
  }

  function handleAttachmentDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragActive(false)
    addFiles(Array.from(event.dataTransfer.files))
  }

  function removeAttachment(id: string) {
    setAttachments((current) => {
      const target = current.find((item) => item.id === id)
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl)
        previewUrls.current = previewUrls.current.filter((url) => url !== target.previewUrl)
      }
      return current.filter((item) => item.id !== id)
    })
    setAttachmentError('')
  }

  // ---- Validation
  function onSiteScheduledError(): string {
    if (onSiteTimingMode === 'flexible') return ''
    const when = new Date(onSiteScheduledAt).getTime()
    const now = Date.now()
    if (
      !onSiteScheduledAt ||
      Number.isNaN(when) ||
      when < now + 60 * 60_000 ||
      when > now + 60 * 86_400_000
    ) {
      return 'Choose a preferred start between 1 hour and 60 days from now.'
    }
    return ''
  }

  function pickupTimingError(): string {
    if (pickupTimingMode === 'now') return ''
    if (pickupTimingMode === 'within') {
      const minutes = Number(withinMinutes)
      return Number.isInteger(minutes) && minutes >= 15 && minutes <= 720
        ? ''
        : 'Choose 15 to 720 minutes.'
    }
    const when = new Date(pickupScheduledAt).getTime()
    const now = Date.now()
    if (
      !pickupScheduledAt ||
      Number.isNaN(when) ||
      when < now + 30 * 60_000 ||
      when > now + 14 * 86_400_000
    ) {
      return 'Schedule between 30 minutes and 14 days from now.'
    }
    return ''
  }

  function budgetError(): string {
    const value = budget.trim()
    if (!value) return ''
    if (!/^\d{1,7}(\.\d{1,2})?$/.test(value)) {
      return 'Enter a valid budget in Rs (up to two decimals).'
    }
    const amount = Number(value)
    if (amount < 50 || amount > 5000000) {
      return 'Enter a budget between Rs 50 and Rs 50,00,000, or leave it empty.'
    }
    return ''
  }

  function priceError(): string {
    const value = price.trim()
    if (!/^\d{1,5}(\.\d{1,2})?$/.test(value) || Number(value) < 10 || Number(value) > 50000) {
      return 'Enter an amount between Rs 10 and Rs 50,000 (up to two decimals).'
    }
    return ''
  }

  function collectErrors(): Errors {
    const next: Errors = {}
    if (workType === 'on_site') {
      if (!selectedOnSiteService) next.service = 'Select a service to continue.'
      if (onSiteTitle.trim().length < 3) next.title = 'Give your request a short title (3-120 characters).'
      if (onSiteDetails.trim().length < 10) next.details = 'Describe the work in 10-3000 characters.'
      if (workAddress.trim().length < 5) next.workAddress = 'Enter the work address (at least 5 characters).'
      if (!workPoint) {
        next.workLocation =
          'Set the location using a suggestion, Find location, Use my location, or manual coordinates.'
      }
      if (workLocality.trim().length < 2) next.workLocality = 'Enter the area or locality (2-120 characters).'
      const timing = onSiteScheduledError()
      if (timing) next.timing = timing
      const budgetMessage = budgetError()
      if (budgetMessage) next.budget = budgetMessage
    } else {
      if (pickupDescription.trim().length < 3) {
        next.title = 'Describe the item you want to move (at least 3 characters).'
      }
      if (pickupAddress.trim().length < 5) next.pickupAddress = 'Enter the pickup address.'
      if (dropAddress.trim().length < 5) next.dropAddress = 'Enter the drop-off address.'
      if (!validNumberInRange(pickupLatitude, -90, 90) || !validNumberInRange(pickupLongitude, -180, 180)) {
        next.pickupLocation =
          'Choose a pickup address suggestion, use your current location, drag the pickup pin, or enter valid pickup coordinates.'
      }
      if (!validNumberInRange(dropLatitude, -90, 90) || !validNumberInRange(dropLongitude, -180, 180)) {
        next.dropLocation =
          'Choose a drop-off address suggestion, use your current location, drag the drop-off pin, or enter valid drop-off coordinates.'
      }
      const timing = pickupTimingError()
      if (timing) next.timing = timing
      const priceMessage = priceError()
      if (priceMessage) next.price = priceMessage
    }
    return next
  }

  const pickupMapPoint = {
    latitude: numberInRangeOrNull(pickupLatitude, -90, 90),
    longitude: numberInRangeOrNull(pickupLongitude, -180, 180),
  }
  const dropMapPoint = {
    latitude: numberInRangeOrNull(dropLatitude, -90, 90),
    longitude: numberInRangeOrNull(dropLongitude, -180, 180),
  }
  const pickupSearchPoint =
    pickupMapPoint.latitude !== null && pickupMapPoint.longitude !== null
      ? { latitude: pickupMapPoint.latitude, longitude: pickupMapPoint.longitude }
      : null
  const dropSearchPoint =
    dropMapPoint.latitude !== null && dropMapPoint.longitude !== null
      ? { latitude: dropMapPoint.latitude, longitude: dropMapPoint.longitude }
      : null

  const itemTitle = (workType === 'on_site' ? onSiteTitle : pickupDescription).trim()
  const itemDetails = (workType === 'on_site' ? onSiteDetails : pickupNotes).trim()

  const locationSummary =
    workType === 'on_site'
      ? [workAddress.trim(), workLocality.trim()].filter(Boolean).join(' · ')
      : pickupAddress.trim() || dropAddress.trim()
        ? `${pickupAddress.trim() || 'Pickup not set'} → ${dropAddress.trim() || 'Drop-off not set'}`
        : ''

  const locationReviewValue =
    workType === 'on_site'
      ? [workAddress.trim(), workLocality.trim()].filter(Boolean).join('\n')
      : `Pickup: ${pickupAddress.trim() || 'Not set'}\nDrop-off: ${dropAddress.trim() || 'Not set'}`

  const timingSummary =
    workType === 'on_site'
      ? onSiteTimingMode === 'flexible'
        ? 'Flexible timing'
        : formatScheduled(onSiteScheduledAt) || 'Preferred date and time not set'
      : pickupTimingMode === 'now'
        ? 'As soon as possible'
        : pickupTimingMode === 'within'
          ? withinMinutes.trim()
            ? `Within ${withinMinutes.trim()} minutes`
            : 'Within a selected time'
          : formatScheduled(pickupScheduledAt) || 'Scheduled time not set'

  const amountLabel = workType === 'on_site' ? 'Budget' : 'Delivery charge'
  const amountSummary =
    workType === 'on_site'
      ? budget.trim()
        ? `Rs ${budget.trim()}`
        : 'Open to partner quotes'
      : price.trim()
        ? `Rs ${price.trim()} · ${pricingMode === 'fixed' ? 'Fixed price' : 'Negotiable'}`
        : 'Not set yet'
  const amountMuted = workType === 'pickup_drop' && !price.trim()

  const reviewRows: ReviewRow[] = [
    { label: 'Work type', value: workType === 'on_site' ? 'On-site work' : 'Pickup & drop' },
    {
      label: 'Service',
      value:
        workType === 'on_site'
          ? selectedOnSiteService
            ? `${selectedOnSiteService.service_name} · choose 1 partner after posting`
            : 'Select a service'
          : selectedService
            ? `${selectedService.service_name} · choose 1 partner after posting`
            : 'Choose after posting',
    },
    { label: workType === 'on_site' ? 'Title' : 'Item', value: itemTitle || '—' },
    { label: workType === 'on_site' ? 'Details' : 'Notes', value: itemDetails || 'No extra notes' },
    { label: 'Location', value: locationReviewValue || '—' },
    { label: 'Date & time', value: timingSummary },
    { label: amountLabel, value: amountSummary },
    {
      label: 'Attachments',
      value: attachments.length
        ? `${attachments.length} file${attachments.length === 1 ? '' : 's'}:\n${attachments
            .map((attachment) => attachment.file.name)
            .join('\n')}`
        : 'None',
    },
  ]

  const confirmLabel = 'Create request'

  function fieldError(key: string) {
    return errors[key] ? (
      <p role="alert" className="mt-1 text-xs font-medium text-rose-700">
        {errors[key]}
      </p>
    ) : null
  }

  function handleReviewSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting || createdId !== null) return
    const found = collectErrors()
    setErrors(found)
    const count = Object.keys(found).length
    if (count > 0) {
      setFormError(
        `Please fix the highlighted ${count === 1 ? 'field' : `${count} fields`} before continuing.`,
      )
      window.requestAnimationFrame(() => {
        errorSummaryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      })
      return
    }
    setFormError('')
    setReviewError('')
    setReviewOpen(true)
  }

  function closeReview() {
    if (submitting) return
    setReviewOpen(false)
    setReviewError('')
  }

  function buildPayload(): CreateQuoteRequestInput | CreateRequestInput {
    if (workType === 'on_site') {
      const point = workPoint
      if (!point) throw new Error('work_location_missing')
      const body: CreateQuoteRequestInput = {
        service_mode: 'on_site',
        title: onSiteTitle.trim(),
        details: onSiteDetails.trim(),
        work_address: workAddress.trim(),
        work_locality: workLocality.trim(),
        work_latitude: point.latitude,
        work_longitude: point.longitude,
        timing_mode: onSiteTimingMode,
      }
      if (onSiteTimingMode === 'scheduled') {
        body.scheduled_at = new Date(onSiteScheduledAt).toISOString()
      }
      if (budget.trim()) body.budget = budget.trim()
      if (!selectedOnSiteService) throw new Error('service_missing')
      body.service_key = selectedOnSiteService.service_key
      return body
    }
    const body: CreateRequestInput = {
      product_description: pickupDescription.trim(),
      product_notes: pickupNotes.trim() || undefined,
      pickup_address: pickupAddress.trim(),
      pickup_latitude: Number(pickupLatitude),
      pickup_longitude: Number(pickupLongitude),
      drop_address: dropAddress.trim(),
      drop_latitude: Number(dropLatitude),
      drop_longitude: Number(dropLongitude),
      timing_mode: pickupTimingMode,
      pricing_mode: pricingMode,
      price: price.trim(),
    }
    if (pickupTimingMode === 'within') body.within_minutes = Number(withinMinutes)
    if (pickupTimingMode === 'scheduled') {
      body.scheduled_at = new Date(pickupScheduledAt).toISOString()
    }
    if (selectedService) body.service_key = selectedService.service_key
    return body
  }

  async function confirmCreate() {
    if (submitting || createdId !== null) return
    setSubmitting(true)
    setReviewError('')
    setPostCreateError('')
    setSubmitStage('creating')
    setUploadProgress('')
    try {
      const created = await customerService.createRequest(buildPayload())
      setCreatedId(created.id)
      const failures: string[] = []
      for (let index = 0; index < attachments.length; index += 1) {
        setSubmitStage('uploading')
        setUploadProgress(
          `Uploading attachment ${index + 1} of ${attachments.length}: ${attachments[index].file.name}`,
        )
        try {
          await customerService.uploadRequestAttachment(created.id, attachments[index].file)
        } catch (uploadFailure) {
          failures.push(
            `${attachments[index].file.name}: ${deliveryErrorMessage(getApiError(uploadFailure).message)}`,
          )
        }
      }
      if (failures.length) {
        setReviewOpen(false)
        setPostCreateError(
          `Your request was created, but some attachments could not be uploaded. ${failures.join(' ')} ` +
            'You can open the request and continue without them.',
        )
        setSubmitting(false)
        setSubmitStage('idle')
        setUploadProgress('')
        return
      }
      navigate(`/customer/requests/${created.id}`)
    } catch (failure) {
      setReviewError(deliveryErrorMessage(getApiError(failure).message))
      setSubmitting(false)
      setSubmitStage('idle')
      setUploadProgress('')
    }
  }


  return (
    <>
      <form onSubmit={handleReviewSubmit} noValidate className="mx-auto max-w-6xl">
        <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#F25C05]">New request</p>
            <h1 className="mt-0.5 text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
              Create New Request
            </h1>
            <p className="mt-0.5 text-sm text-slate-500">
              Select a service, add the details, then choose the partner you want after posting.
            </p>
          </div>
          <span className="rounded-full bg-[#FFF1E4] px-3 py-1 text-xs font-bold text-[#C2410C]">
            {workType === 'on_site' ? 'On-site work' : 'Pickup & drop'}
          </span>
        </header>

        {formError && (
          <div
            ref={errorSummaryRef}
            role="alert"
            className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
          >
            {formError}
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-3">
            <section className={card}>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900">What kind of help do you need?</h2>
                  <p className="text-xs text-slate-500">
                    One-time request. You can create another whenever you need.
                  </p>
                </div>
                <div role="radiogroup" aria-label="Work type" className="inline-flex rounded-xl bg-slate-100 p-1">
                  {WORK_TYPE_OPTIONS.map((option) => (
                    <label key={option.value} className={`cursor-pointer ${pillClass(workType === option.value)}`}>
                      <input
                        type="radio"
                        name="work_type"
                        className="sr-only"
                        checked={workType === option.value}
                        onChange={() => changeWorkType(option.value)}
                      />
                      {option.title}
                    </label>
                  ))}
                </div>
              </div>

              <div className="divide-y divide-slate-100">
                <section className="px-4 py-4 sm:px-5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                      <CustomerIcon name="wrench" className="h-4 w-4 text-[#F25C05]" />
                      Details
                    </h3>
                    <span className="text-[11px] text-slate-400">
                      {workType === 'on_site'
                        ? 'Select a service first · you choose the partner after posting'
                        : 'Pick a service to choose one partner after posting'}
                    </span>
                  </div>

                  {workType === 'on_site' ? (
                    <div className="space-y-3">
                      <ServiceDropdown
                        serviceMode="on_site"
                        selected={selectedOnSiteService}
                        onSelect={(service) => {
                          setSelectedOnSiteService(service)
                          clearErrors('service')
                        }}
                        error={errors.service}
                      />
                      <label className={label}>
                        Short title
                        <input
                          className={input}
                          value={onSiteTitle}
                          maxLength={120}
                          onChange={(event) => {
                            setOnSiteTitle(event.target.value)
                            clearErrors('title')
                          }}
                          placeholder="e.g. Fix leaking kitchen tap"
                        />
                      </label>
                      {fieldError('title')}
                      <label className={label}>
                        Describe what you need
                        <textarea
                          className={input}
                          rows={3}
                          value={onSiteDetails}
                          maxLength={3000}
                          onChange={(event) => {
                            setOnSiteDetails(event.target.value)
                            clearErrors('details')
                          }}
                          placeholder="What needs to be done, what you already have, size or quantity, access notes."
                        />
                      </label>
                      {fieldError('details')}
                      <p className="text-[11px] leading-4 text-slate-400">
                        {selectedOnSiteService
                          ? `After posting, you will see partners offering ${selectedOnSiteService.service_name} and choose one.`
                          : 'Tip: mention the job type, size and what you already have.'}
                      </p>
                    </div>
                  ) : (
                    <>
                      <ServiceSearchSelect
                        embedded
                        serviceMode="pickup_drop"
                        selected={selectedService}
                        onSelect={setSelectedService}
                        point={pickupSearchPoint}
                        locationLabel="pickup location"
                      />
                      <div className="mt-3 space-y-3">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className={label}>
                            What should be moved?
                            <textarea
                              className={input}
                              rows={2}
                              value={pickupDescription}
                              maxLength={500}
                              onChange={(event) => {
                                setPickupDescription(event.target.value)
                                clearErrors('title')
                              }}
                              placeholder="e.g. Documents envelope, small parcel, cake"
                            />
                          </label>
                          {fieldError('title')}
                        </div>
                        <div>
                          <label className={label}>
                            Notes for the partner{' '}
                            <span className="font-normal text-slate-400">(optional)</span>
                            <textarea
                              className={input}
                              rows={2}
                              value={pickupNotes}
                              maxLength={1000}
                              onChange={(event) => {
                                setPickupNotes(event.target.value)
                                clearErrors('details')
                              }}
                              placeholder="Fragile, gate code, call on arrival…"
                            />
                          </label>
                          {fieldError('details')}
                        </div>
                      </div>
                      <p className="text-[11px] leading-4 text-slate-400">
                        {selectedService
                          ? `After posting, you will see partners offering ${selectedService.service_name} and choose one to send the request to.`
                          : 'Tip: mention size, weight and if the item is fragile.'}
                      </p>
                      </div>
                    </>
                  )}
                </section>

                <section className="px-4 py-4 sm:px-5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                      <CustomerIcon name="pin" className="h-4 w-4 text-[#F25C05]" />
                      Location
                    </h3>
                    {workType === 'on_site' && (
                      <span className="text-[11px] text-slate-400">
                        Partners see only your area before you connect
                      </span>
                    )}
                  </div>

                  {workType === 'on_site' ? (
                    <div>
                      <div className="grid gap-3 md:grid-cols-[minmax(0,1.35fr)_minmax(0,0.85fr)]">
                        <div className="min-w-0">
                          <LocationPickerField
                            id="work_address"
                            label="Work address *"
                            address={workAddress}
                            onAddressChange={(value) => {
                              setWorkAddress(value)
                              setWorkPoint(null)
                              setWorkLatitudeInput('')
                              setWorkLongitudeInput('')
                              clearErrors('workAddress', 'workLocation')
                            }}
                            onSelectLocation={applyWorkSelection}
                            onBlur={() => {
                              if (workAddress.trim().length < 5) {
                                setErrors((current) => ({
                                  ...current,
                                  workAddress: 'Enter the work address (at least 5 characters).',
                                }))
                              }
                            }}
                            resolveOnBlur
                            hasLocation={workPoint !== null}
                            error={errors.workAddress}
                            placeholder="House / flat, street, area and Jaipur"
                          />
                          {workPoint ? (
                            <p className="mt-1 text-[11px] font-medium text-emerald-600">
                              Location pin set.
                            </p>
                          ) : (
                            <p className="mt-1 text-[11px] text-slate-400">
                              Choose a suggestion, use your current location, or press Find location.
                            </p>
                          )}
                          {errors.workLocation && (
                            <p role="alert" className="mt-1 text-xs font-medium text-rose-700">
                              {errors.workLocation}
                            </p>
                          )}
                        </div>
                        <div className="min-w-0">
                          <label className={label}>
                            Area / locality
                            <input
                              className={input}
                              value={workLocality}
                              maxLength={120}
                              onChange={(event) => {
                                setWorkLocality(event.target.value)
                                clearErrors('workLocality')
                              }}
                              placeholder="e.g. Vaishali Nagar, Jaipur"
                            />
                          </label>
                          {fieldError('workLocality')}
                          <p className="mt-1 text-[11px] text-slate-400">e.g. area, landmark or locality</p>
                        </div>
                      </div>
                      <details className="mt-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2">
                        <summary className="cursor-pointer list-none text-xs font-semibold text-slate-600 hover:text-slate-900">
                          Enter coordinates manually
                        </summary>
                        <div className="mt-2 grid gap-3 sm:grid-cols-2">
                          <label className={`${label} min-w-0`}>
                            Latitude
                            <input
                              value={workLatitudeInput}
                              onChange={(event) => handleWorkLatitudeChange(event.target.value)}
                              inputMode="decimal"
                              className={input}
                              placeholder="26.9189"
                            />
                          </label>
                          <label className={`${label} min-w-0`}>
                            Longitude
                            <input
                              value={workLongitudeInput}
                              onChange={(event) => handleWorkLongitudeChange(event.target.value)}
                              inputMode="decimal"
                              className={input}
                              placeholder="75.7397"
                            />
                          </label>
                        </div>
                      </details>
                    </div>
                  ) : (
                    <div>
                      <div className="grid gap-3 md:grid-cols-2">
                        <div className="min-w-0">
                          <LocationPickerField
                            id="pickup_address"
                            label="Pickup address *"
                            address={pickupAddress}
                            onAddressChange={handlePickupAddressChange}
                            onSelectLocation={applyPickupSelection}
                            onBlur={() => {
                              if (pickupAddress.trim().length < 5) {
                                setErrors((current) => ({
                                  ...current,
                                  pickupAddress: 'Enter the pickup address.',
                                }))
                              }
                            }}
                            resolveOnBlur
                            hasLocation={pickupSearchPoint !== null}
                            error={errors.pickupAddress}
                            placeholder="Shop, building, street and city"
                          />
                          {fieldError('pickupLocation')}
                        </div>
                        <div className="min-w-0">
                          <LocationPickerField
                            id="drop_address"
                            label="Drop-off address *"
                            address={dropAddress}
                            onAddressChange={handleDropAddressChange}
                            onSelectLocation={applyDropSelection}
                            onBlur={() => {
                              if (dropAddress.trim().length < 5) {
                                setErrors((current) => ({
                                  ...current,
                                  dropAddress: 'Enter the drop-off address.',
                                }))
                              }
                            }}
                            resolveOnBlur
                            hasLocation={dropSearchPoint !== null}
                            error={errors.dropAddress}
                            placeholder="House, building, street and city"
                          />
                          {fieldError('dropLocation')}
                        </div>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setShowRouteMap((value) => !value)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#F25C05]/25"
                        >
                          <CustomerIcon name="pin" className="h-3.5 w-3.5 text-[#F25C05]" />
                          {showRouteMap ? 'Hide route map' : 'Show route map'}
                        </button>
                        <span className="text-[11px] text-slate-400">
                          Optional: drag the pins to adjust exact points
                        </span>
                      </div>

                      <details className="mt-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2">
                        <summary className="cursor-pointer list-none text-xs font-semibold text-slate-600 hover:text-slate-900">
                          Edit coordinates manually
                        </summary>
                        <div className="mt-2 grid gap-3 sm:grid-cols-2">
                          <div className="grid grid-cols-2 gap-2">
                            <label className={`${label} min-w-0`}>
                              Pickup lat
                              <input
                                value={pickupLatitude}
                                onChange={(event) => handlePickupLatitudeChange(event.target.value)}
                                inputMode="decimal"
                                className={input}
                              />
                            </label>
                            <label className={`${label} min-w-0`}>
                              Pickup lon
                              <input
                                value={pickupLongitude}
                                onChange={(event) => handlePickupLongitudeChange(event.target.value)}
                                inputMode="decimal"
                                className={input}
                              />
                            </label>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <label className={`${label} min-w-0`}>
                              Drop-off lat
                              <input
                                value={dropLatitude}
                                onChange={(event) => handleDropLatitudeChange(event.target.value)}
                                inputMode="decimal"
                                className={input}
                              />
                            </label>
                            <label className={`${label} min-w-0`}>
                              Drop-off lon
                              <input
                                value={dropLongitude}
                                onChange={(event) => handleDropLongitudeChange(event.target.value)}
                                inputMode="decimal"
                                className={input}
                              />
                            </label>
                          </div>
                        </div>
                      </details>

                      {showRouteMap && (
                        <div className="mt-3">
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                            <span>
                              Search for an address to place a pin, then drag either marker on the map.
                            </span>
                            <span className="flex items-center gap-3 font-medium">
                              <span className="inline-flex items-center gap-1">
                                <span className="h-2 w-2 rounded-full bg-[#F25C05]" aria-hidden="true" />
                                Pickup
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <span className="h-2 w-2 rounded-full bg-slate-900" aria-hidden="true" />
                                Drop-off
                              </span>
                            </span>
                          </div>
                          <DeliveryMap
                            pickup={pickupMapPoint}
                            drop={dropMapPoint}
                            editable
                            onPickupChange={(coords) => void handlePickupDrag(coords)}
                            onDropChange={(coords) => void handleDropDrag(coords)}
                            className="h-64"
                          />
                        </div>
                      )}

                      {locationNotice && (
                        <p
                          role={locationNotice.tone === 'error' ? 'alert' : 'status'}
                          className={`mt-2 text-xs leading-5 ${
                            locationNotice.tone === 'error' ? 'text-rose-700' : 'text-slate-600'
                          }`}
                        >
                          {locationNotice.message}
                        </p>
                      )}
                    </div>
                  )}
                </section>

                <section className="px-4 py-4 sm:px-5">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div>
                      <h3 className="mb-2 flex items-center gap-2 text-sm font-extrabold text-slate-900">
                        <CustomerIcon name="calendar" className="h-4 w-4 text-[#F25C05]" />
                        {workType === 'on_site' ? 'Preferred time' : 'Delivery time'}
                      </h3>
                      {workType === 'on_site' ? (
                        <>
                          <div
                            role="radiogroup"
                            aria-label="Timing"
                            className="inline-flex rounded-xl bg-slate-100 p-1"
                          >
                            <label
                              className={`cursor-pointer ${pillClass(onSiteTimingMode === 'flexible')}`}
                            >
                              <input
                                type="radio"
                                name="onsite_timing"
                                className="sr-only"
                                checked={onSiteTimingMode === 'flexible'}
                                onChange={() => {
                                  setOnSiteTimingMode('flexible')
                                  clearErrors('timing')
                                }}
                              />
                              Flexible
                            </label>
                            <label
                              className={`cursor-pointer ${pillClass(onSiteTimingMode === 'scheduled')}`}
                            >
                              <input
                                type="radio"
                                name="onsite_timing"
                                className="sr-only"
                                checked={onSiteTimingMode === 'scheduled'}
                                onChange={() => {
                                  setOnSiteTimingMode('scheduled')
                                  clearErrors('timing')
                                }}
                              />
                              Pick a date
                            </label>
                          </div>
                          {onSiteTimingMode === 'scheduled' ? (
                            <label className={`${label} mt-2`}>
                              Preferred start
                              <input
                                type="datetime-local"
                                className={input}
                                value={onSiteScheduledAt}
                                onChange={(event) => {
                                  setOnSiteScheduledAt(event.target.value)
                                  clearErrors('timing')
                                }}
                              />
                              <span className="mt-1 block text-[11px] font-normal text-slate-400">
                                1 hour to 60 days from now.
                              </span>
                            </label>
                          ) : (
                            <p className="mt-2 text-[11px] text-slate-400">
                              Partners can propose a suitable start time.
                            </p>
                          )}
                          {fieldError('timing')}
                        </>
                      ) : (
                        <>
                          <div
                            role="radiogroup"
                            aria-label="Delivery timing"
                            className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1"
                          >
                            <label className={`cursor-pointer ${pillClass(pickupTimingMode === 'now')}`}>
                              <input
                                type="radio"
                                name="pickup_timing"
                                className="sr-only"
                                checked={pickupTimingMode === 'now'}
                                onChange={() => {
                                  setPickupTimingMode('now')
                                  clearErrors('timing')
                                }}
                              />
                              Now
                            </label>
                            <label className={`cursor-pointer ${pillClass(pickupTimingMode === 'within')}`}>
                              <input
                                type="radio"
                                name="pickup_timing"
                                className="sr-only"
                                checked={pickupTimingMode === 'within'}
                                onChange={() => {
                                  setPickupTimingMode('within')
                                  clearErrors('timing')
                                }}
                              />
                              Within
                            </label>
                            <label
                              className={`cursor-pointer ${pillClass(pickupTimingMode === 'scheduled')}`}
                            >
                              <input
                                type="radio"
                                name="pickup_timing"
                                className="sr-only"
                                checked={pickupTimingMode === 'scheduled'}
                                onChange={() => {
                                  setPickupTimingMode('scheduled')
                                  clearErrors('timing')
                                }}
                              />
                              Schedule
                            </label>
                          </div>
                          {pickupTimingMode === 'within' && (
                            <label className={`${label} mt-2`}>
                              Within (minutes)
                              <input
                                value={withinMinutes}
                                onChange={(event) => {
                                  setWithinMinutes(event.target.value)
                                  clearErrors('timing')
                                }}
                                inputMode="numeric"
                                className={input}
                              />
                              <span className="mt-1 block text-[11px] font-normal text-slate-400">
                                15 to 720 minutes.
                              </span>
                            </label>
                          )}
                          {pickupTimingMode === 'scheduled' && (
                            <label className={`${label} mt-2`}>
                              Date and time
                              <input
                                type="datetime-local"
                                className={input}
                                value={pickupScheduledAt}
                                onChange={(event) => {
                                  setPickupScheduledAt(event.target.value)
                                  clearErrors('timing')
                                }}
                              />
                              <span className="mt-1 block text-[11px] font-normal text-slate-400">
                                30 minutes to 14 days from now.
                              </span>
                            </label>
                          )}
                          {pickupTimingMode === 'now' && (
                            <p className="mt-2 text-[11px] text-slate-400">Start the delivery now.</p>
                          )}
                          {fieldError('timing')}
                        </>
                      )}
                    </div>

                    <div>
                      <h3 className="mb-2 flex items-center gap-2 text-sm font-extrabold text-slate-900">
                        <CustomerIcon name="wallet" className="h-4 w-4 text-[#F25C05]" />
                        {workType === 'on_site' ? 'Budget' : 'Delivery charge'}
                      </h3>
                      {workType === 'on_site' ? (
                        <>
                          <label className={label}>
                            Budget in Rs <span className="font-normal text-slate-400">(optional)</span>
                            <input
                              className={input}
                              inputMode="decimal"
                              value={budget}
                              onChange={(event) => {
                                setBudget(event.target.value)
                                clearErrors('budget')
                              }}
                              placeholder="Leave empty for partner quotes"
                            />
                          </label>
                          {fieldError('budget')}
                          <p className="mt-1 text-[11px] text-slate-400">
                            Rs 50 – Rs 50,00,000, or leave empty for quotes.
                          </p>
                        </>
                      ) : (
                        <>
                          <span className={label}>Delivery charge (Rs)</span>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <input
                              className={`${input} mt-0 min-w-[120px] flex-1`}
                              value={price}
                              onChange={(event) => {
                                setPrice(event.target.value)
                                clearErrors('price')
                              }}
                              inputMode="decimal"
                              placeholder="e.g. 80"
                            />
                            <div
                              role="radiogroup"
                              aria-label="Pricing mode"
                              className="inline-flex rounded-xl bg-slate-100 p-1"
                            >
                              <label className={`cursor-pointer ${pillClass(pricingMode === 'fixed')}`}>
                                <input
                                  type="radio"
                                  name="pricing_mode"
                                  className="sr-only"
                                  checked={pricingMode === 'fixed'}
                                  onChange={() => {
                                    setPricingMode('fixed')
                                    clearErrors('price')
                                  }}
                                />
                                Fixed
                              </label>
                              <label
                                className={`cursor-pointer ${pillClass(pricingMode === 'negotiable')}`}
                              >
                                <input
                                  type="radio"
                                  name="pricing_mode"
                                  className="sr-only"
                                  checked={pricingMode === 'negotiable'}
                                  onChange={() => {
                                    setPricingMode('negotiable')
                                    clearErrors('price')
                                  }}
                                />
                                Negotiable
                              </label>
                            </div>
                          </div>
                          {fieldError('price')}
                          <p className="mt-1 text-[11px] text-slate-400">
                            Rs 10 – Rs 50,000. Negotiable lets the partner counter.
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                </section>

                <section className="px-4 py-4 sm:px-5">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                      <CustomerIcon name="file" className="h-4 w-4 text-[#F25C05]" />
                      Attachments{' '}
                      <span className="font-normal text-slate-400">
                        (optional · {attachments.length}/{MAX_ATTACHMENTS})
                      </span>
                    </h3>
                  </div>

                  <div
                    onDragEnter={(event) => {
                      event.preventDefault()
                      setDragActive(true)
                    }}
                    onDragOver={(event) => {
                      event.preventDefault()
                      setDragActive(true)
                    }}
                    onDragLeave={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                        setDragActive(false)
                      }
                    }}
                    onDrop={handleAttachmentDrop}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed px-3 py-2.5 transition ${
                      dragActive
                        ? 'border-[#F25C05] bg-[#FFF7F1]'
                        : 'border-slate-200 bg-slate-50/60'
                    }`}
                  >
                    <p className="flex items-center gap-2 text-xs text-slate-500">
                      <CustomerIcon name="upload" className="h-4 w-4 shrink-0 text-[#F25C05]" />
                      <span>
                        <span className="font-semibold text-slate-700">Drop files here</span> · JPEG,
                        PNG, WEBP or PDF · max 10 MB each
                      </span>
                    </p>
                    {attachments.length < MAX_ATTACHMENTS && (
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-[#F25C05]/40 hover:bg-[#FFF9F4] focus-within:ring-2 focus-within:ring-[#F25C05]/20">
                        <CustomerIcon name="plus" className="h-3.5 w-3.5" />
                        {attachments.length ? 'Add more' : 'Choose files'}
                        <input
                          type="file"
                          accept={ATTACHMENT_ACCEPT}
                          multiple
                          className="sr-only"
                          onChange={handleAttachmentChange}
                          disabled={submitting || createdId !== null}
                        />
                      </label>
                    )}
                  </div>

                  {attachments.length > 0 && (
                    <ul className="mt-2.5 flex flex-wrap gap-2">
                      {attachments.map((attachment) => (
                        <li
                          key={attachment.id}
                          className="flex min-w-0 items-center gap-2 rounded-lg border border-slate-200 bg-white py-1 pl-1 pr-1.5"
                        >
                          {attachment.previewUrl ? (
                            <img
                              src={attachment.previewUrl}
                              alt={`Selected attachment: ${attachment.file.name}`}
                              className="h-8 w-8 shrink-0 rounded-md object-cover"
                            />
                          ) : (
                            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-rose-50 text-[9px] font-extrabold text-rose-700">
                              PDF
                            </span>
                          )}
                          <span className="min-w-0 max-w-[140px]">
                            <span
                              className="block truncate text-[11px] font-semibold text-slate-700"
                              title={attachment.file.name}
                            >
                              {attachment.file.name}
                            </span>
                            <span className="block text-[10px] text-slate-400">
                              {formatFileSize(attachment.file.size)}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => removeAttachment(attachment.id)}
                            disabled={submitting}
                            aria-label={`Remove ${attachment.file.name}`}
                            className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-sm font-bold text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:opacity-50"
                          >
                            ×
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {attachmentError && (
                    <p role="alert" className="mt-2 text-xs font-medium text-rose-700">
                      {attachmentError}
                    </p>
                  )}
                </section>
              </div>
            </section>

            {postCreateError && (
              <div
                role="alert"
                className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm leading-5 text-amber-900"
              >
                {postCreateError}
              </div>
            )}

            <div className="flex flex-col-reverse gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-[0_2px_12px_rgba(15,23,42,0.04)] sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs leading-5 text-slate-500">
                {workType === 'on_site'
                  ? selectedOnSiteService
                    ? `After posting, choose 1 partner from the list for ${selectedOnSiteService.service_name}.`
                    : 'Select a service above to continue.'
                  : selectedService
                    ? `After posting, choose 1 partner from the list for ${selectedService.service_name}.`
                    : 'After posting, you can choose matching partners.'}
              </p>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Link
                  to="/customer/dashboard"
                  className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-[#F25C05]/12"
                >
                  Cancel
                </Link>
                {createdId !== null && !submitting ? (
                  <Link
                    to={`/customer/requests/${createdId}`}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#F25C05] px-4 py-2 text-sm font-bold text-white shadow-[0_6px_16px_rgba(242,92,5,0.22)] transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
                  >
                    Open your request
                    <CustomerIcon name="arrow-right" className="h-4 w-4" />
                  </Link>
                ) : (
                  <button
                    type="submit"
                    disabled={submitting || createdId !== null}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#F25C05] px-4 py-2 text-sm font-bold text-white shadow-[0_6px_16px_rgba(242,92,5,0.22)] transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {submitting
                      ? submitStage === 'uploading'
                        ? 'Uploading attachments…'
                        : 'Creating…'
                      : 'Review & Continue'}
                    {!submitting && <CustomerIcon name="arrow-right" className="h-4 w-4" />}
                  </button>
                )}
              </div>
            </div>
          </div>

          <aside className="space-y-3 lg:sticky lg:top-[84px] lg:self-start">
            <section className={card}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-extrabold text-slate-900">Request Summary</h2>
                <span className="rounded-full bg-[#FFF1E4] px-2 py-0.5 text-[10px] font-bold text-[#C2410C]">
                  {workType === 'on_site' ? 'On-site' : 'Pickup & drop'}
                </span>
              </div>
              <dl className="mt-3 space-y-2.5">
                <SummaryRow
                  label="Service"
                  value={
                    workType === 'on_site'
                      ? selectedOnSiteService?.service_name ?? 'Select a service'
                      : selectedService?.service_name ?? 'Choose after posting'
                  }
                  muted={
                    workType === 'on_site' ? !selectedOnSiteService : !selectedService
                  }
                />
                <SummaryRow
                  label={workType === 'on_site' ? 'Title' : 'Item'}
                  value={itemTitle || 'Not added yet'}
                  muted={!itemTitle}
                />
                <SummaryRow
                  label="Location"
                  value={locationSummary || 'Not set yet'}
                  muted={!locationSummary}
                />
                <SummaryRow label="Date & time" value={timingSummary} />
                <SummaryRow label={amountLabel} value={amountSummary} muted={amountMuted} />
                <SummaryRow
                  label="Attachments"
                  value={
                    attachments.length
                      ? `${attachments.length} file${attachments.length === 1 ? '' : 's'}`
                      : 'None added'
                  }
                  muted={!attachments.length}
                />
              </dl>
            </section>

            <div className="rounded-2xl border border-orange-100 bg-[#FFF9F4] px-3.5 py-3 text-xs leading-5 text-[#9A3412]">
              <p className="font-bold">You choose the partner</p>
              <p className="mt-0.5 text-[11px] leading-4 text-[#9A3412]/80">
                Only the one partner you select receives this request. Busy or offline partners stay
                visible but can't be selected.
              </p>
            </div>
          </aside>
        </div>
      </form>
      <ReviewModal
        open={reviewOpen}
        busy={submitting}
        progress={uploadProgress}
        error={reviewError}
        rows={reviewRows}
        confirmLabel={confirmLabel}
        onConfirm={() => void confirmCreate()}
        onClose={closeReview}
      />
    </>
  )
}

export default NewRequestPage
