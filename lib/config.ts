/** Build-time (Plasmo) — set in `.env`: `PLASMO_PUBLIC_API_BASE_URL=...` */
export const API_BASE_URL =
  process.env.PLASMO_PUBLIC_API_BASE_URL || "https://hire-reach-backend.aritra.online/api/v1"

export const DASHBOARD_URL =
  process.env.PLASMO_PUBLIC_DASHBOARD_URL || "https://hire-reach.aritra.online"
