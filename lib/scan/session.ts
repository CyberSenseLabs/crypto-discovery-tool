import { createClientProvider, type ClientProvider } from "@/lib/aws/clients";
import { MOCK_ACCOUNT_ID, awsMode } from "@/lib/aws/config";
import { getConnection } from "@/lib/aws/connection-store";
import { fixtureResponder } from "@/lib/aws/fixtures";
import { parseCustomerRoleArn } from "@/lib/aws/role-arn";
import { assumeCustomerRole } from "@/lib/aws/session";

export interface ScanSession {
  accountId: string;
  mode: "live" | "mock";
  clients: ClientProvider;
}

export class NotConnectedError extends Error {
  constructor() {
    super("No verified AWS role for this user.");
    this.name = "NotConnectedError";
  }
}

/**
 * Opens AWS access for one request by the signed-in user. The role ARN and the
 * external ID both come from that user's Clerk private metadata; nothing from the
 * request can change which role is assumed (BUILD_SPEC section 3, rule 7).
 */
export async function openScanSession(userId: string): Promise<ScanSession> {
  const connection = await getConnection(userId);
  const parsed = parseCustomerRoleArn(connection?.roleArn);
  if (!connection || !parsed) throw new NotConnectedError();

  if (awsMode() === "mock") {
    return {
      accountId: MOCK_ACCOUNT_ID,
      mode: "mock",
      clients: createClientProvider({ credentials: null, fixtures: fixtureResponder }),
    };
  }

  const credentials = await assumeCustomerRole({
    userId,
    roleArn: parsed.roleArn,
    externalId: connection.externalId,
  });
  return {
    accountId: parsed.accountId,
    mode: "live",
    clients: createClientProvider({ credentials }),
  };
}
