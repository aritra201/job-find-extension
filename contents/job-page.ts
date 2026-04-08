import type { PlasmoCSConfig } from "plasmo"

import { retryJobStructureRequest } from "~lib/api"
import {
  EXTRACT_COMPANY_MESSAGE_TYPE,
  extractCompanyFromPage
} from "~lib/extract-company"
import { EXTRACT_MESSAGE_TYPE, extractJobFromPage } from "~lib/extract-job"
import {
  ACCESS_TOKEN_KEY,
  REFRESH_TOKEN_KEY,
  SESSION_BRIDGE_CLEAR,
  SESSION_BRIDGE_GET,
  SESSION_BRIDGE_SET,
  getDashboardOrigin,
  type SessionBridgeMessage,
  type SessionBridgeSetMessage
} from "~lib/session-bridge"

/**
 * Match ALL http/https pages so the listener is always present regardless of URL path depth.
 * The script does zero work unless the popup explicitly sends HIREREACH_EXTRACT_JOB,
 * so there is no meaningful performance cost on non-job pages.
 */
export const config: PlasmoCSConfig = {
  matches: ["http://*/*", "https://*/*"],
  run_at: "document_idle"
}

/**
 * Sent from the popup (or other extension pages) via `tabs.sendMessage` while this
 * content script is injected on the active tab — same effect as dashboard manual process.
 */
export const RETRY_JOB_STRUCTURE_MESSAGE_TYPE = "HIREREACH_RETRY_JOB_STRUCTURE" as const

type RetryStructureMessage = {
  type: typeof RETRY_JOB_STRUCTURE_MESSAGE_TYPE
  jobId: number
}

function isDashboardPage(): boolean {
  const origin = getDashboardOrigin()
  return Boolean(origin && window.location.origin === origin)
}

function readLocalSessionTokens() {
  return {
    accessToken: window.localStorage.getItem(ACCESS_TOKEN_KEY) || "",
    refreshToken: window.localStorage.getItem(REFRESH_TOKEN_KEY) || ""
  }
}

async function syncDashboardSessionToExtensionStorage() {
  if (!isDashboardPage()) return
  const { accessToken, refreshToken } = readLocalSessionTokens()

  if (accessToken && refreshToken) {
    await chrome.storage.local.set({
      [ACCESS_TOKEN_KEY]: accessToken,
      [REFRESH_TOKEN_KEY]: refreshToken
    })
    return
  }

  await chrome.storage.local.remove([ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY])
}

if (isDashboardPage()) {
  void syncDashboardSessionToExtensionStorage()
  setInterval(() => {
    void syncDashboardSessionToExtensionStorage()
  }, 1500)
}

chrome.runtime.onMessage.addListener(
  (
    message: SessionBridgeMessage | { type?: string } | RetryStructureMessage,
    _sender,
    sendResponse
  ) => {
  if (message?.type === RETRY_JOB_STRUCTURE_MESSAGE_TYPE) {
    const jobId =
      typeof (message as RetryStructureMessage).jobId === "number"
        ? (message as RetryStructureMessage).jobId
        : null
    if (jobId == null) {
      sendResponse({ ok: false as const, error: "jobId (number) is required" })
      return true
    }
    void retryJobStructureRequest(jobId)
      .then(() => {
        sendResponse({ ok: true as const })
      })
      .catch((e: unknown) => {
        sendResponse({
          ok: false as const,
          error: e instanceof Error ? e.message : String(e)
        })
      })
    return true
  }

  if (message?.type === EXTRACT_MESSAGE_TYPE) {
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
  }

  if (message?.type === EXTRACT_COMPANY_MESSAGE_TYPE) {
    try {
      const result = extractCompanyFromPage()
      sendResponse(result)
    } catch (e) {
      sendResponse({
        ok: false,
        error: e instanceof Error ? e.message : "Company extraction failed"
      })
    }
    return true
  }

  if (message?.type === SESSION_BRIDGE_GET) {
    if (!isDashboardPage()) {
      sendResponse({ ok: false, error: "Not on dashboard origin" })
      return true
    }
    const { accessToken, refreshToken } = readLocalSessionTokens()
    sendResponse({ ok: true, accessToken, refreshToken })
    return true
  }

  if (message?.type === SESSION_BRIDGE_SET) {
    if (!isDashboardPage()) {
      sendResponse({ ok: false, error: "Not on dashboard origin" })
      return true
    }
    const setMsg = message as SessionBridgeSetMessage
    window.localStorage.setItem(ACCESS_TOKEN_KEY, setMsg.accessToken)
    window.localStorage.setItem(REFRESH_TOKEN_KEY, setMsg.refreshToken)
    sendResponse({ ok: true })
    window.setTimeout(() => {
      window.location.reload()
    }, 30)
    return true
  }

  if (message?.type === SESSION_BRIDGE_CLEAR) {
    if (!isDashboardPage()) {
      sendResponse({ ok: false, error: "Not on dashboard origin" })
      return true
    }
    window.localStorage.removeItem(ACCESS_TOKEN_KEY)
    window.localStorage.removeItem(REFRESH_TOKEN_KEY)
    sendResponse({ ok: true })
    window.setTimeout(() => {
      window.location.reload()
    }, 30)
    return true
  }

  return undefined
}
)

export {}
