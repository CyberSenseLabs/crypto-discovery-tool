# Cryptographic discovery tool (hosted proof of concept)

A web application that reads cryptographic settings from an AWS account through a
read-only cross-account role and produces a post-quantum readiness dashboard, a
printable report, and a CycloneDX cryptographic bill of materials (JSON and Excel).

Status: proof of concept. The application is built and deployed, but it has not yet
scanned a real account and its rules have not been verified against the ASD ISM. See
`BUILD_SPEC.md` for the build specification and `CLAUDE.md` for the rules Claude Code
follows in this repository.

## Documentation

| Document | Markdown | PDF |
| --- | --- | --- |
| Solution architecture | [docs/solution-architecture.md](docs/solution-architecture.md) | [PDF](docs/solution-architecture.pdf) |
| User manual | [docs/user-manual.md](docs/user-manual.md) | [PDF](docs/user-manual.pdf) |
| Example readiness report (demonstration data) | | [PDF](docs/example-report.pdf) |

The PDFs are built from the Markdown files with `npm run docs:pdf`. Rebuild them
whenever a Markdown file changes.

The example report is the `/report` page printed from the built-in example scan of
the made-up account `123456789012`. Print it again when the report changes.

## Architecture in brief

![Solution architecture](docs/images/architecture.svg)

- **Browser.** The user signs in with Clerk. The browser runs the scan one region at
  a time, holds the findings in memory, and builds the dashboard, report, CBOM and
  workbook itself. Nothing is uploaded.
- **Vercel function (Sydney).** Checks the session, obtains AWS access, reads
  settings through read-only collectors, assesses each finding against the rules
  file, and streams the findings back. It has no database and logs no findings.
- **Two role hops, no keys.** Vercel's identity token becomes the tool's own role,
  `CryptoDiscoveryTool`, which can only assume roles named `CryptoDiscoveryReadOnly`.
  That role, in the account being scanned, trusts the tool role only with the user's
  own external ID.
- **Read-only twice over.** The role's policy allows 24 list, describe and get
  actions, and a guard on every AWS client in the code rejects any other operation.
- **Live in production only.** Preview and local builds make no AWS calls and use
  example data for the made-up account `123456789012`.

The full description is in
[docs/solution-architecture.md](docs/solution-architecture.md).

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
domains, VPN tunnels, Transfer Family servers) that offer post-quantum key exchange
and accept nothing older than TLS 1.3. API Gateway domains are counted separately,
because AWS offers no setting that would make them ready.

## Exports

Both exports are built in the browser from the scan held in the tab. Nothing is
uploaded and the server never sees them.

- **CycloneDX JSON** (`lib/cbom/build.ts`): a CycloneDX 1.6 CBOM with one
  `cryptographic-asset` component per distinct asset. Each distinct algorithm is one
  component, and resources that simply use it (an encrypted bucket, for example) are
  its occurrences. KMS keys, certificates and protocol endpoints are components of
  their own. The assessment travels with each asset as `lattice:` properties. The
  file is checked against the bundled schema (`lib/cbom/schema/`) before download,
  and the SHA-256 of the downloaded bytes is shown beside the button.
- **Excel** (`lib/export/xlsx.ts`): built from the CBOM object and nothing else.
  Sheets: Cover, Algorithms, Keys, Certificates, Protocols, Coverage.

Files are named `<account>_cbom_<YYYYMMDD>_v<version>` with `.cdx.json` or `.xlsx`,
where the version is the tool version in `lib/version.ts`.

## Printable report

`/report` renders the scan held in the tab as a light-themed A4 report: cover,
contents, executive summary, why this matters, readiness at a glance, priority actions,
findings by service, coverage and limits, method, and an appendix inventory. Print it
from the browser, or save it as a PDF. Page numbers and the optional classification
marking are drawn in the page margins, which needs a Chromium-based browser
(Chrome or Edge 131 or later). The example report was printed to A4 with
Playwright's Chromium to check the layout.

The contents page has links but no page numbers, because no browser can yet print the
page a link lands on. The rules version note and the ASD sources are footnotes. Safari
prints lengths about 6% oversize and cuts lines in half at a page break inside a flex
container or a table row. Long tables therefore print as grids in Safari only (see
`long-table`), without repeated headings. Check both engines when changing the print styles in `app/globals.css`.

The statements about ASD policy in "Why this matters" were read from the ISM
Guidelines for cryptography on 14 December 2026 (`lib/report.ts`). Re-read the
manual when it changes.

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

Released under the MIT licence. Copyright (c) 2026 Marcel Lammerse, Cyber Sense.
See [LICENSE](LICENSE). Third-party components remain subject to their own licences.
