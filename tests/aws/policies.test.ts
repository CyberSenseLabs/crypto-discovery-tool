import { readFileSync } from "node:fs";
import { afterEach, describe, expect, test, vi } from "vitest";
import { parse } from "yaml";
import { cloudFormationLaunchUrl, trustPolicyJson } from "@/lib/aws/policies";
import permissions from "@/policies/aws-readonly-policy.json";

const TOOL_ROLE = "arn:aws:iam::111111111111:role/CryptoDiscoveryTool";
const EXTERNAL_ID = "a".repeat(64);

afterEach(() => vi.unstubAllEnvs());

describe("customer role template", () => {
  const template = parse(readFileSync("policies/cloudformation-role.yaml", "utf8"));
  const role = template.Resources.CryptoDiscoveryReadOnlyRole.Properties;

  test("creates the role with exactly the actions in the JSON policy", () => {
    expect(role.RoleName).toBe("CryptoDiscoveryReadOnly");
    const statement = role.Policies[0].PolicyDocument.Statement[0];
    expect(statement.Action).toEqual(permissions.Statement[0].Action);
    expect(statement.Effect).toBe("Allow");
  });

  test("trusts only the tool role, and only with the external ID", () => {
    const statement = role.AssumeRolePolicyDocument.Statement[0];
    expect(statement.Principal).toEqual({ AWS: { Ref: "ToolRoleArn" } });
    expect(statement.Action).toBe("sts:AssumeRole");
    expect(statement.Condition).toEqual({
      StringEquals: { "sts:ExternalId": { Ref: "ExternalId" } },
    });
  });
});

describe("tool account template", () => {
  const template = parse(readFileSync("policies/tool-account.yaml", "utf8"));
  const role = template.Resources.ToolRole.Properties;

  test("can only assume CryptoDiscoveryReadOnly roles", () => {
    expect(role.Policies[0].PolicyDocument.Statement).toEqual([
      {
        Effect: "Allow",
        Action: "sts:AssumeRole",
        Resource: "arn:aws:iam::*:role/CryptoDiscoveryReadOnly",
      },
    ]);
  });

  test("is trusted by the production environment only", () => {
    const trust = role.AssumeRolePolicyDocument["Fn::Sub"];
    expect(trust).toContain(":environment:production");
    expect(trust).not.toContain("preview");
    expect(trust).not.toContain("StringLike");
  });
});

describe("policy helpers", () => {
  test("the trust policy carries the tool role and the user's external ID", () => {
    const policy = JSON.parse(trustPolicyJson(TOOL_ROLE, EXTERNAL_ID));
    expect(policy.Statement[0].Principal.AWS).toBe(TOOL_ROLE);
    expect(policy.Statement[0].Condition.StringEquals["sts:ExternalId"]).toBe(EXTERNAL_ID);
    expect(JSON.stringify(policy)).not.toContain("YOUR_EXTERNAL_ID");
  });

  test("no launch link without an S3-hosted template", () => {
    expect(cloudFormationLaunchUrl(TOOL_ROLE, EXTERNAL_ID)).toBeNull();
    vi.stubEnv("CFN_TEMPLATE_URL", "https://example.com/template.yaml");
    expect(cloudFormationLaunchUrl(TOOL_ROLE, EXTERNAL_ID)).toBeNull();
  });

  test("the launch link passes both parameters to CloudFormation", () => {
    vi.stubEnv("CFN_TEMPLATE_URL", "https://bucket.s3.ap-southeast-2.amazonaws.com/role.yaml");
    const url = cloudFormationLaunchUrl(TOOL_ROLE, EXTERNAL_ID)!;
    expect(url).toContain("#/stacks/create/review?");
    const params = new URLSearchParams(url.split("?")[1]);
    expect(params.get("param_ExternalId")).toBe(EXTERNAL_ID);
    expect(params.get("param_ToolRoleArn")).toBe(TOOL_ROLE);
    expect(params.get("stackName")).toBe("CryptoDiscoveryReadOnly");
  });
});
