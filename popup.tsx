import { useCallback, useEffect, useState } from "react"

import {
  getMeRequest,
  intakeJobRequest,
  loginRequest,
  logoutRequest,
  findContactInfoRequest,
  captureCompanyContactsRequest,
  formAutofillMapRequest,
  startScrapingSearchRequest,
  fetchCountriesRequest,
  fetchCitiesRequest,
  type DiscoveredContact,
  type Country,
  type CityOption,
} from "~lib/api"
import {
  EXTRACT_COMPANY_MESSAGE_TYPE,
  type CompanyExtractResult
} from "~lib/extract-company"
import { requestFormAutofillApply, requestFormAutofillScan } from "~lib/form-autofill-tab"
import { DASHBOARD_URL } from "~lib/config"
import { EXTRACT_MESSAGE_TYPE, type ExtractResult } from "~lib/extract-job"
import {
  SESSION_BRIDGE_CLEAR,
  SESSION_BRIDGE_GET,
  SESSION_BRIDGE_SET,
  getDashboardOrigin
} from "~lib/session-bridge"
import {
  clearSavedFingerprints,
  fingerprintKeys,
  getSavedJobIdForKeys,
  markKeysAsSaved
} from "~lib/job-saved-storage"
import { clearSessionTokens, hasSessionTokens, setSessionTokens } from "~lib/storage-session"
import type { JobIntakePayload } from "~lib/types"

import "./popup.css"

type MeUser = {
  email?: string
  first_name?: string
  last_name?: string
}

type SessionBridgeResponse = {
  ok: boolean
  error?: string
  accessToken?: string
  refreshToken?: string
}

async function requestExtractCompanyFromActiveTab(): Promise<CompanyExtractResult> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.id) {
    return { ok: false, error: "No active tab." }
  }

  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tab.id!, { type: EXTRACT_COMPANY_MESSAGE_TYPE }, (response) => {
      if (chrome.runtime.lastError) {
        resolve({
          ok: false,
          error:
            "Could not read this page. Open a company or team page, refresh the tab, then try again."
        })
        return
      }
      if (!response || typeof response !== "object") {
        resolve({ ok: false, error: "Unexpected response from the page." })
        return
      }
      resolve(response as CompanyExtractResult)
    })
  })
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
  const [showPassword, setShowPassword] = useState(false)

  const [extracted, setExtracted] = useState<JobIntakePayload | null>(null)
  const [extractError, setExtractError] = useState("")
  const [extractLoading, setExtractLoading] = useState(false)

  const [saveMessage, setSaveMessage] = useState("")
  const [saveLoading, setSaveLoading] = useState(false)
  /** Known saved in this browser (storage) or after a successful intake in this session. */
  const [alreadySaved, setAlreadySaved] = useState(false)

  /** Job id of the saved job — needed to call contact discovery. */
  const [savedJobId, setSavedJobId] = useState<number | null>(null)
  const [contacts, setContacts] = useState<DiscoveredContact[] | null>(null)
  const [contactLoading, setContactLoading] = useState(false)
  const [contactError, setContactError] = useState("")

  const [captureJobIdInput, setCaptureJobIdInput] = useState("")
  const [companyCapBusy, setCompanyCapBusy] = useState(false)
  const [companyCapError, setCompanyCapError] = useState("")
  const [companyCapMessage, setCompanyCapMessage] = useState("")

  const [autofillBusy, setAutofillBusy] = useState(false)
  const [autofillMessage, setAutofillMessage] = useState("")
  const [autofillError, setAutofillError] = useState("")

  // ── Find Jobs (server-side scraping) ─────────────────────────────────────────
  type FindPlatform = "linkedin" | "indeed" | "naukri"
  const [findPlatform, setFindPlatform] = useState<FindPlatform>("linkedin")
  const [findRole, setFindRole] = useState("")
  const [findLocation, setFindLocation] = useState("")
  const [findExpMin, setFindExpMin] = useState("")
  const [findExpMax, setFindExpMax] = useState("")
  const [findWorkMode, setFindWorkMode] = useState("any")
  const [findDatePosted, setFindDatePosted] = useState("any")
  const [findMaxJobs, setFindMaxJobs] = useState("15")
  const [findLoading, setFindLoading] = useState(false)
  const [findMessage, setFindMessage] = useState("")
  const [findError, setFindError] = useState("")
  const [countries, setCountries] = useState<Country[]>([])
  const [findCountry, setFindCountry] = useState("")
  const [cities, setCities] = useState<CityOption[]>([])

  const isIndiaCountry = findCountry === "India"

  async function getDashboardTabs() {
    const origin = getDashboardOrigin()
    if (!origin) return []
    const pattern = `${origin}/*`
    return chrome.tabs.query({ url: [pattern] })
  }

  async function sendSessionBridgeMessageToTab(
    tabId: number,
    message: { type: string; accessToken?: string; refreshToken?: string }
  ): Promise<SessionBridgeResponse | null> {
    return new Promise((resolve) => {
      chrome.tabs.sendMessage(tabId, message, (response) => {
        if (chrome.runtime.lastError) {
          resolve(null)
          return
        }
        resolve((response || null) as SessionBridgeResponse | null)
      })
    })
  }

  async function pullSessionFromFrontendTabs(): Promise<boolean> {
    const tabs = await getDashboardTabs()
    for (const tab of tabs) {
      if (!tab.id) continue
      const response = await sendSessionBridgeMessageToTab(tab.id, {
        type: SESSION_BRIDGE_GET
      })
      if (
        response?.ok &&
        response.accessToken &&
        response.refreshToken
      ) {
        await setSessionTokens(response.accessToken, response.refreshToken)
        return true
      }
    }
    return false
  }

  async function pushSessionToFrontendTabs(accessToken: string, refreshToken: string) {
    const tabs = await getDashboardTabs()
    await Promise.all(
      tabs
        .filter((tab) => Boolean(tab.id))
        .map((tab) =>
          sendSessionBridgeMessageToTab(tab.id!, {
            type: SESSION_BRIDGE_SET,
            accessToken,
            refreshToken
          })
        )
    )
  }

  async function clearSessionInFrontendTabs() {
    const tabs = await getDashboardTabs()
    await Promise.all(
      tabs
        .filter((tab) => Boolean(tab.id))
        .map((tab) =>
          sendSessionBridgeMessageToTab(tab.id!, {
            type: SESSION_BRIDGE_CLEAR
          })
        )
    )
  }

  /** Map browser IANA timezone → country name matching the countries API. */
  function detectCountryFromTimezone(): string {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    const map: Record<string, string> = {
      "Asia/Kolkata": "India", "Asia/Calcutta": "India",
      "America/New_York": "United States", "America/Chicago": "United States",
      "America/Los_Angeles": "United States", "America/Denver": "United States",
      "America/Phoenix": "United States", "America/Anchorage": "United States",
      "America/Toronto": "Canada", "America/Vancouver": "Canada",
      "Europe/London": "United Kingdom",
      "Europe/Paris": "France", "Europe/Berlin": "Germany",
      "Europe/Amsterdam": "Netherlands", "Europe/Stockholm": "Sweden",
      "Europe/Zurich": "Switzerland", "Europe/Warsaw": "Poland",
      "Europe/Madrid": "Spain", "Europe/Rome": "Italy",
      "Asia/Dubai": "United Arab Emirates", "Asia/Riyadh": "Saudi Arabia",
      "Asia/Kuwait": "Kuwait", "Asia/Muscat": "Oman",
      "Asia/Singapore": "Singapore", "Asia/Tokyo": "Japan",
      "Asia/Shanghai": "China", "Asia/Hong_Kong": "Hong Kong",
      "Asia/Seoul": "South Korea", "Asia/Bangkok": "Thailand",
      "Asia/Karachi": "Pakistan", "Asia/Dhaka": "Bangladesh",
      "Asia/Colombo": "Sri Lanka", "Asia/Kathmandu": "Nepal",
      "Australia/Sydney": "Australia", "Australia/Melbourne": "Australia",
      "Pacific/Auckland": "New Zealand",
      "Africa/Cairo": "Egypt", "Africa/Lagos": "Nigeria",
      "America/Sao_Paulo": "Brazil", "America/Argentina/Buenos_Aires": "Argentina",
      "America/Mexico_City": "Mexico",
      "Europe/Moscow": "Russia", "Europe/Istanbul": "Turkey",
    }
    return map[tz] ?? "India"
  }

  async function loadCountries() {
    try {
      const res = await fetchCountriesRequest()
      const list = res.data ?? []
      setCountries(list)
      const detected = detectCountryFromTimezone()
      // find exact match, fall back to first country named "India"
      const match = list.find((c) => c.name === detected)
        ?? list.find((c) => c.name === "India")
      if (match) setFindCountry(match.name)
      else if (list.length) setFindCountry(list[0].name)
    } catch {
      // non-critical — country filter just stays empty
    }
  }

  const bootstrap = useCallback(async () => {
    setAuthBusy(true)
    try {
      const hasLocalSession = await hasSessionTokens()
      if (!hasLocalSession) {
        await pullSessionFromFrontendTabs()
      }

      if (!(await hasSessionTokens())) {
        setUser(null)
        return
      }

      const res = await getMeRequest()
      setUser((res.data as MeUser) || null)
      loadCountries()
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

  /** City suggestions from API — only fetched when country is India. */
  useEffect(() => {
    if (findCountry !== "India" || !user) return
    let cancelled = false
    void (async () => {
      try {
        const res = await fetchCitiesRequest()
        if (!cancelled) setCities(res.data ?? [])
      } catch {
        if (!cancelled) setCities([])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [findCountry, user])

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
      await pushSessionToFrontendTabs(accessToken, refreshToken)
      setUser(u || null)
      setPassword("")
      setShowPassword(false)
      loadCountries()
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Login failed")
    } finally {
      setLoginLoading(false)
    }
  }

  async function handleLogout() {
    await logoutRequest()
    await clearSessionTokens()
    await clearSessionInFrontendTabs()
    await clearSavedFingerprints()
    setUser(null)
    setExtracted(null)
    setSaveMessage("")
    setAlreadySaved(false)
    setSavedJobId(null)
    setContacts(null)
    setContactError("")
    setAutofillMessage("")
    setAutofillError("")
    setFindMessage("")
    setFindError("")
  }

  async function handleFindJobs(e: React.FormEvent) {
    e.preventDefault()
    if (!findRole.trim()) return
    setFindLoading(true)
    setFindMessage("")
    setFindError("")
    try {
      const res = await startScrapingSearchRequest({
        role: findRole.trim(),
        location: findLocation.trim() || undefined,
        country: findCountry || undefined,
        experience_min_years: findExpMin !== "" ? parseInt(findExpMin, 10) : undefined,
        experience_max_years: findExpMax !== "" ? parseInt(findExpMax, 10) : undefined,
        work_mode: findWorkMode !== "any" ? findWorkMode : undefined,
        date_posted: findDatePosted !== "any" ? findDatePosted : undefined,
        sources: [findPlatform],
        result_limit: Math.min(50, Math.max(1, parseInt(findMaxJobs, 10) || 15)),
        run_name: `${findRole.trim()} — ${findPlatform} — ${findCountry || "any"}`
      })
      setFindMessage(
        `Search queued (run #${res.data?.id ?? "?"}). Jobs will appear in your dashboard in a few minutes.`
      )
    } catch (err) {
      setFindError(err instanceof Error ? err.message : "Search failed")
    } finally {
      setFindLoading(false)
    }
  }

  async function handleAutofillFromResume() {
    setAutofillBusy(true)
    setAutofillError("")
    setAutofillMessage("")
    try {
      const scan = await requestFormAutofillScan()
      if (scan.ok === false) {
        throw new Error(scan.error)
      }
      if (!scan.fields.length) {
        throw new Error("No fillable fields on this page. Open an application form and try again.")
      }
      const mapRes = await formAutofillMapRequest(scan.fields)
      const fills = mapRes.data?.fills ?? []
      if (!fills.length) {
        setAutofillMessage(
          "No confident matches — ensure your active resume is parsed in the dashboard, then retry."
        )
        return
      }
      const applied = await requestFormAutofillApply(fills)
      if (applied.ok === false) {
        throw new Error(applied.error)
      }
      setAutofillMessage(
        `Filled ${applied.applied} field(s). Review everything before you submit.`
      )
    } catch (err) {
      setAutofillError(err instanceof Error ? err.message : "Autofill failed")
    } finally {
      setAutofillBusy(false)
    }
  }

  useEffect(() => {
    if (savedJobId != null) {
      setCaptureJobIdInput(String(savedJobId))
    }
  }, [savedJobId])

  async function handleCaptureCompanyPage() {
    setCompanyCapBusy(true)
    setCompanyCapError("")
    setCompanyCapMessage("")
    try {
      const ext = await requestExtractCompanyFromActiveTab()
      if (!ext.ok) {
        setCompanyCapError(ext.error)
        return
      }
      const jobIdTrim = captureJobIdInput.trim()
      const job_id =
        jobIdTrim && /^\d+$/.test(jobIdTrim) ? Number.parseInt(jobIdTrim, 10) : undefined
      const res = await captureCompanyContactsRequest({
        source: ext.source,
        job_id,
        company_name: ext.company_name,
        company_domain: ext.company_domain,
        page_url: ext.page_url,
        contacts: ext.contacts,
        raw_text: ext.raw_text
      })
      const n = res.data?.contacts?.length ?? 0
      setCompanyCapMessage(
        n
          ? `Saved ${n} contact(s).${res.data?.queued ? " Background processing queued." : ""}`
          : "Saved."
      )
    } catch (err) {
      setCompanyCapError(err instanceof Error ? err.message : "Capture failed")
    } finally {
      setCompanyCapBusy(false)
    }
  }

  async function handleFindContacts() {
    if (!savedJobId) return
    setContactLoading(true)
    setContactError("")
    setContacts(null)
    try {
      const res = await findContactInfoRequest(savedJobId)
      setContacts(res.data?.contacts ?? [])
    } catch (err) {
      setContactError(err instanceof Error ? err.message : "Could not find contacts")
    } finally {
      setContactLoading(false)
    }
  }

  async function handleExtract() {
    setExtractLoading(true)
    setExtractError("")
    setSaveMessage("")
    setExtracted(null)
    setAlreadySaved(false)
    try {
      const result = await requestExtractFromActiveTab()
      if (result.ok === false) {
        setExtractError(result.error)
        return
      }
      setExtracted(result.job)
    } finally {
      setExtractLoading(false)
    }
  }

  useEffect(() => {
    if (!extracted) {
      setAlreadySaved(false)
      setSavedJobId(null)
      setContacts(null)
      setContactError("")
      return
    }
    let cancelled = false
    const keys = fingerprintKeys(extracted)
    void getSavedJobIdForKeys(keys).then((id) => {
      if (!cancelled && id != null) {
        setAlreadySaved(true)
        setSavedJobId(id)
        setSaveMessage(
          "This job is already in your HireReach dashboard. Open Jobs to view it."
        )
      }
    })
    return () => {
      cancelled = true
    }
  }, [extracted])

  async function handleSave() {
    if (!extracted) return
    if (alreadySaved) {
      setSaveMessage(
        "This job is already in your HireReach dashboard. Open Jobs to view it."
      )
      return
    }
    setSaveLoading(true)
    setSaveMessage("")
    try {
      const res = await intakeJobRequest(extracted)
      const data = res.data
      const jobId = typeof data?.id === "number" ? data.id : null
      if (jobId != null) {
        await markKeysAsSaved(fingerprintKeys(extracted), jobId)
        setSavedJobId(jobId)
      }
      setAlreadySaved(true)
      if (data?.already_existed) {
        setSaveMessage(
          "This job is already in your HireReach dashboard. Open Jobs to view it."
        )
      } else {
        setSaveMessage("Job saved to your HireReach dashboard.")
      }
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
              <div className="password-wrap">
                <input
                  autoComplete="current-password"
                  name="password"
                  onChange={(ev) => setPassword(ev.target.value)}
                  required
                  type={showPassword ? "text" : "password"}
                  value={password}
                />
                <button
                  className="password-toggle-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  type="button"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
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
            <button
              className="primary-btn action-btn"
              disabled={saveLoading || alreadySaved}
              onClick={handleSave}
              type="button"
            >
              {saveLoading ? "Saving..." : alreadySaved ? "Already saved" : "Save to HireReach"}
            </button>
            {saveMessage ? (
              <p
                className={
                  saveMessage.toLowerCase().includes("fail") ||
                  saveMessage.toLowerCase().includes("error")
                    ? "error-text"
                    : "success-text"
                }
              >
                {saveMessage}
              </p>
            ) : null}

            {savedJobId ? (
              <>
                <button
                  className="ghost-btn action-btn"
                  disabled={contactLoading}
                  onClick={handleFindContacts}
                  type="button"
                >
                  {contactLoading
                    ? "Searching contacts..."
                    : contacts !== null
                      ? "Refresh contact info"
                      : "Find contact info"}
                </button>

                {contactError ? <p className="error-text">{contactError}</p> : null}

                {contacts !== null ? (
                  contacts.length === 0 ? (
                    <p className="muted contact-empty">
                      No contact information found in this job posting.
                    </p>
                  ) : (
                    <ul className="contact-list">
                      {contacts.map((c) => (
                        <li key={c.id} className="contact-card">
                          <div className="contact-card-name">
                            {c.name ?? <span className="muted">Unknown name</span>}
                            {c.role ? <span className="contact-role">{c.role}</span> : null}
                          </div>
                          {c.email ? (
                            <a
                              className="contact-link"
                              href={`mailto:${c.email}`}
                              rel="noreferrer"
                              target="_blank"
                            >
                              ✉ {c.email}
                            </a>
                          ) : null}
                          {c.phone ? (
                            <a
                              className="contact-link"
                              href={`tel:${c.phone}`}
                              rel="noreferrer"
                              target="_blank"
                            >
                              📞 {c.phone}
                            </a>
                          ) : null}
                          {c.linkedin_url ? (
                            <a
                              className="contact-link"
                              href={c.linkedin_url}
                              rel="noreferrer"
                              target="_blank"
                            >
                              in LinkedIn
                            </a>
                          ) : null}
                          {c.source_hint ? (
                            <p className="muted contact-hint">{c.source_hint}</p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )
                ) : null}
              </>
            ) : null}
          </>
        ) : null}

        <div className="autofill-panel">
          <p className="muted autofill-hint">
            <strong>Company contacts</strong> — on a company site or LinkedIn company page, saves
            visible mailto, LinkedIn profile (/in/), and tel links to your dashboard.
          </p>
          <label className="find-label" htmlFor="cc-job-id">
            Optional job ID (links capture to a saved job)
          </label>
          <input
            className="scraping-input"
            id="cc-job-id"
            inputMode="numeric"
            onChange={(ev) => setCaptureJobIdInput(ev.target.value)}
            placeholder="e.g. 64 — use the id from Jobs in the dashboard"
            type="text"
            value={captureJobIdInput}
          />
          <button
            className="ghost-btn action-btn"
            disabled={companyCapBusy}
            onClick={() => void handleCaptureCompanyPage()}
            type="button"
          >
            {companyCapBusy ? "Saving…" : "Capture company page"}
          </button>
          {companyCapError ? <p className="error-text">{companyCapError}</p> : null}
          {companyCapMessage ? <p className="success-text">{companyCapMessage}</p> : null}
        </div>

        <div className="autofill-panel find-jobs-panel">
          <p className="muted autofill-hint"><strong>Find &amp; Save Jobs</strong> — the backend searches the platform and saves matches to your dashboard.</p>
          <form className="scraping-form" onSubmit={handleFindJobs}>
            <div className="find-platform-row">
              {(["linkedin", "indeed", "naukri"] as const).map((p) => (
                <button
                  className={`platform-chip${findPlatform === p ? " active" : ""}`}
                  disabled={findLoading}
                  key={p}
                  onClick={() => setFindPlatform(p)}
                  type="button"
                >
                  {p === "linkedin" ? "LinkedIn" : p === "indeed" ? "Indeed" : "Naukri"}
                </button>
              ))}
            </div>
            <input
              className="scraping-input"
              disabled={findLoading}
              onChange={(ev) => setFindRole(ev.target.value)}
              placeholder="Role  (e.g. Node.js Backend Developer)"
              required
              type="text"
              value={findRole}
            />
            <div className="find-row">
              <label className="find-label" htmlFor="find-country">Country</label>
              <select
                className="scraping-input"
                disabled={findLoading}
                id="find-country"
                onChange={(ev) => setFindCountry(ev.target.value)}
                value={findCountry}
              >
                <option value="">Any country (no filter)</option>
                {countries.map((c) => (
                  <option key={c.id} value={c.name}>{c.name}</option>
                ))}
              </select>
              <p className="muted find-country-hint">
                Defaults to India from your timezone; choose &quot;Any country&quot; to omit country from the request.
              </p>
            </div>
            <div className="find-row">
              <label className="find-label" htmlFor="find-location">
                City / state {isIndiaCountry ? "(search or type)" : "(manual)"}
              </label>
              {isIndiaCountry ? (
                <>
                  <input
                    autoComplete="off"
                    className="scraping-input"
                    disabled={findLoading}
                    id="find-location"
                    list="hirereach-cities-datalist"
                    onChange={(ev) => setFindLocation(ev.target.value)}
                    placeholder="Search list or type any city, state…"
                    type="text"
                    value={findLocation}
                  />
                  <datalist id="hirereach-cities-datalist">
                    {cities.map((c) => (
                      <option key={c.id} value={c.name} />
                    ))}
                  </datalist>
                  <p className="muted find-country-hint">
                    Suggestions load from your API for India. You can still enter text not in the list.
                  </p>
                </>
              ) : (
                <>
                  <input
                    className="scraping-input"
                    disabled={findLoading}
                    id="find-location"
                    onChange={(ev) => setFindLocation(ev.target.value)}
                    placeholder={
                      findCountry
                        ? "City / state (enter manually)"
                        : "City / state (optional, manual)"
                    }
                    type="text"
                    value={findLocation}
                  />
                  <p className="muted find-country-hint">
                    City list is only available when country is India. Enter location manually here.
                  </p>
                </>
              )}
            </div>
            <div className="find-exp-row">
              <input
                className="scraping-input"
                disabled={findLoading}
                inputMode="numeric"
                min={0} max={20}
                onChange={(ev) => setFindExpMin(ev.target.value)}
                placeholder="Min yrs"
                type="number"
                value={findExpMin}
              />
              <span className="muted">–</span>
              <input
                className="scraping-input"
                disabled={findLoading}
                inputMode="numeric"
                min={0} max={20}
                onChange={(ev) => setFindExpMax(ev.target.value)}
                placeholder="Max yrs"
                type="number"
                value={findExpMax}
              />
            </div>
            <div className="find-row">
              <label className="find-label" htmlFor="find-mode">Work mode</label>
              <select
                className="scraping-input"
                disabled={findLoading}
                id="find-mode"
                onChange={(ev) => setFindWorkMode(ev.target.value)}
                value={findWorkMode}
              >
                <option value="any">Any</option>
                <option value="remote">Remote</option>
                <option value="hybrid">Hybrid</option>
                <option value="onsite">On-site</option>
              </select>
            </div>
            <div className="find-row">
              <label className="find-label" htmlFor="find-date">Date posted</label>
              <select
                className="scraping-input"
                disabled={findLoading}
                id="find-date"
                onChange={(ev) => setFindDatePosted(ev.target.value)}
                value={findDatePosted}
              >
                <option value="any">Any time</option>
                <option value="24h">Last 24 hours</option>
                <option value="3d">Last 3 days</option>
                <option value="7d">Last 7 days</option>
                <option value="30d">Last 30 days</option>
              </select>
            </div>
            <div className="find-row">
              <label className="find-label" htmlFor="find-max">Max jobs</label>
              <input
                className="scraping-input"
                disabled={findLoading}
                id="find-max"
                inputMode="numeric"
                min={1} max={50}
                onChange={(ev) => setFindMaxJobs(ev.target.value)}
                type="number"
                value={findMaxJobs}
              />
            </div>
            <button
              className="primary-btn action-btn"
              disabled={findLoading || !findRole.trim()}
              type="submit"
            >
              {findLoading ? "Queuing…" : "Find & Save Jobs"}
            </button>
          </form>
          {findError ? <p className="error-text">{findError}</p> : null}
          {findMessage ? <p className="success-text">{findMessage}</p> : null}
        </div>

        <div className="autofill-panel">
          <p className="muted autofill-hint">
            On an application form: match your dashboard resume to visible fields and fill them on this tab (beta).
          </p>
          <button
            className="ghost-btn action-btn"
            disabled={autofillBusy}
            onClick={handleAutofillFromResume}
            type="button"
          >
            {autofillBusy ? "Working…" : "Autofill application from resume"}
          </button>
          {autofillError ? <p className="error-text">{autofillError}</p> : null}
          {autofillMessage ? <p className="success-text">{autofillMessage}</p> : null}
        </div>

        <div className="links-row links-row-bottom">
          <a href={`${DASHBOARD_URL}/app/company-contacts`} rel="noreferrer" target="_blank">
            Company contacts
          </a>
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
