# HireReach Chrome Extension

This folder contains the HireReach browser extension built with Plasmo and React.

The extension works with the existing HireReach backend and dashboard. It lets a signed-in user:

- extract job details from supported job pages and save them to the dashboard
- find contact info for a saved job
- autofill application forms from the user's active parsed resume
- start server-side job searches that save matches into the dashboard
- share auth state with the dashboard when both are open in the same browser

## Related Docs

- [Chrome extension deployment guide](./docs/chrome-extension-deployment.md)
- [Application flow reference](../MD/appliaction-flow.md)

## Tech Stack

- Plasmo
- React
- TypeScript
- Chrome Manifest V3

## Local Configuration

Create `extension/.env` from `extension/.env.example`.

```env
PLASMO_PUBLIC_API_BASE_URL=http://localhost:5050/api/v1
PLASMO_PUBLIC_DASHBOARD_URL=http://localhost:5173
PLASMO_PUBLIC_HIREREACH_LOGO_URL=https://hirereach-resumes.s3.us-east-2.amazonaws.com/images/hire-reach-logo.jpg
```

These values are read at build time from:

- [lib/config.ts](/e:/PROJECTS/JOB-EXTANSION/extension/lib/config.ts:1)
- [lib/branding.ts](/e:/PROJECTS/JOB-EXTANSION/extension/lib/branding.ts:1)

## Start The Full App Locally

From the repo root, start the backend and dashboard in separate terminals:

```bash
cd backend
npm run start:dev
```

```bash
cd frontend
npm run dev
```

Then start the extension:

```bash
cd extension
npm run dev
```

Default local URLs used by the extension:

- backend API: `http://localhost:5050/api/v1`
- dashboard: `http://localhost:5173`

## Load In Chrome

After `npm run dev`, load the unpacked extension from:

`extension/build/chrome-mv3-dev`

Steps:

1. Open `chrome://extensions`
2. Turn on `Developer mode`
3. Click `Load unpacked`
4. Select `extension/build/chrome-mv3-dev`

If you change code, Plasmo rebuilds the bundle. Reload the extension in Chrome after meaningful changes.

## Production Build

Build the production bundle:

```bash
cd extension
npm run build
```

This outputs the Chrome MV3 production files in:

`extension/build/chrome-mv3-prod`

To prepare a distributable zip:

```bash
cd extension
npm run package
```

## Current Backend Endpoints Used

The extension currently talks to these backend routes:

- `POST /auth/login`
- `POST /auth/refresh`
- `GET /auth/me`
- `POST /auth/logout`
- `POST /jobs/intake`
- `POST /jobs/:id/retry-structure`
- `POST /contacts/discover/:jobId`
- `POST /form-autofill/map`
- `POST /job-scraping/search`
- `GET /countries`
- `GET /cities`

See [lib/api.ts](/e:/PROJECTS/JOB-EXTANSION/extension/lib/api.ts:1).

## Main Extension Pieces

- [popup.tsx](/e:/PROJECTS/JOB-EXTANSION/extension/popup.tsx:1): popup UI for auth, extraction, save, contacts, search, and autofill
- [contents/job-page.ts](/e:/PROJECTS/JOB-EXTANSION/extension/contents/job-page.ts:1): content script for extraction and dashboard session bridge
- [contents/application-form.ts](/e:/PROJECTS/JOB-EXTANSION/extension/contents/application-form.ts:1): content script for scanning and filling forms
- [lib/extract-job.ts](/e:/PROJECTS/JOB-EXTANSION/extension/lib/extract-job.ts:1): job data extraction logic for supported job pages

## Supported User Flows

The extension participates in these app flows from the main product:

- capture a job from a job posting page and save it with `POST /jobs/intake`
- discover contact info for a saved job
- autofill application forms with `POST /form-autofill/map`
- trigger server-side job scraping with `POST /job-scraping/search`
- sync session tokens between extension storage and dashboard tabs on the same origin

## Notes

- The extension stores its own session tokens in Chrome local storage.
- When the dashboard is open on the configured dashboard origin, the session bridge can sync auth both ways.
- The current manifest allows all HTTPS pages plus localhost API access, which supports both job-page extraction and application-form autofill.
