import { createHash } from "node:crypto";
import {
  AssumeRoleCommand,
  GetCallerIdentityCommand,
  STSClient,
} from "@aws-sdk/client-sts";
import { awsCredentialsProvider } from "@vercel/oidc-aws-credentials-provider";
import { createReadOnlyClient } from "@/lib/aws/client-factory";
import { MOCK_ACCOUNT_ID, awsMode, stsRegion, toolIdentity } from "@/lib/aws/config";
import { installReadOnlyGuard } from "@/lib/aws/read-only-guard";
import { parseCustomerRoleArn } from "@/lib/aws/role-arn";

export interface TemporaryCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken: string;
}

export class AwsNotConfiguredError extends Error {
  constructor() {
    super("The tool's AWS role is not configured.");
    this.name = "AwsNotConfiguredError";
  }
}

export class InvalidRoleArnError extends Error {
  constructor() {
    super("The role ARN is not a CryptoDiscoveryReadOnly role.");
    this.name = "InvalidRoleArnError";
  }
}

export class AssumeRoleFailedError extends Error {
  constructor() {
    super("The role could not be assumed.");
    this.name = "AssumeRoleFailedError";
  }
}

export class AccountMismatchError extends Error {
  constructor() {
    super("The assumed role belongs to a different account than its ARN.");
    this.name = "AccountMismatchError";
  }
}

export interface CustomerSessionInput {
  /** Clerk user ID, from auth() on the server. */
  userId: string;
  /** Role ARN supplied by the user; validated here again. */
  roleArn: string;
  /** External ID read from the user's Clerk private metadata. Never from a request. */
  externalId: string;
}

/** A stable, non-identifying session name so the customer can trace calls in CloudTrail. */
export function roleSessionName(userId: string): string {
  return `lattice-${createHash("sha256").update(userId).digest("hex").slice(0, 16)}`;
}

/**
 * Step 1 and 2 of the hop: the Vercel OIDC token becomes the tool's own role, and
 * that role assumes the customer's role with the user's external ID.
 *
 * This is the only place in the codebase allowed to send AssumeRole.
 */
export async function assumeCustomerRole(
  input: CustomerSessionInput,
): Promise<TemporaryCredentials> {
  const parsed = parseCustomerRoleArn(input.roleArn);
  if (!parsed) throw new InvalidRoleArnError();

  const tool = toolIdentity();
  if (!tool) throw new AwsNotConfiguredError();

  const sts = installReadOnlyGuard(
    new STSClient({
      region: stsRegion(),
      credentials: awsCredentialsProvider({ roleArn: tool.roleArn }),
    }),
    { allow: ["AssumeRoleCommand"] },
  );

  let response;
  try {
    response = await sts.send(
      new AssumeRoleCommand({
        RoleArn: parsed.roleArn,
        ExternalId: input.externalId,
        RoleSessionName: roleSessionName(input.userId),
        // Role chaining caps sessions at one hour; a scan needs far less.
        DurationSeconds: 900,
      }),
    );
  } catch {
    // The AWS message can name roles and accounts, so it is not passed on.
    throw new AssumeRoleFailedError();
  }

  const credentials = response.Credentials;
  if (
    !credentials?.AccessKeyId ||
    !credentials.SecretAccessKey ||
    !credentials.SessionToken
  ) {
    throw new AssumeRoleFailedError();
  }
  return {
    accessKeyId: credentials.AccessKeyId,
    secretAccessKey: credentials.SecretAccessKey,
    sessionToken: credentials.SessionToken,
  };
}

export interface VerifiedAccount {
  accountId: string;
  mode: "live" | "mock";
}

/**
 * Assumes the customer role and asks AWS which account it is in, so the user can
 * confirm it before scanning (BUILD_SPEC section 5, step 4).
 */
export async function verifyCustomerRole(
  input: CustomerSessionInput,
): Promise<VerifiedAccount> {
  const parsed = parseCustomerRoleArn(input.roleArn);
  if (!parsed) throw new InvalidRoleArnError();

  if (awsMode() === "mock") {
    return { accountId: MOCK_ACCOUNT_ID, mode: "mock" };
  }

  const credentials = await assumeCustomerRole(input);
  const sts = createReadOnlyClient(STSClient, { region: stsRegion(), credentials });
  const identity = await sts.send(new GetCallerIdentityCommand({}));

  if (!identity.Account || identity.Account !== parsed.accountId) {
    throw new AccountMismatchError();
  }
  return { accountId: identity.Account, mode: "live" };
}
