export function designEndpointUrl(environmentHttpBaseUrl: string, pathname: string): string {
  const base = environmentHttpBaseUrl.endsWith("/")
    ? environmentHttpBaseUrl
    : `${environmentHttpBaseUrl}/`;
  return new URL(pathname.replace(/^\/+/, ""), base).toString();
}

export function designFetchInit(
  body: Record<string, unknown>,
  authHeaders?: Record<string, string>,
): RequestInit {
  const hasAuthorizationHeader = Boolean(
    authHeaders &&
    Object.entries(authHeaders).some(
      ([key, value]) => key.toLowerCase() === "authorization" && value.trim().length > 0,
    ),
  );
  return {
    method: "POST",
    // Bearer-authenticated requests must omit cookies so wildcard CORS responses from packaged
    // desktop or remote servers are not rejected by Chromium's credentialed-CORS check.
    credentials: hasAuthorizationHeader ? "omit" : "include",
    headers: { "Content-Type": "application/json", ...authHeaders },
    body: JSON.stringify(body),
  };
}
