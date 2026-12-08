/** Mirrors backend `JobSourcePlatform` + client-only `unknown`. */
export type JobSourcePlatform =
  | "linkedin"
  | "indeed"
  | "glassdoor"
  | "naukri"
  | "apna"
  | "well_found"
  | "career_page"
  | "manual"

export type JobIntakePayload = {
  title: string
  company_name: string
  location?: string
  work_mode?: string
  work_time?: string
  salary?: string
  source_platform: JobSourcePlatform
  source_url?: string
  description: string
  employment_type?: string
  experience_level?: string
  skills?: string[]
  raw_payload?: Record<string, unknown>
  extracted_metadata?: Record<string, unknown>
}

export type ApiEnvelope<T> = {
  is_error?: boolean
  status?: number
  message?: string
  data?: T
}

export type ScrapingSearchPayload = {
  role: string
  skills?: string[]
  board_tokens?: string[]
  location?: string
  /** Country name e.g. "India", "United States" */
  country?: string
  experience_min_years?: number
  experience_max_years?: number
  work_mode?: string
  employment_type?: string
  /** '24h' | '3d' | '7d' | '30d' — omit for any time */
  date_posted?: string
  result_limit?: number
  sources?: string[]
  run_name?: string
}
