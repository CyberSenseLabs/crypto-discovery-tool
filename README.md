# Cryptographic discovery tool (hosted proof of concept)

A web application that reads cryptographic settings from an AWS account through a
read-only cross-account role and produces a post-quantum readiness dashboard, a
printable report, and a CycloneDX cryptographic bill of materials (JSON and Excel).

Status: milestones M0 to M5 (sign-in, design system, AWS connection, scanning, rules and dashboard). Exports and the printable report are not built yet. See `BUILD_SPEC.md` for the build specification and
`CLAUDE.md` for the rules Claude Code follows in this repository.

## How access works

- Users sign in with Clerk.
- Each user creates a role named `CryptoDiscoveryReadOnly` in their AWS account using
  `policies/aws-readonly-policy.json` and the trust policy in
  `policies/aws-trust-policy.template.json`.
- The application assumes that role with the user's external ID. No AWS keys are
  entered into the site, and scan results are not stored on the server.

## Setting up the tool's own AWS identity

1. In the tool's AWS account, create a stack from `policies/tool-account.yaml`
   with the Vercel team slug and project name. It creates the Vercel OIDC provider
   and a role named `CryptoDiscoveryTool`, trusted by production deployments only.
2. Set the stack's `ToolRoleArn` output as `AWS_ROLE_ARN` on the Vercel project,
   for the production environment only.
3. Optional: host `policies/cloudformation-role.yaml` in an S3 bucket and set its
   HTTPS URL as `CFN_TEMPLATE_URL` to enable the one-click CloudFormation link.

Preview and local builds never call AWS; they answer with the example account
`123456789012`.

## Scanning

A scan is one streamed request per region plus one for account-wide services
(CloudFront and S3), sent from the browser. Results are held in the browser tab
only. Outside production the scan uses built-in example data for the fake account
`123456789012` and makes no AWS calls.

Each user may start 20 scans per UTC day. Set `SCAN_DAILY_CAP` to change the limit.

## Rules and readiness

Every finding is assessed on the server against `lib/rules/default.yaml` before it is
streamed. The file has two lists, each first-match-wins: `quantum` sets the quantum
status and base priority, and `classical` flags settings that are weak or broken
today and can only raise the priority.

**The rules have not been checked against the ASD ISM.** `meta.ismVersion` and
`meta.ismCheckedOn` are empty until the repository owner does that check, and the
dashboard says so.

The readiness headline is defined once in `lib/readiness.ts`: the percentage of
in-transit endpoints (load balancer listeners, CloudFront distributions, API Gateway
domains, VPN tunnels, Transfer Family servers) that offer post-quantum key exchange.

## Development

Requires Node.js 24.15 or later (CI uses the version in `.nvmrc`).

```
npm install
npm run dev
npm run lint
npm run typecheck
npm test
```

## Licence

To be decided.
