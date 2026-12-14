/** The only role name the tool will assume in a customer account (BUILD_SPEC 7.2). */
export const CUSTOMER_ROLE_NAME = "CryptoDiscoveryReadOnly";

const ROLE_ARN = new RegExp(`^arn:aws:iam::(\\d{12}):role/${CUSTOMER_ROLE_NAME}$`);

export interface ParsedRoleArn {
  roleArn: string;
  accountId: string;
}

/**
 * Accepts only `arn:aws:iam::<12 digits>:role/CryptoDiscoveryReadOnly`: no path,
 * no other partition, no other role name. Returns null for anything else.
 */
export function parseCustomerRoleArn(input: unknown): ParsedRoleArn | null {
  if (typeof input !== "string") return null;
  const roleArn = input.trim();
  const match = ROLE_ARN.exec(roleArn);
  return match ? { roleArn, accountId: match[1] } : null;
}
