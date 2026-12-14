import { listEnabledRegions } from "@/lib/aws/regions";
import { requireUser } from "@/lib/auth/require-user";
import { NotConnectedError, openScanSession } from "@/lib/scan/session";

export const maxDuration = 30;
const NO_STORE = { "Cache-Control": "no-store" };

/** Lists the regions enabled in the connected account, for the scan options. */
export async function POST() {
  const user = await requireUser();
  if (!user.ok) return user.response;

  try {
    const session = await openScanSession(user.userId);
    const regions = await listEnabledRegions(session.clients);
    return Response.json(
      { accountId: session.accountId, mode: session.mode, regions },
      { headers: NO_STORE },
    );
  } catch (error) {
    const status = error instanceof NotConnectedError ? 409 : 502;
    const code = error instanceof NotConnectedError ? "not_connected" : "regions_failed";
    return Response.json({ error: code }, { status, headers: NO_STORE });
  }
}
