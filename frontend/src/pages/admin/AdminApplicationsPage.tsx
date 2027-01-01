import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useOutletContext, useSearchParams } from 'react-router-dom'
import { getApiError } from '../../api'
import AdminApplicationStatusChip from '../../components/admin/AdminApplicationStatusChip'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import { adminService } from '../../services/adminService'
import type { AdminApplicationListResponse, AdminApplicationSummaryResponse, AdminOutletContext } from '../../types/admin'
import type { KycStatus } from '../../types/partner'
import { adminErrorMessage } from '../../utils/adminPresentation'
import {
  KYC_STATUS_LABELS,
  formatDateTime,
} from '../../utils/partnerPresentation'

const PAGE_SIZE = 20

function isKycStatus(value: string): value is KycStatus {
  return Object.prototype.hasOwnProperty.call(KYC_STATUS_LABELS, value)
}

function parseOffset(value: string | null): number {
  if (!value) return 0
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 1_000_000) return 0
  return parsed
}

function AdminApplicationsPage() {
  const { onSessionExpired } = useOutletContext<AdminOutletContext>()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()

  const rawStatus = searchParams.get('status') ?? ''
  const statusFilter: KycStatus | '' = isKycStatus(rawStatus) ? rawStatus : ''
  const searchFilter = (searchParams.get('search') ?? '').trim().slice(0, 100)
  const offset = parseOffset(searchParams.get('offset'))

  const [searchInput, setSearchInput] = useState(searchFilter)
  const [searchError, setSearchError] = useState('')
  const [data, setData] = useState<AdminApplicationListResponse | null>(null)
  const [summary, setSummary] = useState<AdminApplicationSummaryResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    setSearchInput(searchFilter)
  }, [searchFilter])

  useEffect(() => {
    const trimmed = searchInput.trim()
    if (trimmed === searchFilter) return undefined
    const timer = window.setTimeout(() => {
      if (trimmed.length > 100) {
        setSearchError('Search must be 100 characters or fewer.')
        return
      }
      setSearchError('')
      updateQuery({ search: trimmed || null, offset: null })
    }, 350)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput, searchFilter])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    adminService
      .listApplications({
        status: statusFilter || undefined,
        search: searchFilter || undefined,
        limit: PAGE_SIZE,
        offset,
      })
      .then((result) => {
        if (!cancelled) setData(result)
      })
      .catch((failure) => {
        if (cancelled) return
        const apiError = getApiError(failure)
        if (apiError.status === 401) {
          onSessionExpired()
          return
        }
        setData(null)
        setError(adminErrorMessage(apiError.message))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [statusFilter, searchFilter, offset, reloadKey, onSessionExpired])

  useEffect(() => {
    let cancelled = false
    adminService
      .getApplicationSummary(searchFilter || undefined)
      .then((result) => {
        if (!cancelled) setSummary(result)
      })
      .catch((failure) => {
        if (cancelled) return
        const apiError = getApiError(failure)
        if (apiError.status === 401) {
          onSessionExpired()
          return
        }
        setSummary(null)
      })
    return () => {
      cancelled = true
    }
  }, [searchFilter, reloadKey, onSessionExpired])

  function updateQuery(updates: Record<string, string | null>) {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      for (const [key, value] of Object.entries(updates)) {
        if (value) next.set(key, value)
        else next.delete(key)
      }
      return next
    })
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = searchInput.trim()
    if (trimmed.length > 100) {
      setSearchError('Search must be 100 characters or fewer.')
      return
    }
    setSearchError('')
    updateQuery({ search: trimmed || null, offset: null })
  }

  function clearFilters() {
    setSearchInput('')
    setSearchError('')
    updateQuery({ status: null, search: null, offset: null })
  }

  const hasFilters = Boolean(statusFilter || searchFilter)
  const noItemsOnPage = Boolean(
    data && data.pagination.total > 0 && data.pagination.offset > 0 && data.items.length === 0,
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-indigo-700">Admin review queue</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            Partner applications
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
            Review partner profiles and KYC documents, then approve, reject, or request a
            resubmission. Every status change is recorded in the append-only review history.
          </p>
        </div>
        {data && !error && (
          <p className="text-sm text-slate-500">
            <span className="font-semibold text-slate-900">{data.pagination.total}</span>{' '}
            application{data.pagination.total === 1 ? '' : 's'}
          </p>
        )}
      </div>

      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <form
          onSubmit={handleSearchSubmit}
          noValidate
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
        >
          <div className="sm:w-52">
            <label htmlFor="status_filter" className="text-sm font-medium text-slate-700">
              KYC status
            </label>
            <select
              id="status_filter"
              value={statusFilter}
              onChange={(event) =>
                updateQuery({ status: event.target.value || null, offset: null })
              }
              className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
            >
              <option value="">All statuses{summary ? ` (${summary.total})` : ''}</option>
              {(Object.entries(KYC_STATUS_LABELS) as [KycStatus, string][]).map(
                ([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                    {summary ? ` (${summary.status_counts[value]})` : ''}
                  </option>
                ),
              )}
            </select>
          </div>
          <div className="min-w-0 flex-1">
            <label htmlFor="application_search" className="text-sm font-medium text-slate-700">
              Search
            </label>
            <input
              id="application_search"
              type="search"
              maxLength={100}
              value={searchInput}
              onChange={(event) => {
                setSearchInput(event.target.value)
                if (searchError) setSearchError('')
              }}
              placeholder="Name, email, mobile, or user ID"
              className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
            />
          </div>
          <div className="flex items-end gap-2">
            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                Clear
              </button>
            )}
          </div>
        </form>
        <p className="mt-2 text-xs text-slate-500">
          Status and search filters apply automatically. Status counts reflect the current search.
        </p>
        {searchError && (
          <p role="alert" className="mt-2 text-xs text-rose-700">
            {searchError}
          </p>
        )}
      </section>

      {loading ? (
        <LoadingCard label="Loading partner applications…" />
      ) : error ? (
        <ErrorCard message={error} onRetry={() => setReloadKey((current) => current + 1)} />
      ) : !data || data.items.length === 0 ? (
        <section className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <h2 className="text-lg font-semibold text-slate-900">
            {noItemsOnPage ? 'No applications on this page' : 'No partner applications found'}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">
            {noItemsOnPage && data
              ? `There are ${data.pagination.total} matching application${data.pagination.total === 1 ? '' : 's'} in total. Return to the first page to see them.`
              : hasFilters
                ? 'No applications match the current status or search.'
                : 'Applications will appear here as partners create their profiles and submit KYC.'}
          </p>
          {noItemsOnPage ? (
            <button
              type="button"
              onClick={() => updateQuery({ offset: null })}
              className="mt-5 rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200"
            >
              Go to first page
            </button>
          ) : hasFilters ? (
            <button
              type="button"
              onClick={clearFilters}
              className="mt-5 rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200"
            >
              Clear filters
            </button>
          ) : null}
        </section>
      ) : (
        <>
          <ul className="space-y-3">
            {data.items.map((item) => (
              <li key={item.user_id}>
                <Link
                  to={`/admin/applications/${item.user_id}`}
                  state={{ from: `${location.pathname}${location.search}` }}
                  className="group block rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-indigo-300 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-indigo-500 sm:p-5"
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold text-slate-900 group-hover:text-indigo-800">
                          {item.full_name}
                        </h2>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                          #{item.user_id}
                        </span>
                        {item.has_profile_photo && (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                            Photo on file
                          </span>
                        )}
                        {item.service_approval_status === 'pending' && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
                            Service pending
                          </span>
                        )}
                      </div>
                      {[item.email, item.mobile].filter(Boolean).length > 0 && (
                        <p className="mt-1 break-all text-sm text-slate-500">
                          {[item.email, item.mobile].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      <p className="mt-2 text-sm text-slate-600">
                        {item.city}, {item.state} · Submitted {formatDateTime(item.submitted_at)} ·{' '}
                        Updated {formatDateTime(item.updated_at)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 lg:flex-col lg:items-end">
                      <AdminApplicationStatusChip
                        kycStatus={item.kyc_status}
                        approvalStatus={item.approval_status}
                      />
                      <span className="text-sm font-semibold text-indigo-700 group-hover:underline">
                        Review application →
                      </span>
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm">
            <p className="text-slate-600">
              Showing{' '}
              <span className="font-semibold text-slate-900">
                {data.pagination.offset + 1}–{data.pagination.offset + data.items.length}
              </span>{' '}
              of <span className="font-semibold text-slate-900">{data.pagination.total}</span>
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={data.pagination.offset === 0}
                onClick={() =>
                  updateQuery({
                    offset:
                      data.pagination.offset - data.pagination.limit > 0
                        ? String(data.pagination.offset - data.pagination.limit)
                        : null,
                  })
                }
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={!data.pagination.has_more}
                onClick={() =>
                  updateQuery({
                    offset: String(data.pagination.offset + data.pagination.limit),
                  })
                }
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

export default AdminApplicationsPage
