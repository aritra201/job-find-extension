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
