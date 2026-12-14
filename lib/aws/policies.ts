import permissions from "@/policies/aws-readonly-policy.json";
import trustTemplate from "@/policies/aws-trust-policy.template.json";
import { CUSTOMER_ROLE_NAME } from "@/lib/aws/role-arn";

/** The permissions policy exactly as shipped in policies/. */
export function permissionsPolicyJson(): string {
  return JSON.stringify(permissions, null, 2);
}

/** The trust policy with the tool's role and this user's external ID filled in. */
export function trustPolicyJson(toolRoleArn: string, externalId: string): string {
  const policy = structuredClone(trustTemplate);
  policy.Statement[0].Principal.AWS = toolRoleArn;
  policy.Statement[0].Condition.StringEquals["sts:ExternalId"] = externalId;
  return JSON.stringify(policy, null, 2);
}

/**
 * CloudFormation quick-create link. Quick-create only accepts a template hosted in
 * S3, so this returns null until CFN_TEMPLATE_URL points at one.
 */
export function cloudFormationLaunchUrl(
  toolRoleArn: string,
  externalId: string,
): string | null {
  const templateUrl = process.env.CFN_TEMPLATE_URL?.trim();
  if (!templateUrl || !/^https:\/\/[^/]*s3[^/]*\.amazonaws\.com\//.test(templateUrl)) {
    return null;
  }
  const params = new URLSearchParams({
    templateURL: templateUrl,
    stackName: CUSTOMER_ROLE_NAME,
    param_ExternalId: externalId,
    param_ToolRoleArn: toolRoleArn,
  });
  return `https://console.aws.amazon.com/cloudformation/home#/stacks/create/review?${params}`;
}
