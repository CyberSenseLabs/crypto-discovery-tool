# Lattice: solution architecture

Cryptographic discovery tool, hosted proof of concept.

| | |
| --- | --- |
| Version | 0.1.0 |
| Date | 14 December 2026 |
| Status | Proof of concept. Not approved for client use. |
| Repository | `CyberSenseLabs/crypto-discovery-tool` |

## 1. Purpose

Lattice reads the cryptographic settings of one AWS account and shows how ready that
account is for post-quantum cryptography. It produces four outputs from one scan:

1. a readiness dashboard,
2. a printable readiness report,
3. a CycloneDX cryptographic bill of materials (CBOM) as JSON,
4. the same inventory as an Excel workbook.

It answers three questions for the owner of the account: where is cryptography used,
which of it would a future quantum computer break, and what should change first.

## 2. Design principles

These rules shaped every part of the design. They are enforced in code and covered by
tests.

| Principle | What it means in practice |
| --- | --- |
| Read-only | Only AWS operations named `List…`, `Describe…`, `Get…` or `Lookup…` can be sent. A guard on every AWS client rejects anything else before it leaves the server. |
| No secret material | The tool never asks for key material, secret values or stored data. Fields that carry secrets in AWS responses, such as VPN pre-shared keys, are ignored. |
| No AWS keys | Nobody types an access key into the site and none is stored in configuration. Access is by short-lived roles only. |
| No stored results | The server has no database. Findings are streamed to the browser and then forgotten. |
| Quiet logs | Logs record who scanned which account, when, how many API calls were made and what classes of error occurred. They never contain resource names, algorithms or credentials. |
| Authenticated everywhere | Every page except the landing and sign-in pages needs a session, and every API route checks the session again itself. |
| Tenant isolation | A user can only reach a role that trusts their own external ID. The external ID is created by the server and is never accepted from a request. |
| Self-contained outputs | Authenticated pages load no third-party scripts, fonts or trackers beyond what sign-in needs. |

## 3. Overview

![Solution architecture: browser, Vercel function, Clerk, the AWS tool account and the AWS account being scanned](images/architecture.svg)

The numbered steps in the diagram are one scan request:

1. The browser asks for a scan of one region.
2. The function confirms the Clerk session and reads that user's external ID and
   saved role ARN from Clerk private metadata.
3. Vercel gives the function a signed identity token. AWS exchanges it for the tool's
   own role, `CryptoDiscoveryTool`, in the tool account.
4. That role assumes `CryptoDiscoveryReadOnly` in the account being scanned, passing
   the user's external ID. The session lasts 15 minutes.
5. Collectors read settings with list, describe and get calls.
6. Each finding is assessed by the rules engine and streamed to the browser.

## 4. Components

| Component | Technology | Responsibility |
| --- | --- | --- |
| Web application | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 | Pages, API routes and all client-side processing |
| Hosting | Vercel, functions in Sydney (`syd1`) | Runs the application and issues its OIDC identity token |
| Sign-in | Clerk (`@clerk/nextjs` 7) | Accounts, sessions, and the small per-user record |
| Request filter | `proxy.ts` | Redirects signed-out visitors, returns 401 for API calls, sets the content security policy |
| AWS session | `lib/aws/session.ts` | The two role hops. The only code allowed to call `AssumeRole` |
| Read-only guard | `lib/aws/read-only-guard.ts`, `lib/aws/client-factory.ts` | Allow-list of operations on every AWS client |
| Collectors | `lib/aws/collectors/` | One per AWS service. They record facts and make no judgements |
| CloudTrail reader | `lib/aws/cloudtrail.ts` | Counts the TLS key exchange that callers of AWS APIs negotiated |
| Rules engine | `lib/rules/engine.ts`, `lib/rules/default.yaml` | Quantum status, classical status and priority for each finding |
| Scan orchestration | `lib/scan/` | Server: one region per request. Browser: runs the regions and holds the results |
| Outputs | `components/results/`, `components/report/`, `lib/cbom/`, `lib/export/` | Dashboard, report, CBOM and workbook, all built in the browser |

### API routes

| Route | Purpose |
| --- | --- |
| `POST /api/aws/verify` | Assume the role once and return the account number for the user to confirm |
| `GET /api/aws/template` | Download the CloudFormation template for the read-only role |
| `POST /api/scan/regions` | List the regions enabled in the account |
| `POST /api/scan/start` | Apply the daily limit and issue a signed scan permit |
| `POST /api/scan` | Scan one region and stream the findings |

## 5. Identity and access

### 5.1 People

Users sign in with Clerk. `proxy.ts` blocks signed-out requests, and each page and
API route checks the session again on the server, so a mistake in one layer does not
expose the other.

Clerk also holds the only per-user data the tool keeps, in private metadata that the
browser cannot read or write:

- the user's external ID,
- the role ARN they last verified,
- the number of scans started today.

### 5.2 The tool's own AWS identity

The tool has its own AWS account. It contains an OIDC provider for the Vercel team
and one role, `CryptoDiscoveryTool`:

- **Who can assume it:** only the production environment of this Vercel project. The
  trust policy pins the token's audience and its subject
  (`owner:<team>:project:<project>:environment:production`).
- **What it can do:** one thing, `sts:AssumeRole` on roles named
  `CryptoDiscoveryReadOnly`.

The role's ARN is set as `AWS_ROLE_ARN` on the Vercel project. No AWS secret is
stored anywhere. `policies/tool-account.yaml` creates the provider and the role.

### 5.3 Access to the account being scanned

The account owner creates a role named `CryptoDiscoveryReadOnly`:

- **Trust policy:** allows the tool role to assume it, and only when the request
  carries that user's external ID.
- **Permissions policy:** 24 read-only actions, listed in
  `policies/aws-readonly-policy.json`.

The external ID is 256 bits of server-generated randomness, created on the
user's first visit to the Connect screen and never changed. It prevents one user from
pointing the tool at a role that belongs to someone else. The server also checks that
the ARN names a role called `CryptoDiscoveryReadOnly`, and that the account AWS
reports matches the account in the ARN.

The account owner can end access at any time by deleting the role.

### 5.4 Live and demonstration modes

| Environment | Mode | Behaviour |
| --- | --- | --- |
| Production | Live | Real role hops and real AWS calls |
| Preview deployments | Demonstration | No AWS calls. Built-in example responses for the made-up account `123456789012` |
| Local development | Demonstration | The same example responses |

The mode depends only on the deployment environment. Preview deployments also cannot
obtain the tool role, because its trust policy accepts production tokens only.
Demonstration data is labelled on the scan screen, the dashboard, the exports and
the report cover.

## 6. How a scan runs

1. **Regions.** The browser asks for the account's enabled regions and the user
   chooses which to scan.
2. **Permit.** `POST /api/scan/start` checks the daily limit (20 scans per user per
   UTC day by default) and returns a permit that is valid for 30 minutes and signed
   by the server.
3. **One request per region.** The browser sends `POST /api/scan` for each chosen
   region, three at a time, plus one request for the account-wide services
   (CloudFront and S3). Splitting the scan this way keeps each request well inside
   the function's 300-second limit, however large the account is.
4. **Inside a request.** The function runs up to four service collectors at a time
   and retries when AWS throttles. It writes progress and findings to the response as
   newline-delimited JSON, so the grid on the scan screen fills in live.
5. **Failures do not stop the scan.** A service that returns access denied, is
   throttled out, or is not available in a region is recorded as a coverage gap and
   the rest continues.
6. **End.** The browser holds the findings in memory. The server keeps nothing.

### What is read

| Service | Recorded |
| --- | --- |
| KMS | Key spec, usage, manager, origin and state |
| Certificate Manager | Key algorithm, signature algorithm, expiry |
| Private CA | Key and signing algorithm, status |
| Application and Network Load Balancers | Listener security policy, protocols and ciphers, internet-facing or internal |
| Classic Load Balancers | Negotiation policy |
| CloudFront | Minimum protocol version, certificate source |
| API Gateway | Custom domain security policy |
| Site-to-Site VPN | IKE versions, encryption, integrity and Diffie-Hellman groups per tunnel |
| RDS and Aurora | Storage encryption, KMS key, CA certificate |
| S3 | Default bucket encryption |
| Transfer Family | Security policy and protocols |
| CloudTrail | For management events: TLS version, cipher suite and key exchange, counted by calling service and client. At most 5,000 events per region, over 7, 30 or 90 days |

## 7. Assessment

Collectors only record facts. `lib/rules/default.yaml` turns each fact into an
assessment with two rule lists, each first-match-wins with a catch-all:

- **Quantum rules** set the quantum status and a base priority.
- **Classical rules** flag settings that are weak or broken against today's attackers,
  such as TLS below 1.2. They can raise a priority but never lower it.

| Quantum status | Meaning |
| --- | --- |
| Quantum-vulnerable | Relies on RSA, Diffie-Hellman or elliptic curves |
| Hybrid post-quantum | Offers a key exchange that combines a classical algorithm with ML-KEM |
| Post-quantum | ML-KEM or ML-DSA |
| Symmetric, adequate | For example AES-256 |
| Symmetric, below long-term bar | For example AES-128 or SHA-256 |
| Not classified | No rule matched, or nothing is encrypted |

| Priority | Meaning |
| --- | --- |
| 1 | Internet-facing classical key exchange, or anything broken today |
| 2 | Internal or VPN classical key exchange |
| 3 | Classical signatures and certificates |
| 4 | Symmetric and hash settings below the long-term bar, and items for information |

**Readiness** is defined once, in `lib/readiness.ts`: the percentage of in-transit
endpoints (load balancer listeners, CloudFront distributions, API Gateway domains,
VPN tunnels and Transfer Family servers) that offer post-quantum key exchange,
rounded down.

> The rules file has not yet been verified against the ASD Information Security
> Manual. Its header records the ISM version and date once that is done, and every
> output says the statuses are provisional until then.

## 8. Outputs

All four outputs are built in the browser from the findings in memory.

| Output | How it is built |
| --- | --- |
| Dashboard | Readiness dial, priority actions, assets by status, key exchange seen in CloudTrail, a filterable findings table, and coverage gaps |
| Report | A light-themed A4 page at `/report`, printed or saved as PDF by the browser. Optional classification marking on every page |
| CBOM (JSON) | CycloneDX 1.6. One `cryptographic-asset` component per distinct asset. Checked against the bundled CycloneDX schema before download; the SHA-256 of the file is shown |
| Excel workbook | Built from the CBOM object and nothing else, so the two cannot disagree. Sheets: Cover, Algorithms, Keys, Certificates, Protocols, Coverage |

## 9. Where data lives

| Data | Where | How long |
| --- | --- | --- |
| Findings and assessments | Browser memory, one tab | Until the tab is closed or reloaded |
| Exported files | The user's device | The user decides |
| External ID, verified role ARN, daily scan count | Clerk private metadata | Until the user's account is removed |
| Temporary AWS credentials | Function memory | 15 minutes at most; never sent to the browser or logged |
| Server logs | Vercel | Per the Vercel plan. User ID, account ID, timings, counts and error classes only |
| Account and sign-in details | Clerk | Per Clerk's settings |

Clerk and the Vercel control plane are operated from outside Australia. Functions run
in Sydney, but for some clients this hosting may not be acceptable; see section 13.

## 10. Security controls

| Risk | Control |
| --- | --- |
| The tool changes something in an account | Read-only permissions policy in the account, and an operation allow-list on every AWS client in the tool. Either alone would stop a write |
| One user scans another user's account | Per-user external ID held server-side; never read from a request |
| A preview or test build reaches a real account | Tool role trusts production tokens only; non-production builds use example data |
| Leaked long-lived AWS credentials | There are none. Identity is by OIDC and 15-minute role sessions |
| Findings leak from the server | No storage; logs exclude findings by design and by test |
| Unauthenticated access | Session check in the request filter and again in each route |
| Script injection | Strict nonce-based content security policy, no third-party scripts, `X-Frame-Options: DENY` |
| Spreadsheet formula injection | Every text cell is written as a literal string |
| Abuse or runaway cost | Daily scan limit per user, signed 30-minute scan permit, CloudTrail read limit, sign-up allow-list in Clerk |
| A tampered or malformed CBOM | Schema validation before download and a SHA-256 shown to the user |

## 11. Deployment

| Item | Value |
| --- | --- |
| Platform | Vercel, configured in `vercel.ts` |
| Function region | Sydney (`syd1`) |
| Security headers | Set for every response in `vercel.ts`; the content security policy is set per request in `proxy.ts` |
| Continuous integration | GitHub Actions: lint, type-check, tests, configuration check, build. It never touches AWS |
| Releases | From the Vercel CLI, on the owner's instruction. The Git repository is not connected to Vercel |

### Configuration

| Variable | Purpose | Environments |
| --- | --- | --- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Sign-in. The secret key also derives the key that signs scan permits | All |
| `AWS_ROLE_ARN` | The tool role | Production only |
| `SCAN_DAILY_CAP` | Optional. Scans per user per day, default 20 | Any |
| `CFN_TEMPLATE_URL` | Optional. Enables the one-click CloudFormation link | Any |

### State on 14 December 2026

- Production is deployed at `crypto-discovery-tool.vercel.app` and is in live mode,
  but `AWS_ROLE_ARN` is not set, so it cannot reach any AWS account yet.
- Sign-in uses a Clerk development instance.
- The project is on a personal Vercel Hobby team.
- No scan of a real account has been run. The collectors have only been exercised
  against example responses.

## 12. Testing

293 automated tests run on every push. They include:

- a test that a write operation through the client factory is rejected before any
  network call,
- tenant isolation tests for the external ID,
- a 401 test for every API route,
- one fixture for every rule,
- a log test that runs an example scan and asserts no resource names or credentials
  appear,
- schema validation of the CBOM and structural checks of the workbook,
- rendering tests for the dashboard and the report.

The example report was also printed to A4 in Chromium to check page breaks, page
numbers and margin markings.

## 13. Limits and open decisions

**What the tool cannot see**

- It reads configuration, not traffic. An endpoint that offers post-quantum key
  exchange only uses it with clients that support it.
- It covers the AWS services listed in section 6. Cryptography inside applications,
  on EC2 instances and containers, and in third-party products is not seen.
- It scans one AWS account at a time.

**Not yet done**

- Verification of the rules file against the ISM.
- A scan of a real account.
- The automated end-to-end browser test.

**Open decisions**

- Legal owner of the repository, and the licence.
- Product name and domain. A Clerk production instance needs the domain.
- Default classification marking for reports.
- Whether hosting on platforms headquartered in the United States is acceptable for
  the intended clients. A self-hosted design may be required for government use.
- Moving the Vercel project to a company team on a paid plan.
