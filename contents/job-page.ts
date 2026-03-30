import type { PlasmoCSConfig } from "plasmo"

import { EXTRACT_MESSAGE_TYPE, extractJobFromPage } from "~lib/extract-job"

/**
 * Match ALL http/https pages so the listener is always present regardless of URL path depth.
 * The script does zero work unless the popup explicitly sends HIREREACH_EXTRACT_JOB,
 * so there is no meaningful performance cost on non-job pages.
 */
export const config: PlasmoCSConfig = {
  matches: ["http://*/*", "https://*/*"],
  run_at: "document_idle"
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== EXTRACT_MESSAGE_TYPE) return undefined
  try {
    const result = extractJobFromPage()
    sendResponse(result)
  } catch (e) {
    sendResponse({
      ok: false,
      error: e instanceof Error ? e.message : "Extraction failed"
    })
  }
  return true
})

export {}
