const ACCESS = "hirereach_access_token"
const REFRESH = "hirereach_refresh_token"

export async function getAccessToken(): Promise<string | null> {
  const v = await chrome.storage.local.get(ACCESS)
  return (v[ACCESS] as string) ?? null
}

export async function getRefreshToken(): Promise<string | null> {
  const v = await chrome.storage.local.get(REFRESH)
  return (v[REFRESH] as string) ?? null
}

export async function setSessionTokens(
  accessToken: string,
  refreshToken: string
): Promise<void> {
  await chrome.storage.local.set({
    [ACCESS]: accessToken,
    [REFRESH]: refreshToken
  })
}

export async function clearSessionTokens(): Promise<void> {
  await chrome.storage.local.remove([ACCESS, REFRESH])
}

export async function hasSessionTokens(): Promise<boolean> {
  const [a, r] = await Promise.all([getAccessToken(), getRefreshToken()])
  return Boolean(a && r)
}
