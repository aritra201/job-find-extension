import { DASHBOARD_URL } from "~lib/config"

export const ACCESS_TOKEN_KEY = "hirereach_access_token"
export const REFRESH_TOKEN_KEY = "hirereach_refresh_token"

export const SESSION_BRIDGE_GET = "HIREREACH_SESSION_BRIDGE_GET"
export const SESSION_BRIDGE_SET = "HIREREACH_SESSION_BRIDGE_SET"
export const SESSION_BRIDGE_CLEAR = "HIREREACH_SESSION_BRIDGE_CLEAR"

export type SessionBridgeGetMessage = {
  type: typeof SESSION_BRIDGE_GET
}

export type SessionBridgeSetMessage = {
  type: typeof SESSION_BRIDGE_SET
  accessToken: string
  refreshToken: string
}

export type SessionBridgeClearMessage = {
  type: typeof SESSION_BRIDGE_CLEAR
}

export type SessionBridgeMessage =
  | SessionBridgeGetMessage
  | SessionBridgeSetMessage
  | SessionBridgeClearMessage

export function getDashboardOrigin(): string {
  try {
    return new URL(DASHBOARD_URL).origin
  } catch {
    return ""
  }
}
