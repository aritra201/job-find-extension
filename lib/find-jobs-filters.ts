import type { ScrapingSearchPayload } from "~lib/types"

export type FindPlatform = "linkedin" | "indeed" | "naukri"

export const FIND_PLATFORMS: { id: FindPlatform; label: string }[] = [
  { id: "linkedin", label: "LinkedIn" },
  { id: "indeed", label: "Indeed" },
  { id: "naukri", label: "Naukri" }
]

/** Default «Date posted» when switching boards (Naukri ≠ LinkedIn). */
export const DATE_POSTED_DEFAULT_BY_PLATFORM: Record<FindPlatform, string> = {
  linkedin: "24h",
  indeed: "24h",
  naukri: "any"
}

export function datePostedOptions(platformId: FindPlatform) {
  const anyLabel = platformId === "indeed" ? "All dates" : "Any time"
  const lastWideLabel = platformId === "indeed" ? "Last 14 days" : "Last 30 days"
  return [
    { value: "any", label: anyLabel },
    { value: "24h", label: "Last 24 hours" },
    { value: "3d", label: "Last 3 days" },
    { value: "7d", label: "Last 7 days" },
    { value: "30d", label: lastWideLabel }
  ]
}

/** Which filters apply per board — mirrors `frontend/src/views/FindJobsPage.jsx`. */
export const PLATFORM_UI: Record<
  FindPlatform,
  {
    experience: boolean
    workMode: boolean
    employmentType: boolean
    datePosted: boolean
    worldwideLocation: boolean
    filterTitle: string
    filterHint: string
    experienceHelp?: string
    rolePlaceholder: string
    workModeNote?: string
  }
> = {
  linkedin: {
    experience: true,
    workMode: true,
    employmentType: true,
    datePosted: true,
    worldwideLocation: true,
    filterTitle: "LinkedIn filters",
    filterHint:
      "Optional filters match LinkedIn’s search: experience level, workplace, employment type, and how recently jobs were posted.",
    experienceHelp:
      "Years in your career (optional). Example: Min 2 and Max 5 → LinkedIn entry/associate/mid-senior bands. Leave both blank for any level.",
    rolePlaceholder: "e.g. Node.js Backend Developer"
  },
  indeed: {
    experience: false,
    workMode: true,
    employmentType: false,
    datePosted: true,
    worldwideLocation: true,
    filterTitle: "Indeed filters",
    filterHint:
      "Date posted matches Indeed’s «Date posted» chip (fromage). Remote matches the «Remote» chip. Experience is not used on Indeed.",
    rolePlaceholder: "e.g. Nodejs Developer",
    workModeNote:
      "Remote uses Indeed’s remote filter; hybrid and on-site rely on location keywords."
  },
  naukri: {
    experience: true,
    workMode: true,
    employmentType: false,
    datePosted: true,
    worldwideLocation: false,
    filterTitle: "Naukri filters",
    filterHint:
      "Naukri is India-only. «Date posted» maps to jobAge. Use «Any time» to match open results like naukri.com; Last 24 hours often returns only a few jobs.",
    experienceHelp:
      "Min–max years required on the posting (Naukri experience filter). Leave blank for any.",
    rolePlaceholder: "e.g. Nodejs Developer"
  }
}

export type FindJobsFormValues = {
  platform: FindPlatform
  role: string
  location: string
  normalizedCountry: string
  expMin: string
  expMax: string
  workMode: string
  employmentType: string
  datePosted: string
  maxJobs: string
}

/** Build POST /job-scraping/search body (same rules as dashboard Find Jobs). */
export function buildScrapingSearchPayload(form: FindJobsFormValues): ScrapingSearchPayload {
  const platformUi = PLATFORM_UI[form.platform]
  const isNaukri = form.platform === "naukri"
  const countryForSearch = isNaukri ? "India" : form.normalizedCountry || undefined
  const role = form.role.trim()

  return {
    role,
    location: form.location.trim() || undefined,
    country: countryForSearch,
    experience_min_years:
      platformUi.experience && form.expMin !== "" ? parseInt(form.expMin, 10) : undefined,
    experience_max_years:
      platformUi.experience && form.expMax !== "" ? parseInt(form.expMax, 10) : undefined,
    work_mode: platformUi.workMode && form.workMode !== "any" ? form.workMode : undefined,
    employment_type:
      platformUi.employmentType && form.employmentType !== "any"
        ? form.employmentType
        : undefined,
    date_posted:
      platformUi.datePosted && form.datePosted !== "any" ? form.datePosted : undefined,
    sources: [form.platform],
    result_limit: Math.min(50, Math.max(1, parseInt(form.maxJobs, 10) || 15)),
    run_name: `${role} — ${form.platform} — ${countryForSearch || "any"}`
  }
}