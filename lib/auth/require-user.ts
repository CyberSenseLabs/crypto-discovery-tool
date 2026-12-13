import { auth } from "@clerk/nextjs/server";

export type RequireUserResult =
  | { ok: true; userId: string }
  | { ok: false; response: Response };

export function unauthorizedResponse(): Response {
  return Response.json(
    { error: "unauthorized" },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * Server-side session check for API routes. Every route handler calls this itself;
 * proxy.ts alone is not treated as sufficient (BUILD_SPEC section 3, rule 6).
 */
export async function requireUser(): Promise<RequireUserResult> {
  const { userId } = await auth();
  if (!userId) return { ok: false, response: unauthorizedResponse() };
  return { ok: true, userId };
}
