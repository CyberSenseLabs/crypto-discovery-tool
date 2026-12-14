/**
 * How the app reaches AWS.
 *
 * - "live": production only. The app's identity comes from Vercel OIDC and it
 *   assumes real customer roles.
 * - "mock": preview and local development. No AWS call is made; responses use the
 *   fake account ID 123456789012 (BUILD_SPEC 7.1: previews must not be able to
 *   assume customer roles).
 */
export type AwsMode = "live" | "mock";

export const MOCK_ACCOUNT_ID = "123456789012";

export function awsMode(): AwsMode {
  return process.env.VERCEL_ENV === "production" ? "live" : "mock";
}

const TOOL_ROLE_ARN = /^arn:aws:iam::(\d{12}):role\/[\w+=,.@-]{1,64}$/;

export interface ToolIdentity {
  roleArn: string;
  accountId: string;
}

/** The tool's own IAM role, from the AWS_ROLE_ARN environment variable. */
export function toolIdentity(): ToolIdentity | null {
  const roleArn = process.env.AWS_ROLE_ARN?.trim();
  const match = roleArn ? TOOL_ROLE_ARN.exec(roleArn) : null;
  return roleArn && match ? { roleArn, accountId: match[1] } : null;
}

/** Region for STS calls. Functions run in Sydney. */
export function stsRegion(): string {
  return process.env.AWS_REGION ?? "ap-southeast-2";
}
