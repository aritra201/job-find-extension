import { useCallback, useEffect, useState } from "react"

import {
  getMeRequest,
  intakeJobRequest,
  loginRequest,
  logoutRequest,
  findContactInfoRequest,
  formAutofillMapRequest,
  startScrapingSearchRequest,
  fetchCountriesRequest,
  fetchCitiesRequest,
  type DiscoveredContact,
  type Country,
  type CityOption,
} from "~lib/api"
import { requestFormAutofillApply, requestFormAutofillScan } from "~lib/form-autofill-tab"
import { HIREREACH_LOGO_URL } from "~lib/branding"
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
import { detectCountryFromTimezone } from "~lib/detect-country-from-timezone"
import {
  DATE_POSTED_DEFAULT_BY_PLATFORM,
  FIND_PLATFORMS,
  PLATFORM_UI,
  buildScrapingSearchPayload,
  datePostedOptions,
  type FindPlatform
} from "~lib/find-jobs-filters"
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

function PopupBrandBar() {
  return (
    <div className="brand-row">
      <img
        alt="HireReach logo"
        className="brand-logo"
        decoding="async"
        src={HIREREACH_LOGO_URL}
      />
      <p className="eyebrow">HireReach</p>
    </div>
  )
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

  const [autofillBusy, setAutofillBusy] = useState(false)
  const [autofillMessage, setAutofillMessage] = useState("")
  const [autofillError, setAutofillError] = useState("")

  // ── Find Jobs (server-side scraping) — aligned with dashboard FindJobsPage ──
  const [findPlatform, setFindPlatform] = useState<FindPlatform>("linkedin")
  const [findRole, setFindRole] = useState("")
  const [findLocation, setFindLocation] = useState("")
  const [findExpMin, setFindExpMin] = useState("")
  const [findExpMax, setFindExpMax] = useState("")
  const [findWorkMode, setFindWorkMode] = useState("any")
  const [findEmploymentType, setFindEmploymentType] = useState("any")
  const [findDatePosted, setFindDatePosted] = useState(
    DATE_POSTED_DEFAULT_BY_PLATFORM.linkedin
  )
  const [findMaxJobs, setFindMaxJobs] = useState("15")
  const [findLoading, setFindLoading] = useState(false)
  const [findMessage, setFindMessage] = useState("")
  const [findError, setFindError] = useState("")
  const [countries, setCountries] = useState<Country[]>([])
  const [findCountry, setFindCountry] = useState("")
  const [cities, setCities] = useState<CityOption[]>([])
  const trimmedFindCountry = findCountry.trim()
  const matchedCountry = trimmedFindCountry
    ? countries.find((country) => country.name.toLowerCase() === trimmedFindCountry.toLowerCase())
    : undefined
  const normalizedFindCountry = matchedCountry?.name ?? trimmedFindCountry
  const hasExactCountryMatch = Boolean(matchedCountry)

  const isIndiaCountry = normalizedFindCountry === "India"
  const isNaukri = findPlatform === "naukri"
  const platformUi = PLATFORM_UI[findPlatform]

  function selectFindPlatform(id: FindPlatform) {
    setFindPlatform(id)
    setFindDatePosted(DATE_POSTED_DEFAULT_BY_PLATFORM[id] ?? "any")
    if (id !== "linkedin") {
      setFindEmploymentType("any")
    }
    if (id === "naukri") {
      setFindCountry((prev) => (prev.trim() ? prev : "India"))
    }
  }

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

  /** City suggestions — India list (Naukri or country = India), same as dashboard. */
  useEffect(() => {
    if ((!isNaukri && normalizedFindCountry !== "India") || !user) return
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
  }, [isNaukri, normalizedFindCountry, user])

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
      const payload = buildScrapingSearchPayload({
        platform: findPlatform,
        role: findRole,
        location: findLocation,
        normalizedCountry: normalizedFindCountry,
        expMin: findExpMin,
        expMax: findExpMax,
        workMode: findWorkMode,
        employmentType: findEmploymentType,
        datePosted: findDatePosted,
        maxJobs: findMaxJobs
      })
      const res = await startScrapingSearchRequest(payload)
      setFindMessage(
        `Search queued (run #${res.data?.id ?? "?"}). New jobs appear under Jobs in a few minutes (structuring uses your active API key).`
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
          <PopupBrandBar />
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
            <PopupBrandBar />
            <p className="popup-context-label">Extension</p>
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
          <PopupBrandBar />
          <p className="popup-context-label">Extension</p>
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

        <div className="autofill-panel find-jobs-panel">
          <p className="muted autofill-hint">
            <strong>Find &amp; Save Jobs</strong> — same filters and API as the dashboard Find Your Jobs page.
          </p>
          <form className="scraping-form" onSubmit={handleFindJobs}>
            <div className="find-platform-row">
              {FIND_PLATFORMS.map((p) => (
                <button
                  className={`platform-chip${findPlatform === p.id ? " active" : ""}`}
                  disabled={findLoading}
                  key={p.id}
                  onClick={() => selectFindPlatform(p.id)}
                  type="button"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="find-row">
              <label className="find-label" htmlFor="find-role">
                Role
              </label>
              <input
                className="scraping-input"
                disabled={findLoading}
                id="find-role"
                onChange={(ev) => setFindRole(ev.target.value)}
                placeholder={platformUi.rolePlaceholder}
                required
                type="text"
                value={findRole}
              />
            </div>

            <p className="find-section-label">{isNaukri ? "Location (India)" : "Location"}</p>

            {platformUi.worldwideLocation ? (
              <div className="find-row">
                <label className="find-label" htmlFor="find-country">
                  Country
                </label>
                <input
                  autoComplete="off"
                  className="scraping-input"
                  disabled={findLoading}
                  id="find-country"
                  list="hirereach-countries-datalist"
                  onChange={(ev) => setFindCountry(ev.target.value)}
                  placeholder="Search list or leave blank for any country"
                  type="text"
                  value={findCountry}
                />
                <datalist id="hirereach-countries-datalist">
                  {countries.map((c) => (
                    <option key={c.id} value={c.name} />
                  ))}
                </datalist>
                {findCountry.trim() && !hasExactCountryMatch ? (
                  <p className="muted find-country-hint">
                    Pick a suggested country or clear for worldwide search.
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="muted find-country-hint">
                Naukri searches use <strong>India</strong> only.
              </p>
            )}

            <div className="find-row">
              <label className="find-label" htmlFor="find-location">
                City / state{" "}
                {isNaukri || isIndiaCountry ? "(India list)" : "(optional)"}
              </label>
              {isNaukri || isIndiaCountry ? (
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
                </>
              ) : (
                <input
                  className="scraping-input"
                  disabled={findLoading}
                  id="find-location"
                  onChange={(ev) => setFindLocation(ev.target.value)}
                  placeholder="City / state (optional)"
                  type="text"
                  value={findLocation}
                />
              )}
            </div>

            <p className="find-section-label">{platformUi.filterTitle}</p>
            {platformUi.filterHint ? (
              <p className="muted find-filter-hint">{platformUi.filterHint}</p>
            ) : null}

            {platformUi.experience ? (
              <div className="find-row">
                <span className="find-label">
                  {findPlatform === "linkedin"
                    ? "Experience (years → level)"
                    : "Experience (years)"}
                </span>
                <div className="find-exp-row">
                  <input
                    aria-label="Minimum years"
                    className="scraping-input"
                    disabled={findLoading}
                    inputMode="numeric"
                    max={20}
                    min={0}
                    onChange={(ev) => setFindExpMin(ev.target.value)}
                    placeholder="Min"
                    type="number"
                    value={findExpMin}
                  />
                  <span className="muted">to</span>
                  <input
                    aria-label="Maximum years"
                    className="scraping-input"
                    disabled={findLoading}
                    inputMode="numeric"
                    max={20}
                    min={0}
                    onChange={(ev) => setFindExpMax(ev.target.value)}
                    placeholder="Max"
                    type="number"
                    value={findExpMax}
                  />
                </div>
                {platformUi.experienceHelp ? (
                  <p className="muted find-country-hint">{platformUi.experienceHelp}</p>
                ) : null}
              </div>
            ) : null}

            {platformUi.workMode ? (
              <div className="find-row">
                <label className="find-label" htmlFor="find-mode">
                  Work mode
                </label>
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
                {platformUi.workModeNote ? (
                  <p className="muted find-country-hint">{platformUi.workModeNote}</p>
                ) : null}
              </div>
            ) : null}

            {platformUi.employmentType ? (
              <div className="find-row">
                <label className="find-label" htmlFor="find-employment">
                  Employment type
                </label>
                <select
                  className="scraping-input"
                  disabled={findLoading}
                  id="find-employment"
                  onChange={(ev) => setFindEmploymentType(ev.target.value)}
                  value={findEmploymentType}
                >
                  <option value="any">Any</option>
                  <option value="full-time">Full-time</option>
                  <option value="part-time">Part-time</option>
                  <option value="contract">Contract</option>
                  <option value="temporary">Temporary</option>
                  <option value="internship">Internship</option>
                  <option value="volunteer">Volunteer</option>
                </select>
              </div>
            ) : null}

            {platformUi.datePosted ? (
              <div className="find-row">
                <label className="find-label" htmlFor="find-date">
                  Date posted
                </label>
                <select
                  className="scraping-input"
                  disabled={findLoading}
                  id="find-date"
                  onChange={(ev) => setFindDatePosted(ev.target.value)}
                  value={findDatePosted}
                >
                  {datePostedOptions(findPlatform).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="find-row">
              <label className="find-label" htmlFor="find-max">
                Max jobs (1–30)
              </label>
              <input
                className="scraping-input"
                disabled={findLoading}
                id="find-max"
                inputMode="numeric"
                max={30}
                min={1}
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
