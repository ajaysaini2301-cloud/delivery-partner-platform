import type { AxiosProgressEvent } from 'axios'
import axios from 'axios'
import { ApiError, api, uploadApi } from '../api'
import type {
  DocumentType,
  PartnerKycResponse,
  PartnerProfileInput,
  PartnerProfileResponse,
  UploadProgress,
} from '../types/partner'

type ProgressHandler = (progress: UploadProgress) => void

function toUploadProgress(event: AxiosProgressEvent): UploadProgress {
  const total = typeof event.total === 'number' && event.total > 0 ? event.total : null
  return {
    loaded: event.loaded,
    total,
    percent: total === null ? null : Math.min(100, Math.round((event.loaded / total) * 100)),
  }
}

// Blob requests receive JSON error bodies as Blob objects, so decode them to
// keep the stable API error code instead of collapsing every failure to generic.
async function throwParsedBlobError(failure: unknown): Promise<never> {
  if (axios.isAxiosError(failure) && failure.response?.data instanceof Blob) {
    try {
      const parsed: unknown = JSON.parse(await failure.response.data.text())
      if (
        parsed &&
        typeof parsed === 'object' &&
        'error' in parsed &&
        typeof parsed.error === 'string'
      ) {
        throw new ApiError(parsed.error, failure.response.status)
      }
    } catch (parseFailure) {
      if (parseFailure instanceof ApiError) throw parseFailure
    }
  }
  throw failure
}

export interface KycDocumentUploadInput {
  documentType: DocumentType
  documentNumber: string
  file: File
}

export const partnerService = {
  getProfile() {
    return api
      .get<PartnerProfileResponse>('/api/partner/profile')
      .then(({ data }) => data)
  },

  updateProfile(input: PartnerProfileInput) {
    return api
      .put<PartnerProfileResponse>('/api/partner/profile', input)
      .then(({ data }) => data)
  },

  uploadProfilePhoto(file: File, onProgress?: ProgressHandler) {
    const form = new FormData()
    form.append('photo', file)
    return uploadApi
      .post<PartnerProfileResponse>('/api/partner/profile/photo', form, {
        onUploadProgress: (event) => onProgress?.(toUploadProgress(event)),
      })
      .then(({ data }) => data)
  },

  getProfilePhotoBlob() {
    return api
      .get<Blob>('/api/partner/profile/photo', { responseType: 'blob' })
      .then(({ data }) => data)
      .catch(throwParsedBlobError)
  },

  getKyc() {
    return api
      .get<PartnerKycResponse>('/api/partner/kyc')
      .then(({ data }) => data)
  },

  uploadKycDocument(input: KycDocumentUploadInput, onProgress?: ProgressHandler) {
    const form = new FormData()
    form.append('document_type', input.documentType)
    const documentNumber = input.documentNumber.trim()
    if (documentNumber) form.append('document_number', documentNumber)
    form.append('document', input.file)
    return uploadApi
      .post<PartnerKycResponse>('/api/partner/kyc/documents', form, {
        onUploadProgress: (event) => onProgress?.(toUploadProgress(event)),
      })
      .then(({ data }) => data)
  },

  getKycDocumentBlob(documentId: number) {
    return api
      .get<Blob>(`/api/partner/kyc/documents/${documentId}/file`, { responseType: 'blob' })
      .then(({ data }) => data)
      .catch(throwParsedBlobError)
  },

  submitKyc() {
    return api
      .post<PartnerKycResponse>('/api/partner/kyc/submit')
      .then(({ data }) => data)
  },
}
