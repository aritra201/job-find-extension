import { useCallback, useEffect, useState } from "react"

import { getMeRequest, intakeJobRequest, loginRequest, logoutRequest } from "~lib/api"
import { DASHBOARD_URL } from "~lib/config"
import { EXTRACT_MESSAGE_TYPE, type ExtractResult } from "~lib/extract-job"
import { clearSessionTokens, hasSessionTokens, setSessionTokens } from "~lib/storage-session"
import type { JobIntakePayload } from "~lib/types"

import "./popup.css"

type MeUser = {
  email?: string
  first_name?: string
  last_name?: string
}

async function requestExtractFromActiveTab(): Promise<ExtractResult> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.id) {
    return { ok: false, error: "No active tab." }
  }

  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tab.id!, { type: EXTRACT_MESSAGE_TYPE }, (response) => {
      if (chrome.runtime.lastError) {
        resolve({
          ok: false,
          error:
            "Could not read this page. Open a job posting on LinkedIn, Indeed, Glassdoor, Greenhouse, Lever, or Workday, then refresh the tab and try again."
        })
        return
      }
      if (!response || typeof response !== "object") {
        resolve({ ok: false, error: "Unexpected response from the page." })
        return
      }
      resolve(response as ExtractResult)
    })
  })
}

function IndexPopup() {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [user, setUser] = useState<MeUser | null>(null)
  const [authBusy, setAuthBusy] = useState(true)
  const [loginError, setLoginError] = useState("")
  const [loginLoading, setLoginLoading] = useState(false)

  const [extracted, setExtracted] = useState<JobIntakePayload | null>(null)
  const [extractError, setExtractError] = useState("")
  const [extractLoading, setExtractLoading] = useState(false)

  const [saveMessage, setSaveMessage] = useState("")
  const [saveLoading, setSaveLoading] = useState(false)

  const bootstrap = useCallback(async () => {
    setAuthBusy(true)
    try {
      if (!(await hasSessionTokens())) {
        setUser(null)
        return
      }
      const res = await getMeRequest()
      setUser((res.data as MeUser) || null)
    } catch {
      await clearSessionTokens()
      setUser(null)
    } finally {
      setAuthBusy(false)
    }
  }, [])

  useEffect(() => {
    bootstrap()
  }, [bootstrap])

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault()
    setLoginLoading(true)
    setLoginError("")
    try {
      const res = await loginRequest(email.trim(), password)
      const accessToken = res?.data?.accessToken
      const refreshToken = res?.data?.refreshToken
      const u = res?.data?.user as MeUser | undefined
      if (!accessToken || !refreshToken) throw new Error("Missing auth token response")
      await setSessionTokens(accessToken, refreshToken)
      setUser(u || null)
      setPassword("")
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Login failed")
    } finally {
      setLoginLoading(false)
    }
  }

  async function handleLogout() {
    await logoutRequest()
    await clearSessionTokens()
    setUser(null)
    setExtracted(null)
    setSaveMessage("")
  }

  async function handleExtract() {
    setExtractLoading(true)
    setExtractError("")
    setSaveMessage("")
    setExtracted(null)
    try {
      const result = await requestExtractFromActiveTab()
      if (!result.ok) {
        setExtractError(result.error)
        return
      }
      setExtracted(result.job)
    } finally {
      setExtractLoading(false)
    }
  }

  async function handleSave() {
    if (!extracted) return
    setSaveLoading(true)
    setSaveMessage("")
    try {
      await intakeJobRequest(extracted)
      setSaveMessage("Job saved to your HireReach dashboard.")
    } catch (err) {
      setSaveMessage(err instanceof Error ? err.message : "Save failed")
    } finally {
      setSaveLoading(false)
    }
  }

  if (authBusy) {
    return (
      <div className="popup-root">
        <div className="popup-card">
          <p className="muted">Loading...</p>
        </div>
      </div>
    )
  }

  if (!user) {
    return (
      <div className="popup-root">
        <div className="popup-card">
          <header className="popup-header">
            <p className="eyebrow">HireReach Extension</p>
            <h1>Sign in to save jobs</h1>
            <p className="muted">Same account as your dashboard. Tokens stay in this browser.</p>
          </header>

          <form className="form-grid" onSubmit={handleLogin}>
            <label>
              Email
              <input
                autoComplete="email"
                name="email"
                onChange={(ev) => setEmail(ev.target.value)}
                required
                type="email"
                value={email}
              />
            </label>
            <label>
              Password
              <input
                autoComplete="current-password"
                name="password"
                onChange={(ev) => setPassword(ev.target.value)}
                required
                type="password"
                value={password}
              />
            </label>
            {loginError ? <p className="error-text">{loginError}</p> : null}
            <button className="primary-btn action-btn" disabled={loginLoading} type="submit">
              {loginLoading ? "Signing in..." : "Login"}
            </button>
          </form>

          <div className="links-row">
            <a href={DASHBOARD_URL} rel="noreferrer" target="_blank">
              Open dashboard
            </a>
            <a href={`${DASHBOARD_URL}/signup`} rel="noreferrer" target="_blank">
              Create account
            </a>
          </div>
        </div>
      </div>
    )
  }

  const displayName =
    [user.first_name, user.last_name].filter(Boolean).join(" ") || user.email || "Account"

  return (
    <div className="popup-root">
      <div className="popup-card">
        <header className="popup-header">
          <p className="eyebrow">HireReach Extension</p>
          <h1>{displayName}</h1>
          <p className="muted">Extract the job on the active tab, then save it to your dashboard.</p>
        </header>

        <button className="primary-btn action-btn" disabled={extractLoading} onClick={handleExtract} type="button">
          {extractLoading ? "Reading page..." : "Extract job from this page"}
        </button>

        {extractError ? <p className="error-text">{extractError}</p> : null}

        {extracted ? (
          <>
            <dl className="job-preview">
              <dt>Title</dt>
              <dd>{extracted.title}</dd>
              <dt>Company</dt>
              <dd>{extracted.company_name}</dd>
              {extracted.location ? (
                <>
                  <dt>Location</dt>
                  <dd>{extracted.location}</dd>
                </>
              ) : null}
              <dt>Source</dt>
              <dd>{extracted.source_platform}</dd>
              <dt>Description</dt>
              <dd className="desc-snippet">{extracted.description}</dd>
            </dl>
            <button className="primary-btn action-btn" disabled={saveLoading} onClick={handleSave} type="button">
              {saveLoading ? "Saving..." : "Save to HireReach"}
            </button>
            {saveMessage ? (
              <p className={saveMessage.includes("saved") ? "success-text" : "error-text"}>
                {saveMessage}
              </p>
            ) : null}
          </>
        ) : null}

        <div className="links-row links-row-bottom">
          <a href={`${DASHBOARD_URL}/app/jobs`} rel="noreferrer" target="_blank">
            View saved jobs
          </a>
          <button className="ghost-btn" onClick={handleLogout} type="button">
            Log out
          </button>
        </div>
      </div>
    </div>
  )
}

export default IndexPopup
