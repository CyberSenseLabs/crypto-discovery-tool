import { MOCK_ACCOUNT_ID, awsMode } from "@/lib/aws/config";
import { getConnection, registerScan } from "@/lib/aws/connection-store";
import { parseCustomerRoleArn } from "@/lib/aws/role-arn";
import { requireUser } from "@/lib/auth/require-user";
import { logEvent } from "@/lib/log";
import { defaultRules } from "@/lib/rules/load";
import { SCAN_PERMIT_MINUTES, issueScanPermit } from "@/lib/scan/token";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Starts a scan: counts it against the user's daily cap and returns a short-lived
 * permit that each per-region request must present.
 */
export async function POST() {
  const user = await requireUser();
  if (!user.ok) return user.response;

  const connection = await getConnection(user.userId);
  const parsed = parseCustomerRoleArn(connection?.roleArn);
  if (!parsed) {
    return Response.json({ error: "not_connected" }, { status: 409, headers: NO_STORE });
  }

  if (!(await registerScan(user.userId))) {
    return Response.json({ error: "daily_cap_reached" }, { status: 429, headers: NO_STORE });
  }

  const accountId = awsMode() === "mock" ? MOCK_ACCOUNT_ID : parsed.accountId;
  logEvent({ event: "scan.start", userId: user.userId, accountId, outcome: "ok" });
  return Response.json(
    {
      permit: issueScanPermit(user.userId, accountId),
      accountId,
      expiresInMinutes: SCAN_PERMIT_MINUTES,
      // Which rules file the findings will be assessed against, for the report.
      rules: defaultRules().meta,
    },
    { headers: NO_STORE },
  );
}
