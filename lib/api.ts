import { API_BASE_URL } from "~lib/config"
import type { FormFieldPayload } from "~lib/form-autofill-messages"
import type { ApiEnvelope, JobIntakePayload, ScrapingSearchPayload } from "~lib/types"
import {
  clearSessionTokens,
  getAccessToken,
  getRefreshToken,
  setSessionTokens
} from "~lib/storage-session"

async function parseResponseOrThrow<T = unknown>(
  response: Response
): Promise<ApiEnvelope<T>> {
  let payload: ApiEnvelope<unknown> | null = null
  try {
    payload = (await response.json()) as ApiEnvelope<unknown>
  } catch {
    payload = null
  }

  if (!response.ok || payload?.is_error) {
    const message =
      (typeof payload?.message === "string" && payload.message) ||
      (Array.isArray(payload?.message) && payload.message.join(", ")) ||
      `Request failed with status ${response.status}`
    const error = new Error(message)
    ;(error as Error & { status?: number; payload?: unknown }).status = response.status
    ;(error as Error & { payload?: unknown }).payload = payload
    throw error
  }

  return (payload ?? { data: undefined }) as ApiEnvelope<T>
}

export type AuthRefreshResult = {
  accessToken: string
  refreshToken: string
}

let refreshPromise: Promise<string> | null = null

async function refreshAccessToken(): Promise<string> {
  if (refreshPromise) return refreshPromise

  const refreshToken = await getRefreshToken()
  if (!refreshToken) {
    throw new Error("Refresh token missing")
  }

  refreshPromise = fetch(`${API_BASE_URL}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: refreshToken })
  })
    .then((r) => parseResponseOrThrow<AuthRefreshResult>(r))
    .then((response) => {
      const accessToken = response.data?.accessToken
      const nextRefresh = response.data?.refreshToken
      if (!accessToken || !nextRefresh) throw new Error("Invalid refresh response")
      return setSessionTokens(accessToken, nextRefresh).then(() => accessToken)
    })
    .catch((e) => {
      clearSessionTokens()
      throw e
    })
    .finally(() => {
      refreshPromise = null
    })

  return refreshPromise
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { auth?: boolean; retryOn401?: boolean } = {}
): Promise<ApiEnvelope<T>> {
  const { auth = false, retryOn401 = true, headers, ...rest } = options
  const reqHeaders = new Headers(headers || {})

  const isFormData = rest.body instanceof FormData
  if (!isFormData && !reqHeaders.has("Content-Type")) {
    reqHeaders.set("Content-Type", "application/json")
  }

  if (auth) {
    const accessToken = await getAccessToken()
    if (accessToken) reqHeaders.set("Authorization", `Bearer ${accessToken}`)
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    headers: reqHeaders
  })

  if (auth && response.status === 401 && retryOn401) {
    await refreshAccessToken()
    const retriedHeaders = new Headers(headers || {})
    if (!isFormData && !retriedHeaders.has("Content-Type")) {
      retriedHeaders.set("Content-Type", "application/json")
    }
    const accessToken = await getAccessToken()
    if (accessToken) retriedHeaders.set("Authorization", `Bearer ${accessToken}`)

    const retried = await fetch(`${API_BASE_URL}${path}`, {
      ...rest,
      headers: retriedHeaders
    })
    return parseResponseOrThrow(retried) as Promise<ApiEnvelope<T>>
  }

  return parseResponseOrThrow(response) as Promise<ApiEnvelope<T>>
}

export type LoginResult = {
  user: unknown
  accessToken: string
  refreshToken: string
}

export async function loginRequest(email: string, password: string) {
  return apiRequest<LoginResult>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password })
  })
}

export async function getMeRequest() {
  return apiRequest<unknown>("/auth/me", { method: "GET", auth: true })
}

export async function logoutRequest() {
  const refresh_token = await getRefreshToken()
  if (!refresh_token) return
  try {
    await apiRequest("/auth/logout", {
      method: "POST",
      auth: true,
      body: JSON.stringify({ refresh_token }),
      retryOn401: false
    })
  } catch {
    // ignore
  }
}

export type JobIntakeResponseData = {
  id: number
  already_existed?: boolean
}

export async function intakeJobRequest(payload: JobIntakePayload) {
  return apiRequest<JobIntakeResponseData>("/jobs/intake", {
    method: "POST",
    auth: true,
    body: JSON.stringify(payload)
  })
}

/** Re-queue AI structuring for a failed job (same as dashboard “Manual process”). */
export async function retryJobStructureRequest(jobId: number) {
  return apiRequest<{ id: number; status?: string }>(`/jobs/${jobId}/retry-structure`, {
    method: "POST",
    auth: true
  })
}

export type DiscoveredContact = {
  id: number
  name: string | null
  role: string | null
  email: string | null
  phone: string | null
  linkedin_url: string | null
  confidence: number
  source_hint: string | null
}

export type ContactDiscoverResponseData = {
  job_id: number
  contacts: DiscoveredContact[]
  from_cache: boolean
}

export async function findContactInfoRequest(jobId: number) {
  return apiRequest<ContactDiscoverResponseData>(`/contacts/discover/${jobId}`, {
    method: "POST",
    auth: true
  })
}

export type CompanyCaptureContactPayload = {
  full_name?: string | null
  job_title?: string | null
  linkedin_url?: string | null
  email?: string | null
  phone?: string | null
}

export type CompanyCaptureRequestPayload = {
  source: "company_website" | "linkedin_company" | "extension_other"
  job_id?: number
  company_name: string
  company_domain?: string | null
  page_url: string
  contacts: CompanyCaptureContactPayload[]
  raw_text?: string | null
}

export type CompanyCaptureResponseData = {
  company: { id: number; name: string; domain: string | null }
  contacts: { id: number; full_name: string | null; email: string | null }[]
  sources_created: number
  queued: boolean
}

export async function captureCompanyContactsRequest(payload: CompanyCaptureRequestPayload) {
  return apiRequest<CompanyCaptureResponseData>("/company-contacts/capture", {
    method: "POST",
    auth: true,
    body: JSON.stringify(payload)
  })
}

export type FormAutofillMapResponseData = {
  fills: { field_key: string; value: string }[]
}

/** LLM maps form fields to the user's active parsed resume (server-side). */
export async function formAutofillMapRequest(fields: FormFieldPayload[]) {
  return apiRequest<FormAutofillMapResponseData>("/form-autofill/map", {
    method: "POST",
    auth: true,
    body: JSON.stringify({ fields })
  })
}

export type ScrapeRunResponseData = {
  id: number
  status: string
  run_name: string | null
  jobs_found: number
  jobs_saved: number
  duplicate_count: number
  failed_count: number
}

/** Start an auto job-scraping run from the extension. */
export async function startScrapingSearchRequest(payload: ScrapingSearchPayload) {
  return apiRequest<ScrapeRunResponseData>("/job-scraping/search", {
    method: "POST",
    auth: true,
    body: JSON.stringify(payload)
  })
}

export type Country = { id: number; name: string }

/** Fetch all supported countries (public endpoint — no auth required). */
export async function fetchCountriesRequest() {
  return apiRequest<Country[]>("/countries", { method: "GET" })
}

export type CityOption = { id: number; name: string }

/** Fetch city/state list for India suggestions (public endpoint). */
export async function fetchCitiesRequest() {
  return apiRequest<CityOption[]>("/cities", { method: "GET" })
}
