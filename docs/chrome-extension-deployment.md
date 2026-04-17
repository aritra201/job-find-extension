# Chrome Extension Deployment Guide

This guide explains how to run, build, package, and publish the HireReach extension as a Chrome extension.

## 1. What This Extension Does

The extension adds HireReach directly into the user's browser:

- capture job details from supported job boards
- save jobs into the HireReach dashboard
- fetch contact info for saved jobs
- autofill application forms from the user's active resume
- queue server-side job searches from the popup

At a high level the extension maps to these product flows:

- `Capture a job`
- `Find contacts`
- `Application form autofill`

Reference: [../../MD/appliaction-flow.md](/e:/PROJECTS/JOB-EXTANSION/MD/appliaction-flow.md:1)

## 2. Build-Time Environment Variables

Create `extension/.env` with:

```env
PLASMO_PUBLIC_API_BASE_URL=https://your-backend-domain/api/v1
PLASMO_PUBLIC_DASHBOARD_URL=https://your-dashboard-domain
PLASMO_PUBLIC_HIREREACH_LOGO_URL=https://your-public-logo-url
```

Notes:

- `PLASMO_PUBLIC_API_BASE_URL` is used by API requests from the popup.
- `PLASMO_PUBLIC_DASHBOARD_URL` is used for dashboard links and the session-bridge origin check.
- These are embedded into the extension bundle at build time, so changing them requires a rebuild.

## 3. Manifest And Permission Model

The extension is configured in [package.json](/e:/PROJECTS/JOB-EXTANSION/extension/package.json:1) and currently uses:

- permissions: `storage`, `tabs`, `activeTab`
- host permissions: `http://localhost:5050/*`, `https://*/*`

Why these exist:

- `storage`: save extension session tokens and saved-job fingerprints
- `tabs` and `activeTab`: query the active tab, message content scripts, open dashboard links
- `https://*/*`: inject extraction/autofill content scripts on live sites and supported job boards

Before Chrome Web Store submission, review whether you want to narrow host permissions further. Broad permissions can increase review scrutiny.

## 4. Local Development

Run the supporting app first.

Backend:

```bash
cd backend
npm run start:dev
```

Frontend dashboard:

```bash
cd frontend
npm run dev
```

Extension:

```bash
cd extension
npm run dev
```

Load the unpacked dev build from:

`extension/build/chrome-mv3-dev`

Chrome steps:

1. Open `chrome://extensions`
2. Enable `Developer mode`
3. Click `Load unpacked`
4. Select `extension/build/chrome-mv3-dev`

## 5. Production Build

Build the production extension bundle:

```bash
cd extension
npm run build
```

Output:

`extension/build/chrome-mv3-prod`

Optional packaged bundle:

```bash
cd extension
npm run package
```

## 6. Release Checklist

Before packaging for Chrome:

1. Set production values in `extension/.env`
2. Rebuild with `npm run build`
3. Open the production bundle locally and test login, extraction, save, contacts, autofill, and dashboard links
4. Confirm backend CORS allows requests from the extension context
5. Confirm the dashboard origin exactly matches `PLASMO_PUBLIC_DASHBOARD_URL`
6. Review manifest permissions and store listing copy

## 7. Functional Test Checklist

Smoke-test these scenarios before publishing:

1. Login from popup with a real HireReach account
2. Open the dashboard and confirm auth session sync works
3. Open a supported job page and verify extraction succeeds
4. Save the extracted job and confirm it appears in dashboard jobs
5. Click `Find contact info` and verify response handling
6. Open an application form and run autofill
7. Trigger `Find & Save Jobs` and verify the run is created in the backend

## 8. Architecture Notes

Key files:

- [popup.tsx](/e:/PROJECTS/JOB-EXTANSION/extension/popup.tsx:1)
- [contents/job-page.ts](/e:/PROJECTS/JOB-EXTANSION/extension/contents/job-page.ts:1)
- [contents/application-form.ts](/e:/PROJECTS/JOB-EXTANSION/extension/contents/application-form.ts:1)
- [lib/api.ts](/e:/PROJECTS/JOB-EXTANSION/extension/lib/api.ts:1)
- [lib/config.ts](/e:/PROJECTS/JOB-EXTANSION/extension/lib/config.ts:1)

How requests flow:

- popup UI calls the backend through `lib/api.ts`
- content scripts run on matching pages and answer messages from the popup
- dashboard session bridging happens in `contents/job-page.ts`
- autofill scans page fields locally, then asks the backend to map values from resume data

## 9. Packaging For Chrome Web Store

The Chrome Web Store upload should use the production output, not the dev build.

Typical steps:

1. Build production bundle
2. Zip the contents of `extension/build/chrome-mv3-prod`
3. Upload the zip in the Chrome Web Store developer dashboard
4. Complete listing, privacy, and permission disclosures
5. Submit for review

## 10. Known Deployment Sensitivities

- The dashboard session bridge only works when the actual dashboard origin matches `PLASMO_PUBLIC_DASHBOARD_URL`.
- API and dashboard URLs are compiled into the extension; changing environments needs a rebuild.
- The extension depends on backend endpoints for auth, job intake, contacts, search, and autofill, so backend deployment must be live before release testing.
- Broad `https://*/*` matching is operationally convenient but may need justification in store review.
