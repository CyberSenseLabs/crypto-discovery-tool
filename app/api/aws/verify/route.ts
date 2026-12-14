import { z } from "zod";
import { getExternalId, saveRoleArn } from "@/lib/aws/connection-store";
import { parseCustomerRoleArn } from "@/lib/aws/role-arn";
import { verifyCustomerRole } from "@/lib/aws/session";
import { requireUser } from "@/lib/auth/require-user";
import { logEvent } from "@/lib/log";

export const maxDuration = 30;

// Only `roleArn` is read from the request. Anything else, including an
// `externalId` field, is dropped by the schema (BUILD_SPEC section 3, rule 7).
const Body = z.object({ roleArn: z.string().max(200) });

const NO_STORE = { "Cache-Control": "no-store" };

function problem(status: number, error: string) {
  return Response.json({ error }, { status, headers: NO_STORE });
}

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user.ok) return user.response;

  const body = Body.safeParse(await request.json().catch(() => null));
  const parsed = body.success ? parseCustomerRoleArn(body.data.roleArn) : null;
  if (!parsed) return problem(400, "invalid_role_arn");

  // The external ID is looked up for the signed-in user, on the server.
  const externalId = await getExternalId(user.userId);
  if (!externalId) return problem(409, "external_id_missing");

  const started = Date.now();
  try {
    const verified = await verifyCustomerRole({
      userId: user.userId,
      roleArn: parsed.roleArn,
      externalId,
    });
    await saveRoleArn(user.userId, parsed.roleArn);
    logEvent({
      event: "aws.verify",
      userId: user.userId,
      accountId: verified.accountId,
      outcome: "ok",
      durationMs: Date.now() - started,
    });
    return Response.json(verified, { headers: NO_STORE });
  } catch (error) {
    const errorClass = error instanceof Error ? error.name : "UnknownError";
    logEvent({
      event: "aws.verify",
      userId: user.userId,
      accountId: parsed.accountId,
      outcome: "error",
      errorClass,
      durationMs: Date.now() - started,
    });
    switch (errorClass) {
      case "AssumeRoleFailedError":
        return problem(403, "assume_role_failed");
      case "AccountMismatchError":
        return problem(403, "account_mismatch");
      case "AwsNotConfiguredError":
        return problem(503, "aws_not_configured");
      default:
        return problem(502, "verify_failed");
    }
  }
}
