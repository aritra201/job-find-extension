import type { JobIntakePayload, JobSourcePlatform } from "~lib/types"

const WS = /\s+/g

function clean(s: string | null | undefined): string {
  return (s || "").replace(WS, " ").trim()
}

function textFromEl(el: Element | null | undefined): string {
  if (!el) return ""
  // Prefer `innerText` to avoid capturing <script>/<style> contents.
  const anyEl = el as unknown as { innerText?: string; textContent?: string | null }
  return clean(anyEl.innerText ?? anyEl.textContent ?? "")
}

function pickText(root: ParentNode, selectors: string[]): string {
  for (const sel of selectors) {
    const el = root.querySelector(sel)
    const t = textFromEl(el)
    if (t.length > 1) return t
  }
  return ""
}

function inferCompanyFromDocumentTitle(title: string): string {
  const raw = clean(title)
  if (!raw) return ""

  const patterns = [
    /\bat\s+(.+?)(?:\s*\||\s*-\s*Glassdoor|$)/i,
    /\bat\s+(.+?)(?:\s*-\s*Wellfound|$)/i,
    /^(.+?)\s*-\s*.+?\s+Job\b/i
  ]

  for (const pattern of patterns) {
    const match = raw.match(pattern)
    const company = clean(match?.[1] || "")
    if (company.length > 1 && !/glassdoor/i.test(company)) return company
  }

  return ""
}

function isWellfoundBrand(s: string): boolean {
  const t = clean(s).toLowerCase()
  return !t || t === "wellfound" || t.includes("wellfound.com") || t.includes("wellfound")
}

function extractWellFound(): Partial<JobIntakePayload> {
  const fromLd = parseJsonLdJobPosting()
  if (fromLd?.title && fromLd.description && fromLd.description.length > 40) {
    return {
      title: fromLd.title,
      company_name: fromLd.company_name || fromLd.title,
      location: fromLd.location,
      ...(fromLd.salary ? { salary: fromLd.salary } : {}),
      ...(fromLd.employment_type ? { employment_type: fromLd.employment_type } : {}),
      description: fromLd.description
    }
  }

  const ogTitle = metaContent("og:title")

  // Job page: title often includes "… at Company"
  const rawTitle =
    pickText(document, ["h1"]) || clean(document.title.replace(/\s*[-|].*$/, ""))
  const title = clean(rawTitle.replace(/\s+at\s+.+$/i, ""))

  // Company can appear in the h1 itself ("… at Fieldguide") or nearby links.
  const companyFromH1 = clean((rawTitle.match(/\bat\s+(.+?)\s*$/i)?.[1] || ""))
  const companyFromTitle = inferCompanyFromDocumentTitle(document.title) || inferCompanyFromDocumentTitle(ogTitle)
  const companyFromLinks = pickText(document, [
    'a[href^="/company/"]',
    'a[href*="/company/"]',
    '[data-testid*="company"]',
    '[class*="company"] a',
    '[class*="Company"] a'
  ])

  const companyCandidate = companyFromH1 || companyFromLinks || companyFromTitle
  const company_name = isWellfoundBrand(companyCandidate)
    ? // fallback: company pages often have the company name as the first h1
      pickText(document, ["h1"]) || companyFromTitle || companyCandidate
    : companyCandidate

  const description =
    pickText(document, [
      '[data-testid*="jobDescription"]',
      '[class*="jobDescription"]',
      '[class*="job-description"]',
      '[class*="description"]',
      "article",
      "main"
    ]) || textFromEl(document.querySelector("main"))

  return {
    title: title || rawTitle,
    company_name,
    description
  }
}

/** LinkedIn skill chips / match UI (selectors change often; best-effort). */
function extractLinkedInSkillChips(root: ParentNode): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const add = (text: string) => {
    const t = clean(text)
    if (t.length < 2 || t.length > 150) return
    const k = t.toLowerCase()
    if (seen.has(k)) return
    seen.add(k)
    out.push(t)
  }
  const selectors = [
    ".job-details-how-you-match__skills-item",
    "a.job-details-how-you-match__skills-item",
    ".job-details-skill-match-status-list button",
    "[data-test-job-skills] li",
    ".jobs-unified-top-card__job-insight li"
  ]
  for (const sel of selectors) {
    root.querySelectorAll(sel).forEach((el) => add(el.textContent || ""))
  }
  return out.slice(0, 200)
}

function metaContent(name: string): string {
  const el = document.querySelector(`meta[name="${name}"], meta[property="${name}"]`)
  return clean(el?.getAttribute("content") || "")
}

function canonicalUrl(): string {
  const link = document.querySelector('link[rel="canonical"]')
  const href = clean(link?.getAttribute("href") || "")
  const og = metaContent("og:url")
  return href || og || ""
}

function formatSalaryFromJsonLd(baseSalary: unknown): string {
  if (!baseSalary || typeof baseSalary !== "object") return ""
  const bs = baseSalary as Record<string, unknown>
  const currency = clean(String(bs.currency || ""))
  const value = bs.value as Record<string, unknown> | number | string | undefined

  let min: string = ""
  let max: string = ""
  let val: string = ""
  let unitText: string = ""

  if (value && typeof value === "object") {
    const v = value as Record<string, unknown>
    unitText = clean(String(v.unitText || v.unit || ""))
    if (v.minValue != null) min = clean(String(v.minValue))
    if (v.maxValue != null) max = clean(String(v.maxValue))
    if (v.value != null) val = clean(String(v.value))
  } else if (typeof value === "number" || typeof value === "string") {
    val = clean(String(value))
  }

  const range = min && max ? `${min}-${max}` : min || max || val
  if (!range) return ""
  const unit = unitText ? ` ${unitText}` : ""
  const cur = currency ? `${currency} ` : ""
  return clean(`${cur}${range}${unit}`)
}

/** Many boards (LinkedIn, Indeed, Glassdoor, ATS) embed schema.org JobPosting. */
function parseJsonLdJobPosting(): Partial<JobIntakePayload> | null {
  const scripts = document.querySelectorAll('script[type="application/ld+json"]')
  for (const script of scripts) {
    let data: unknown
    try {
      data = JSON.parse(script.textContent || "")
    } catch {
      continue
    }
    const candidates: unknown[] = Array.isArray(data) ? data : [data]
    for (const raw of candidates) {
      const node = raw as Record<string, unknown>
      const types = node["@type"]
      const typeList = Array.isArray(types) ? types : types ? [types] : []
      const isJob =
        typeList.some((t) => t === "JobPosting") || node["@type"] === "JobPosting"
      if (!isJob) continue

      const title = clean(String(node.title || node.name || ""))
      const hiring = node.hiringOrganization as Record<string, unknown> | undefined
      const company_name = clean(
        String(
          hiring?.name ||
            (typeof hiring === "object" && hiring && "name" in hiring
              ? (hiring as { name?: string }).name
              : "") ||
            ""
        )
      )
      let description = clean(String(node.description || ""))
      if (description && description.length > 400_000) {
        description = description.slice(0, 500000)
      }

      const salary = formatSalaryFromJsonLd(node.baseSalary)

      const employment_type = clean(
        String(
          node.employmentType ||
            (Array.isArray(node.employmentType) ? node.employmentType[0] : "") ||
            ""
        )
      )

      let location: string | undefined
      const jl = node.jobLocation as Record<string, unknown> | unknown
      if (jl && typeof jl === "object") {
        const addr = (jl as { address?: Record<string, string> }).address
        if (addr && typeof addr === "object") {
          location = clean(
            [
              addr.addressLocality,
              addr.addressRegion,
              addr.addressCountry
            ]
              .filter(Boolean)
              .join(", ")
          )
        } else {
          location = clean(String((jl as { name?: string }).name || ""))
        }
      }

      if (title.length > 1 && (company_name.length > 1 || description.length > 80)) {
        return {
          title,
          company_name: company_name || title,
          location: location || undefined,
          ...(salary ? { salary } : {}),
          ...(employment_type ? { employment_type } : {}),
          description
        }
      }
    }
  }
  return null
}

function detectPlatform(host: string): JobSourcePlatform {
  const h = host.toLowerCase()
  if (h.includes("linkedin.com")) return "linkedin"
  if (h.includes("indeed.")) return "indeed"
  if (h.includes("glassdoor.")) return "glassdoor"
  if (h.includes("naukri.com")) return "naukri"
  if (h.includes("apna.co")) return "apna"
  // Wellfound (formerly AngelList)
  if (h.includes("wellfound.com") || h.includes("angel.co")) return "well_found"
  return "career_page"
}

function extractNaukri(): Partial<JobIntakePayload> {
  const fromLd = parseJsonLdJobPosting()

  const title =
    pickText(document, [
      "h1",
      '[class*="jd-header-title"]',
      '[class*="styles_jd-header-title"]',
      '[data-testid*="job-title"]'
    ]) || clean(document.title.replace(/\s*[-|].*$/, ""))

  const company =
    pickText(document, [
      'a[title][href*="company"]',
      '[class*="company-name"] a',
      '[class*="companyName"] a',
      '[class*="jd-header-comp-name"]',
      '[data-testid*="company"]'
    ]) || metaContent("og:site_name")

  const location = pickText(document, [
    '[class*="loc"]',
    '[class*="location"]',
    '[data-testid*="location"]'
  ])

  const salary =
    pickText(document, [
      '[class*="salary"]',
      '[class*="sal"]',
      '[data-testid*="salary"]',
      'span[title*="Lacs"]',
      'span[title*="Lakh"]'
    ]) || ""

  const descEl =
    document.querySelector('[class*="job-desc"]') ||
    document.querySelector('[class*="jobDescription"]') ||
    document.querySelector('[class*="dang-inner-html"]') ||
    document.querySelector("section") ||
    document.querySelector("main")
  const description = textFromEl(descEl)

  const merged: Partial<JobIntakePayload> = {
    title,
    company_name: company,
    location,
    ...(salary ? { salary } : {}),
    description
  }

  if (fromLd) {
    if (!merged.title && fromLd.title) merged.title = fromLd.title
    if ((!merged.company_name || merged.company_name.length < 2) && fromLd.company_name) {
      merged.company_name = fromLd.company_name
    }
    if ((!merged.description || merged.description.length < 40) && fromLd.description) {
      merged.description = fromLd.description
    }
    if (!merged.location && fromLd.location) merged.location = fromLd.location
    if (!merged.salary && fromLd.salary) merged.salary = fromLd.salary
    if (!merged.employment_type && fromLd.employment_type) {
      merged.employment_type = fromLd.employment_type
    }
  }

  return merged
}

function extractLinkedIn(): Partial<JobIntakePayload> {
  const fromLd = parseJsonLdJobPosting()
  if (fromLd?.title && fromLd.description && fromLd.description.length > 40) {
    const dr =
      document.querySelector(
        ".jobs-search__job-details, .scaffold-layout__detail, [class*='jobs-details'], main"
      ) || document
    const skillChips = extractLinkedInSkillChips(dr as ParentNode)
    return {
      title: fromLd.title,
      company_name: fromLd.company_name || fromLd.title,
      location: fromLd.location,
      description: fromLd.description,
      ...(skillChips.length ? { skills: skillChips } : {})
    }
  }

  const detailRoot =
    document.querySelector(
      ".jobs-search__job-details, .scaffold-layout__detail, [class*='jobs-details'], main"
    ) || document

  const title = pickText(detailRoot as Document, [
    ".jobs-unified-top-card__job-title",
    ".job-details-jobs-unified-top-card__job-title",
    ".jobs-details-top-card__title-text",
    "[class*='jobs-unified-top-card__job-title']",
    "[class*='job-details-jobs-unified-top-card__job-title']",
    "h1.t-24",
    "h1[data-test-job-card-title]",
    ".job-details-jobs-unified-top-card h1",
    "h1"
  ])

  const company = pickText(detailRoot as Document, [
    ".job-details-jobs-unified-top-card__company-name a",
    ".job-details-jobs-unified-top-card__company-name",
    ".jobs-unified-top-card__company-name a",
    ".jobs-unified-top-card__company-name",
    "a.topcard__org-name-link",
    "[class*='jobs-unified-top-card__company-name'] a",
    "[class*='job-details-jobs-unified-top-card__company-name']"
  ])

  const location = pickText(detailRoot as Document, [
    ".job-details-jobs-unified-top-card__primary-description-container",
    ".job-details-jobs-unified-top-card__bullet",
    ".jobs-unified-top-card__bullet",
    "[class*='primary-description']"
  ])

  let description = pickText(detailRoot as Document, [
    ".jobs-description-content__text",
    ".jobs-description__content",
    ".jobs-box__html-content",
    "[class*='jobs-description-content']",
    "[class*='jobs-description']",
    "#job-details ~ * .mt4",
    "article.jobs-description"
  ])

  if (description.length < 80) {
    const descEl =
      detailRoot.querySelector(".jobs-description-content__text") ||
      detailRoot.querySelector("[class*='jobs-description-content']") ||
      detailRoot.querySelector("#job-details") ||
      document.querySelector(".jobs-description-content__text")
    description = clean(descEl?.textContent || "")
  }

  const skillChips = extractLinkedInSkillChips(detailRoot as ParentNode)

  const merged: Partial<JobIntakePayload> = {
    title,
    company_name: company,
    location,
    description,
    ...(skillChips.length ? { skills: skillChips } : {})
  }

  if (fromLd) {
    if (!merged.title && fromLd.title) merged.title = fromLd.title
    if ((!merged.company_name || merged.company_name.length < 2) && fromLd.company_name) {
      merged.company_name = fromLd.company_name
    }
    if ((!merged.description || merged.description.length < 40) && fromLd.description) {
      merged.description = fromLd.description
    }
    if (!merged.location && fromLd.location) merged.location = fromLd.location
  }

  return merged
}

function extractIndeed(): Partial<JobIntakePayload> {
  const title = pickText(document, [
    'h1[data-testid="jobsearch-JobInfoHeader-title"]',
    ".jobsearch-JobInfoHeader-title",
    "h1"
  ])

  const company = pickText(document, [
    '[data-testid="inlineHeader-companyName"]',
    'a[data-testid="inlineHeader-companyName"]',
    ".jobsearch-InlineCompanyRating a"
  ])

  const location = pickText(document, [
    '[data-testid="inlineHeader-companyLocation"]',
    ".jobsearch-JobInfoHeader-subtitle > div:last-child"
  ])

  const descEl = document.querySelector("#jobDescriptionText, div#jobDescriptionText")
  const description = clean(descEl?.textContent || "")

  return { title, company_name: company, location, description }
}

function extractGlassdoor(): Partial<JobIntakePayload> {
  const fromLd = parseJsonLdJobPosting()
  if (fromLd?.title && fromLd.description && fromLd.description.length > 40) {
    return {
      title: fromLd.title,
      company_name: fromLd.company_name || fromLd.title,
      location: fromLd.location,
      description: fromLd.description
    }
  }

  const title = pickText(document, [
    '[data-test="job-title"]',
    "h1[data-test='job-title']",
    '[data-test="jobTitle"]',
    "h1"
  ])

  const company = pickText(document, [
    '[data-test="employer-name"]',
    '[data-test="employerName"]',
    '[data-test="company-name"]',
    '[data-test="companyName"]',
    '[data-testid="company-name"]',
    '[data-testid="companyName"]',
    "div.employerName",
    ".employerName",
    "a[data-test='employer-name']",
    "a[href*='/Overview/']",
    "a[href*='Working-at-']",
    "[class*='EmployerProfile'] a",
    "[class*='companyName']",
    "[class*='employerName']"
  ])

  const titleEl = document.querySelector(
    '[data-test="job-title"], h1[data-test="job-title"], [data-test="jobTitle"], h1'
  )

  // Glassdoor frequently places company in text directly above the job title.
  let companyFromNearbyTitle = ""
  if (titleEl) {
    let prev: Element | null = titleEl.previousElementSibling
    while (prev) {
      const text = clean(prev.textContent || "")
      if (
        text.length > 1 &&
        text.length < 120 &&
        text !== title &&
        !/\b(job|easy apply|ratings?)\b/i.test(text)
      ) {
        companyFromNearbyTitle = text
        break
      }
      prev = prev.previousElementSibling
    }
  }

  const location = pickText(document, [
    '[data-test="location"]',
    '[data-test="job-location"]'
  ])

  const descEl = document.querySelector(
    '[data-test="jobDescriptionText"], #JobDescriptionContainer, [class*="JobDescription"], [class*="jobDescription"]'
  )
  const description = clean(descEl?.textContent || "")

  const companyFromTitle = inferCompanyFromDocumentTitle(document.title)

  const merged = {
    title,
    company_name: company || companyFromNearbyTitle || companyFromTitle,
    location,
    description
  }
  if (fromLd) {
    if (!merged.title && fromLd.title) merged.title = fromLd.title
    if ((!merged.company_name || merged.company_name.length < 2) && fromLd.company_name) {
      merged.company_name = fromLd.company_name
    }
    if ((!merged.description || merged.description.length < 40) && fromLd.description) {
      merged.description = fromLd.description
    }
    if (!merged.location && fromLd.location) merged.location = fromLd.location
  }
  return merged
}

function extractCareerPage(host: string): Partial<JobIntakePayload> {
  const fromLd = parseJsonLdJobPosting()
  if (fromLd?.title && fromLd.description && fromLd.description.length > 40) {
    return {
      title: fromLd.title,
      company_name: fromLd.company_name || fromLd.title,
      location: fromLd.location,
      description: fromLd.description
    }
  }

  const title =
    pickText(document, ['h1', '[class*="job-title"]', '[class*="JobTitle"]']) ||
    clean(document.title.replace(/\s*[-|].*$/, ""))

  const company =
    metaContent("og:site_name") ||
    metaContent("og:title") ||
    pickText(document, ['[class*="company"]', 'a[class*="company"]', ".company-name"])

  const description =
    pickText(document, [
      '[class*="job-description"]',
      '[class*="JobDescription"]',
      '[class*="description"]',
      '[id*="description"]',
      "article",
      "main"
    ]) || textFromEl(document.querySelector("main"))

  const out = {
    title,
    company_name: company || host.replace(/^www\./, ""),
    description
  }

  if (fromLd) {
    if (!out.title && fromLd.title) out.title = fromLd.title
    if ((!out.company_name || out.company_name.length < 2) && fromLd.company_name) {
      out.company_name = fromLd.company_name
    }
    if ((!out.description || out.description.length < 40) && fromLd.description) {
      out.description = fromLd.description
    }
  }

  return out
}

export type ExtractResult =
  | { ok: true; job: JobIntakePayload }
  | { ok: false; error: string }

export function extractJobFromPage(): ExtractResult {
  const url = window.location.href
  const host = window.location.hostname
  const platform = detectPlatform(host)

  let partial: Partial<JobIntakePayload> = {}

  if (platform === "linkedin") partial = extractLinkedIn()
  else if (platform === "indeed") partial = extractIndeed()
  else if (platform === "glassdoor") partial = extractGlassdoor()
  else if (platform === "naukri") partial = extractNaukri()
  else if (platform === "well_found") partial = extractWellFound()
  else partial = extractCareerPage(host)

  const title = clean(partial.title)
  const company_name = clean(partial.company_name)
  const description = clean(partial.description)
  const location = partial.location ? clean(partial.location) : undefined

  if (!title || title.length < 2) {
    return {
      ok: false,
      error: `No job title found on this page (platform detected: ${platform}). Make sure you are on a specific job posting, not a search results list.`
    }
  }
  if (!company_name || company_name.length < 2) {
    return {
      ok: false,
      error: `Found title "${title}" but no company name. Try scrolling so the full job card is visible, then extract again.`
    }
  }
  if (!description || description.length < 40) {
    return {
      ok: false,
      error: `Found "${title}" at ${company_name} but the description is empty or too short. Scroll until the full job description is visible, then extract again.`
    }
  }

  const preferredUrl =
    platform === "naukri"
      ? canonicalUrl() || url
      : url

  const job: JobIntakePayload = {
    title: title.slice(0, 500),
    company_name: company_name.slice(0, 500),
    location: location?.slice(0, 500),
    source_platform: platform,
    source_url: preferredUrl,
    description: description.slice(0, 500000),
    ...(partial.salary ? { salary: clean(String(partial.salary)).slice(0, 255) } : {}),
    ...(partial.employment_type
      ? { employment_type: clean(String(partial.employment_type)).slice(0, 100) }
      : {}),
    ...(partial.skills?.length
      ? {
          skills: partial.skills
            .slice(0, 200)
            .map((s) => s.slice(0, 150))
        }
      : {}),
    extracted_metadata: {
      hostname: host,
      pathname: window.location.pathname,
      canonical_url: canonicalUrl() || undefined,
      extracted_at: new Date().toISOString()
    }
  }

  return { ok: true, job }
}

export const EXTRACT_MESSAGE_TYPE = "HIREREACH_EXTRACT_JOB" as const
