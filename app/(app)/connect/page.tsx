import type { Metadata } from "next";
import { auth } from "@clerk/nextjs/server";
import { CopyBlock } from "@/components/ui/copy-block";
import { VerifyRoleForm } from "@/components/verify-role-form";
import { awsMode, toolIdentity } from "@/lib/aws/config";
import { getOrCreateConnection } from "@/lib/aws/connection-store";
import {
  cloudFormationLaunchUrl,
  permissionsPolicyJson,
  trustPolicyJson,
} from "@/lib/aws/policies";
import { CUSTOMER_ROLE_NAME } from "@/lib/aws/role-arn";

export const metadata: Metadata = { title: "Connect AWS | Lattice" };

// Shown in demonstration mode when the tool has no AWS identity of its own.
const EXAMPLE_TOOL_ROLE = "arn:aws:iam::000000000000:role/CryptoDiscoveryTool";

function Step({
  number,
  title,
  children,
}: {
  number: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <li className="grid gap-4 border-t border-line pt-6 md:grid-cols-[3rem_minmax(0,1fr)]">
      <span aria-hidden="true" className="font-mono text-sm text-accent">
        {number}
      </span>
      <div className="flex min-w-0 flex-col gap-5">
        <h2 className="display text-xl">{title}</h2>
        {children}
      </div>
    </li>
  );
}

export default async function ConnectPage() {
  const { userId, redirectToSignIn } = await auth();
  if (!userId) return redirectToSignIn();

  const connection = await getOrCreateConnection(userId);
  const tool = toolIdentity();
  const mode = awsMode();
  const toolRoleArn = tool?.roleArn ?? EXAMPLE_TOOL_ROLE;
  const launchUrl = tool ? cloudFormationLaunchUrl(tool.roleArn, connection.externalId) : null;

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <header className="flex flex-col gap-3">
        <h1 className="display text-3xl">Connect an AWS account</h1>
        <p className="max-w-2xl text-muted">
          You create one read-only role in your account. The tool assumes it with an
          external ID that belongs only to you. Delete the role at any time to remove
          access.
        </p>
      </header>

      {mode === "mock" && (
        <p className="border-l-2 border-hybrid pl-4 text-sm">
          <span className="font-semibold">Demonstration mode. </span>
          This deployment cannot reach AWS. Checking a role returns a fixed example
          account so you can see how the steps work.
        </p>
      )}
      {mode === "live" && !tool && (
        <p className="border-l-2 border-vulnerable pl-4 text-sm">
          <span className="font-semibold">Not ready. </span>
          This site has not been given its AWS identity yet, so roles cannot be
          checked.
        </p>
      )}

      <ol className="flex flex-col gap-8">
        <Step number={1} title="Note your details">
          <CopyBlock label="Your external ID" value={connection.externalId} />
          <CopyBlock label="Tool role ARN" value={toolRoleArn} />
          <p className="text-sm text-muted">
            The external ID is yours alone and does not change. It is an identifier,
            not a password.
          </p>
        </Step>

        <Step number={2} title={`Create the ${CUSTOMER_ROLE_NAME} role`}>
          <div className="flex flex-col gap-3">
            <p className="text-sm font-semibold">With CloudFormation</p>
            <p className="text-sm text-muted">
              The template creates the role with both policies below. It asks for the
              two values from step 1.
            </p>
            <div className="flex flex-wrap gap-3">
              {launchUrl && (
                <a
                  href={launchUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-sm bg-accent px-4 py-2.5 text-sm font-semibold text-accent-foreground hover:bg-foreground"
                >
                  Open in CloudFormation
                </a>
              )}
              <a
                href="/api/aws/template"
                className="rounded-sm border border-line px-4 py-2.5 text-sm font-semibold hover:border-muted"
              >
                Download the template
              </a>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <p className="text-sm font-semibold">Or by hand in IAM</p>
            <p className="text-sm text-muted">
              Create a role named <code className="font-mono">{CUSTOMER_ROLE_NAME}</code>{" "}
              with this trust policy, then attach the permissions policy.
            </p>
            <CopyBlock
              label="Trust policy"
              value={trustPolicyJson(toolRoleArn, connection.externalId)}
              multiline
            />
            <CopyBlock
              label="Permissions policy"
              value={permissionsPolicyJson()}
              multiline
            />
          </div>
        </Step>

        <Step number={3} title="Check the role">
          <p className="text-sm text-muted">
            Paste the ARN of the role you created. The tool assumes it and shows you
            the account number it finds.
          </p>
          <VerifyRoleForm savedRoleArn={connection.roleArn} />
        </Step>
      </ol>
    </div>
  );
}
