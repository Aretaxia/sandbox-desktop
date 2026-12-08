export function designEndpointUrl(environmentHttpBaseUrl: string, pathname: string): string {
  const base = environmentHttpBaseUrl.endsWith("/")
    ? environmentHttpBaseUrl
    : `${environmentHttpBaseUrl}/`;
  return new URL(pathname.replace(/^\/+/, ""), base).toString();
}

export function designCredentials(authHeaders?: Record<string, string>): RequestCredentials {
  const hasAuthorizationHeader = Boolean(
    authHeaders &&
    Object.entries(authHeaders).some(
      ([key, value]) => key.toLowerCase() === "authorization" && value.trim().length > 0,
    ),
  );
  // Bearer-authenticated requests must omit cookies so wildcard CORS responses from packaged
  // desktop or remote servers are not rejected by Chromium's credentialed-CORS check.
  return hasAuthorizationHeader ? "omit" : "include";
}

export function designFetchInit(
  body: Record<string, unknown>,
  authHeaders?: Record<string, string>,
): RequestInit {
  return {
    method: "POST",
    credentials: designCredentials(authHeaders),
    headers: { "Content-Type": "application/json", ...authHeaders },
    body: JSON.stringify(body),
  };
}
