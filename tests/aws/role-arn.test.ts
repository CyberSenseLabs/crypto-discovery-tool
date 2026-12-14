import { describe, expect, test } from "vitest";
import { parseCustomerRoleArn } from "@/lib/aws/role-arn";

describe("parseCustomerRoleArn", () => {
  test("accepts the CryptoDiscoveryReadOnly role and extracts the account", () => {
    expect(
      parseCustomerRoleArn(" arn:aws:iam::123456789012:role/CryptoDiscoveryReadOnly "),
    ).toEqual({
      roleArn: "arn:aws:iam::123456789012:role/CryptoDiscoveryReadOnly",
      accountId: "123456789012",
    });
  });

  test.each([
    "arn:aws:iam::123456789012:role/Admin",
    "arn:aws:iam::123456789012:role/CryptoDiscoveryReadOnly2",
    "arn:aws:iam::123456789012:role/path/CryptoDiscoveryReadOnly",
    "arn:aws:iam::12345:role/CryptoDiscoveryReadOnly",
    "arn:aws-cn:iam::123456789012:role/CryptoDiscoveryReadOnly",
    "arn:aws:iam::123456789012:user/CryptoDiscoveryReadOnly",
    "arn:aws:iam::123456789012:role/CryptoDiscoveryReadOnly\narn:aws:iam::999999999999:role/Admin",
    "",
    null,
    42,
    { roleArn: "arn:aws:iam::123456789012:role/CryptoDiscoveryReadOnly" },
  ])("rejects %j", (input) => {
    expect(parseCustomerRoleArn(input)).toBeNull();
  });
});
