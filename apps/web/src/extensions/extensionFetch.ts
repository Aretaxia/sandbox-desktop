export function extensionEndpointUrl(environmentHttpBaseUrl: string, pathname: string): string {
  const base = environmentHttpBaseUrl.endsWith("/")
    ? environmentHttpBaseUrl
    : `${environmentHttpBaseUrl}/`;
  return new URL(pathname.replace(/^\/+/, ""), base).toString();
}

export function extensionCredentials(authHeaders?: Record<string, string>): RequestCredentials {
  const hasAuthorizationHeader = Boolean(
    authHeaders &&
    Object.entries(authHeaders).some(
      ([key, value]) => key.toLowerCase() === "authorization" && value.trim().length > 0,
    ),
  );
  return hasAuthorizationHeader ? "omit" : "include";
}
