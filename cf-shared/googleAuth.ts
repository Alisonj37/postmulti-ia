// Exchanges a Google OAuth refresh token for a fresh short-lived access
// token. Used by the YouTube Direto feature — the client generates their own
// OAuth Client ID/Secret + refresh token once (via Google Cloud Console + the
// OAuth 2.0 Playground), we exchange it for an access token on every publish.

export interface GoogleTokenResult {
  accessToken: string;
  expiresIn: number;
}

export async function refreshGoogleAccessToken(clientId: string, clientSecret: string, refreshToken: string): Promise<GoogleTokenResult> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = (await res.json()) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || `Erro ao renovar token do Google: ${res.status}`);
  }
  return { accessToken: data.access_token, expiresIn: data.expires_in || 3600 };
}
