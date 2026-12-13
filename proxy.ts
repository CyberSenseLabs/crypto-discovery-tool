import { clerkMiddleware } from "@clerk/nextjs/server";
import { isApiPath, isPublicPath } from "@/lib/auth/routes";
import { unauthorizedResponse } from "@/lib/auth/require-user";
import { cspDirectives } from "@/lib/security-headers";

export default clerkMiddleware(
  async (auth, request) => {
    const { pathname } = request.nextUrl;
    if (isPublicPath(pathname)) return;

    const { userId, redirectToSignIn } = await auth();
    if (userId) return;

    if (isApiPath(pathname)) return unauthorizedResponse();
    return redirectToSignIn({ returnBackUrl: request.url });
  },
  {
    // Without these, unauthenticated visitors are sent to Clerk's hosted pages.
    signInUrl: "/sign-in",
    signUpUrl: "/sign-up",
    // Strict mode: a fresh nonce per request, `strict-dynamic` scripts.
    contentSecurityPolicy: {
      strict: true,
      directives: {
        "base-uri": [...cspDirectives["base-uri"]],
        "frame-ancestors": [...cspDirectives["frame-ancestors"]],
        "object-src": [...cspDirectives["object-src"]],
        "font-src": [...cspDirectives["font-src"]],
        "img-src": [...cspDirectives["img-src"]],
      },
    },
  },
);

export const config = {
  matcher: [
    // Skip Next.js internals and static files.
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes.
    "/(api|trpc)(.*)",
  ],
};
