import type { JobIntakePayload } from "~lib/types"

const STORAGE_KEY = "hirereach_saved_job_fingerprints" as const

type FingerprintMap = Record<string, { jobId: number; savedAt: string }>

/** Keys aligned with backend dedupe: trimmed source_url + lower(title|company). */
export function fingerprintKeys(job: JobIntakePayload): string[] {
  const keys: string[] = []
  const title = job.title?.trim().toLowerCase() ?? ""
  const company = job.company_name?.trim().toLowerCase() ?? ""
  if (title.length && company.length) {
    keys.push(`tc:${title}|${company}`)
  }
  const url = job.source_url?.trim()
  if (url) keys.push(`u:${url}`)
  return keys
}

export async function getSavedJobIdForKeys(keys: string[]): Promise<number | null> {
  if (!keys.length) return null
  const bag = await chrome.storage.local.get(STORAGE_KEY)
  const map = (bag[STORAGE_KEY] as FingerprintMap | undefined) ?? {}
  for (const k of keys) {
    const row = map[k]
    if (row?.jobId) return row.jobId
  }
  return null
}

export async function markKeysAsSaved(keys: string[], jobId: number): Promise<void> {
  if (!keys.length || !jobId) return
  const bag = await chrome.storage.local.get(STORAGE_KEY)
  const map: FingerprintMap = { ...((bag[STORAGE_KEY] as FingerprintMap | undefined) ?? {}) }
  const savedAt = new Date().toISOString()
  for (const k of keys) {
    map[k] = { jobId, savedAt }
  }
  await chrome.storage.local.set({ [STORAGE_KEY]: map })
}

/** Call on logout so another account is not affected by this user's fingerprints. */
export async function clearSavedFingerprints(): Promise<void> {
  await chrome.storage.local.remove(STORAGE_KEY)
}
