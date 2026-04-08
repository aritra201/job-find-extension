export const EXTRACT_COMPANY_MESSAGE_TYPE = "HIREREACH_EXTRACT_COMPANY" as const

export type CompanyCaptureContactDraft = {
  full_name?: string | null
  job_title?: string | null
  linkedin_url?: string | null
  email?: string | null
  phone?: string | null
}

export type CompanyExtractOk = {
  ok: true
  source: "company_website" | "linkedin_company" | "extension_other"
  page_url: string
  company_name: string
  company_domain: string | null
  contacts: CompanyCaptureContactDraft[]
  raw_text: string
}

export type CompanyExtractResult = CompanyExtractOk | { ok: false; error: string }

function normalizeEmailFromMailto(href: string): string | null {
  const raw = href.replace(/^mailto:/i, "").split("?")[0]?.trim()
  if (!raw) return null
  return raw.toLowerCase()
}

function cleanPhoneFromTel(href: string): string | null {
  const raw = href.replace(/^tel:/i, "").split("?")[0]?.trim()
  return raw || null
}

function normalizeLinkedInProfile(url: string): string | null {
  try {
    const u = new URL(url.trim(), window.location.href)
    if (!u.hostname.toLowerCase().includes("linkedin.com")) return null
    if (!u.pathname.toLowerCase().includes("/in/")) return null
    const path = u.pathname.replace(/\/$/, "")
    return `https://www.linkedin.com${path}`
  } catch {
    return null
  }
}

function detectSource(hostname: string, pathname: string): CompanyExtractOk["source"] {
  const h = hostname.toLowerCase()
  const p = pathname.toLowerCase()
  if (h.includes("linkedin.com") && p.includes("/company/")) return "linkedin_company"
  if (h.includes("linkedin.com")) return "extension_other"
  return "company_website"
}

function guessCompanyName(hostname: string): string {
  const og = document.querySelector('meta[property="og:site_name"]')?.getAttribute("content")
  if (og?.trim()) return og.trim()
  const title = document.title?.trim() || ""
  if (title) {
    const part = title.split(/\s*[|\-–]\s*/)[0]?.trim()
    if (part) return part
  }
  return hostname.replace(/^www\./i, "") || "Unknown company"
}

function contactKey(c: CompanyCaptureContactDraft): string | null {
  const e = (c.email || "").trim().toLowerCase()
  if (e) return `e:${e}`
  const li = c.linkedin_url?.trim()
  if (li) return `li:${li}`
  const ph = (c.phone || "").trim()
  const n = (c.full_name || "").trim().toLowerCase()
  if (ph && n) return `p:${ph}:${n}`
  if (ph) return `p:${ph}`
  if (n) return `n:${n}`
  return null
}

function mergeContact(
  into: CompanyCaptureContactDraft,
  next: CompanyCaptureContactDraft
): void {
  if (!into.full_name?.trim() && next.full_name?.trim()) into.full_name = next.full_name
  if (!into.job_title?.trim() && next.job_title?.trim()) into.job_title = next.job_title
  if (!into.email?.trim() && next.email?.trim()) into.email = next.email
  if (!into.phone?.trim() && next.phone?.trim()) into.phone = next.phone
  if (!into.linkedin_url?.trim() && next.linkedin_url?.trim()) into.linkedin_url = next.linkedin_url
}

/**
 * Heuristic extraction: mailto:, tel:, and LinkedIn /in/ links on the visible DOM.
 */
export function extractCompanyFromPage(): CompanyExtractResult {
  const page_url = window.location.href
  const hostname = window.location.hostname
  const pathname = window.location.pathname
  const company_name = guessCompanyName(hostname)
  const company_domain = hostname.replace(/^www\./i, "") || null
  const source = detectSource(hostname, pathname)

  const map = new Map<string, CompanyCaptureContactDraft>()

  document.querySelectorAll('a[href^="mailto:"]').forEach((el) => {
    const a = el as HTMLAnchorElement
    const email = normalizeEmailFromMailto(a.getAttribute("href") || "")
    if (!email) return
    const name = a.textContent?.replace(/\s+/g, " ").trim() || null
    const row: CompanyCaptureContactDraft = {
      full_name: name,
      email,
      job_title: null,
      linkedin_url: null,
      phone: null
    }
    const k = contactKey(row)
    if (!k) return
    const prev = map.get(k)
    if (prev) mergeContact(prev, row)
    else map.set(k, row)
  })

  document.querySelectorAll('a[href*="linkedin.com"]').forEach((el) => {
    const a = el as HTMLAnchorElement
    const href = a.getAttribute("href") || ""
    const normalized = normalizeLinkedInProfile(href)
    if (!normalized) return
    const name = a.textContent?.replace(/\s+/g, " ").trim() || null
    const row: CompanyCaptureContactDraft = {
      full_name: name,
      email: null,
      job_title: null,
      linkedin_url: normalized,
      phone: null
    }
    const k = contactKey(row)
    if (!k) return
    const prev = map.get(k)
    if (prev) mergeContact(prev, row)
    else map.set(k, row)
  })

  document.querySelectorAll('a[href^="tel:"]').forEach((el) => {
    const a = el as HTMLAnchorElement
    const phone = cleanPhoneFromTel(a.getAttribute("href") || "")
    if (!phone) return
    const name = a.textContent?.replace(/\s+/g, " ").trim() || null
    const row: CompanyCaptureContactDraft = {
      full_name: name,
      email: null,
      job_title: null,
      linkedin_url: null,
      phone
    }
    const k = contactKey(row)
    if (!k) return
    const prev = map.get(k)
    if (prev) mergeContact(prev, row)
    else map.set(k, row)
  })

  const contacts = [...map.values()].filter(
    (c) =>
      (c.full_name && c.full_name.trim()) ||
      (c.email && c.email.trim()) ||
      (c.linkedin_url && c.linkedin_url.trim()) ||
      (c.phone && c.phone.trim())
  )

  if (!contacts.length) {
    return {
      ok: false,
      error:
        "No mailto links, LinkedIn profile links (/in/), or tel: links found on this page. Open a team, contact, or people page and try again."
    }
  }

  const raw_text = (document.body?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 12_000)

  return {
    ok: true,
    source,
    page_url,
    company_name,
    company_domain,
    contacts,
    raw_text
  }
}
