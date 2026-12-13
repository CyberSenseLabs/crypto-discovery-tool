import { requireUser } from "@/lib/auth/require-user";

/** Returns the signed-in user's Clerk ID. Used by the app shell and by tests. */
export async function GET() {
  const user = await requireUser();
  if (!user.ok) return user.response;
  return Response.json(
    { userId: user.userId },
    { headers: { "Cache-Control": "no-store" } },
  );
}
