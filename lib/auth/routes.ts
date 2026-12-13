/**
 * Routes that do not need a Clerk session (BUILD_SPEC section 3, rule 6):
 * the landing page, sign-in and sign-up. Everything else is protected.
 */
const PUBLIC_PREFIXES = ["/sign-in", "/sign-up"];

export function isPublicPath(pathname: string): boolean {
  if (pathname === "/") return true;
  return PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}
