# Lattice: solution architecture

Cryptographic discovery tool, hosted proof of concept.

| | |
| --- | --- |
| Version | 0.1.0 |
| Date | 15 December 2026 |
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
| Rules engine | `lib/rules/engine.ts`, `lib/rules/default.yaml` | Quantum status, classical status, ISM status and priority for each finding (section 7) |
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

Collectors only record facts. The rules engine turns each fact (a *finding*) into an
*assessment*: a quantum status, a classical status, an ISM status, a priority, a
reason and a recommended action. The engine holds no cryptographic policy of its own.
Every judgement is in one YAML file, so a change of policy is a change to that file
and its tests, not to code.

### How a setting becomes a result

![Assessment flow: scan runner, collector, AWS account, finding, rules engine, assessment and browser](images/assessment-flow.svg)

The numbered steps in the diagram are:

1. The scan runner starts the collector for each service in the region.
2. The collector calls AWS. The read-only guard rejects anything that is not a list,
   describe, get or lookup call.
3. AWS returns the settings.
4. The collector writes each setting as a finding, with the same fields whichever
   service it came from. That is why one rule can cover several services.
5. The rules engine tries the finding against the quantum list and the classical list.
   The first match in each list wins.
6. The engine combines the two matches (section 7.2).
7. The result is the assessment.
8. The finding and its assessment are streamed to the browser, which works out the
   readiness figures (section 7.6) and builds the outputs.

Two paths are not drawn. CloudTrail results skip the rules engine and go to the browser
as counts. A collector that fails is reported as a coverage gap, and the scan continues.

The rules only judge what a collector finds. A service without a collector produces no
finding, so it does not appear in the results as a pass, a failure or a gap.

### 7.1 Where things are

| To change | Edit | Then update |
| --- | --- | --- |
| How a setting is judged, its priority, or the advice given | `lib/rules/default.yaml` | The rule's fixture in `tests/rules/engine.test.ts` |
| What a rule is allowed to match on, or how two rules combine | `lib/rules/engine.ts` | `tests/rules/engine.test.ts` |
| The values a status can take | `lib/models.ts` (`QUANTUM_STATUS_VALUES`, `POLICY_STATUS_VALUES`) | Labels in `lib/quantum-status.ts`, `lib/policy-status.ts` and `lib/export/xlsx.ts` |
| Which key exchange groups a load balancer policy offers | `lib/aws/tls-policies.ts` (table and its date) | `tests/aws/collectors.test.ts` |
| Which CloudFront policies are TLS 1.3 only | `lib/aws/tls-policies.ts` | `tests/results/dashboard.test.tsx` |
| What counts towards either readiness figure | `lib/readiness.ts` | `tests/results/dashboard.test.tsx` |
| How CloudTrail key exchange names are classed | `classifyKeyExchange` in `lib/aws/cloudtrail.ts` | `tests/aws/cloudtrail.test.ts` |
| A fact a rule needs that no collector records yet | The collector in `lib/aws/collectors/` | `tests/aws/collectors.test.ts` |
| The ISM summary printed in the report | "Why this matters" in `components/report/report.tsx`; source and date in `lib/report.ts` (`ISM_SOURCE`) | `tests/report/report.test.tsx` |

The rules file is read once per function instance by `lib/rules/load.ts` and is
bundled with the deployment. There is no rule editor and no per-customer rule set: a
rule change ships with a deployment.

### 7.2 How the engine works

`parseRules` reads and checks the file. `assess` tags one finding. The file has a
header and two lists:

- **`quantum`** sets the quantum status, the ISM status, the base priority, the reason
  and the recommended action.
- **`classical`** flags settings that are weak or broken against today's attackers. It
  can raise a priority and worsen the ISM status, but never improve either.

Each finding is matched against both lists. **In each list the first rule that matches
wins**, so order is part of the policy: a specific rule must come before the general
rule that would also match. The last rule in each list has an empty match and is the
catch-all (`unclassified` and `classical-ok`).

A rule's `match` lists conditions that must all hold:

| Condition | True when |
| --- | --- |
| `service`, `assetType`, `purpose`, `algorithm`, `parameter`, `protocolVersion`, `exposure`, `managedBy` | The finding's value is one of the listed values |
| `parameterMatches` | The regular expression matches the finding's parameter (a key size, curve, parameter set or policy name) |
| `details` | For each named field, the regular expression matches at least one value in that field of the finding's details. Matching ignores case |

A rule's `assess` block gives the result:

| Field | Values | Notes |
| --- | --- | --- |
| `quantumStatus` | `vulnerable`, `hybrid_pq`, `pq`, `symmetric_ok`, `symmetric_weak`, `unknown` | Quantum rules only |
| `classicalStatus` | `ok`, `weak`, `deprecated` | `weak` is not approved but not broken; `deprecated` is broken today |
| `policyStatus` | `meets_target`, `approved_until_2030`, `not_approved`, `not_assessed` | The ISM status. Left out means `not_assessed` |
| `priority` | 1 to 4, or one number each for `internet`, `internal` and `unknown` exposure | Optional on a classical rule |
| `rationale`, `recommendedAction` | Text | Shown in every output |

The two matching rules are combined like this:

- **Priority** is the more urgent of the two. A classical rule without a priority
  leaves it alone.
- **Classical status** and **ISM status** are each the worse of the two.
- **Reason and action**: when the classical rule flags something, its text is put
  first, followed by the quantum rule's.
- **Rule ID** is the quantum rule's ID, with `+` and the classical rule's ID when one
  flagged, for example `hybrid-cloudfront+tls-1-2-cloudfront`. The dashboard shows it
  on each finding, so a result can be traced to the rules that produced it.

The engine rejects a file with an unknown field or status, a priority outside 1 to 4,
a duplicate rule ID, or a list without a catch-all. Because only one classical rule
applies to a finding, an endpoint with several classical problems shows the first one
listed; the classical list is ordered from most to least serious for that reason.

### 7.3 Statuses and priorities

| Quantum status | Meaning |
| --- | --- |
| Quantum-vulnerable | Relies on RSA, Diffie-Hellman or elliptic curves |
| Hybrid post-quantum | Offers a key exchange that combines a classical algorithm with ML-KEM. An interim state |
| Post-quantum | ML-KEM or ML-DSA on its own |
| Symmetric, adequate | For example AES-256 |
| Symmetric, below long-term bar | For example AES-128 or SHA-256 |
| Not classified | No rule matched, or nothing is encrypted |

| ISM status | Meaning |
| --- | --- |
| Meets the ISM 2030 target | An algorithm and strength the ISM keeps approving beyond 2030 |
| ISM-approved until 2030 | Approved today, but approval is withdrawn after 2030 |
| Not ISM-approved today | An algorithm, parameter set or protocol version the ISM does not approve |
| Not assessed against the ISM | The rules do not say |

| Priority | Meaning |
| --- | --- |
| 1 | Internet-facing classical key exchange, or anything broken today |
| 2 | Internal or VPN classical key exchange |
| 3 | Classical signatures and certificates |
| 4 | Symmetric and hash settings below the long-term bar, and items for information |

Some rules added in December 2026 sit outside this table's wording: ML-KEM-512, a VPN
ML-KEM round that is not required, and certificates that expire after 2030 are
priority 2; ML-DSA-44 and unapproved classical keys are priority 3. Settings that are
not approved but not broken (TLS 1.2, cipher suites, IKEv1) do not raise priority.
These choices are awaiting the owner's confirmation.

### 7.4 The configured rules

Rules are listed in file order, which is the order they are tried. ISM control numbers
are those cited in the rule text.

**Quantum rules**

| Rule ID | Matches | Result |
| --- | --- | --- |
| `pq-ml-kem-1024` | ML-KEM-1024 key | Post-quantum, meets target, P4 (ISM-1995) |
| `pq-ml-kem-768` | ML-KEM-768 key | Post-quantum, until 2030, P4 |
| `pq-ml-kem-512` | ML-KEM-512 key | Post-quantum, not approved, P2 |
| `pq-ml-kem` | ML-KEM, other parameter set | Post-quantum, not assessed, P3 |
| `pq-ml-dsa-87` | ML-DSA-87 key or certificate | Post-quantum, meets target, P4 (ISM-1991) |
| `pq-ml-dsa-65` | ML-DSA-65 | Post-quantum, until 2030, P4 |
| `pq-ml-dsa-44` | ML-DSA-44 | Post-quantum, not approved, P3 |
| `pq-ml-dsa` | ML-DSA, other parameter set | Post-quantum, not assessed, P3 |
| `pq-elb-ml-kem-1024-policy` | Load balancer policy the table marks as ML-KEM-1024 alone (CNSA 2.0) | Post-quantum, meets target, P4 |
| `hybrid-elb-policy` | Load balancer policy the table marks as hybrid | Hybrid, until 2030, P4 (ISM-1996) |
| `unlisted-elb-pq-policy` | Load balancer policy with PQ in its name that is not in the table | Hybrid, not assessed, P3 |
| `hybrid-apigateway-policy` | API Gateway policy with `_PQ_` in its name | Hybrid, until 2030, P4 |
| `hybrid-cloudfront` | Any CloudFront distribution | Hybrid, until 2030, P4 |
| `hybrid-vpn-ml-kem-512` | VPN tunnel that permits additional method 35 | Hybrid, not approved, P2 |
| `hybrid-vpn-required-round` | VPN tunnel with method 36 or 37 required on both phases | Hybrid, until 2030, P4 |
| `hybrid-vpn-additional-round` | VPN tunnel with method 36 or 37, not required on both phases | Hybrid, until 2030, P2 |
| `hybrid-transfer-ssh` | Transfer Family policy with an `mlkem` SSH key exchange | Hybrid, until 2030, P4 |
| `prestandard-transfer-kyber` | Transfer Family policy with a Kyber key exchange | Not classified, not approved, P2 |
| `classical-vpn-key-exchange` | Any other VPN tunnel | Vulnerable, until 2030, P2 |
| `classical-transfer-key-exchange` | Any other Transfer Family server | Vulnerable, until 2030, P1 internet, P2 otherwise |
| `classical-classic-load-balancer` | Classic Load Balancer listener | Vulnerable, until 2030, P1 internet, P2 otherwise |
| `classical-endpoint-key-exchange` | Any other protocol endpoint | Vulnerable, until 2030, P1 internet, P2 otherwise |
| `unapproved-eddsa` | EdDSA (Ed25519) key | Vulnerable, not approved, P3 |
| `unapproved-secp256k1` | Key on the secp256k1 curve | Vulnerable, not approved, P3 |
| `unapproved-sm2` | SM2 key | Vulnerable, not approved, P3 |
| `classical-key-agreement` | ECDH or DH key used for key agreement | Vulnerable, until 2030, P2 |
| `classical-rsa-encryption` | RSA key used to encrypt | Vulnerable, until 2030, P2 |
| `classical-certificate-beyond-2030` | RSA or ECDSA certificate or CA that expires in 2031 or later | Vulnerable, until 2030, P2 (ISM-1917) |
| `classical-signature-aws-managed` | RSA or ECDSA certificate managed by AWS | Vulnerable, until 2030, P3 |
| `classical-signature` | Any other RSA, ECDSA, ECDH or DH asset | Vulnerable, until 2030, P3 |
| `symmetric-aes-256` | AES-256 | Symmetric adequate, meets target, P4 |
| `symmetric-aes-short` | AES-128 or AES-192 | Symmetric below bar, until 2030, P4 |
| `hash-long` | SHA-384 or SHA-512 (including HMAC) | Symmetric adequate, meets target, P4 |
| `hash-short` | SHA-224 or SHA-256 | Symmetric below bar, until 2030, P4 |
| `no-encryption-at-rest` | Storage with encryption turned off | Not classified, classical weak, P2 |
| `unclassified` | Anything else (catch-all) | Not classified, not assessed, P3 |

**Classical rules**

| Rule ID | Matches | Result |
| --- | --- | --- |
| `tls-below-1-2` | Policy accepts SSL, TLS 1.0 or TLS 1.1 | Broken today, not approved, P1 |
| `tls-minimum-below-1-2` | Lowest accepted version is below TLS 1.2 | Broken today, not approved, P1 |
| `broken-cipher` | 3DES, RC4, MD5 or SHA-1 cipher suite | Broken today, not approved, P1 |
| `ssh-sha1` | SSH key exchange that relies on SHA-1 | Broken today, not approved, P1 |
| `ssh-sha1-mac` | SSH SHA-1 message authentication | Broken today, not approved, P1 |
| `vpn-small-dh-group` | Phase 1 Diffie-Hellman group 2 or 5 | Broken today, not approved, P1 |
| `vpn-small-dh-group-phase2` | Phase 2 Diffie-Hellman group 2 or 5 | Broken today, not approved, P1 |
| `vpn-sha1-integrity` | SHA-1 for phase 1 integrity | Broken today, not approved, P1 |
| `vpn-sha1-integrity-phase2` | SHA-1 for phase 2 integrity | Broken today, not approved, P1 |
| `rsa-1024` | 1024-bit RSA key | Broken today, not approved, P1 |
| `sha1-signature` | Certificate signed with SHA-1 or MD5 | Broken today, not approved, P1 |
| `tls-no-forward-secrecy` | Cipher suite with RSA key exchange | Weak, not approved (ISM-1453) |
| `tls-1-2-load-balancer` | Application or Network Load Balancer policy accepts TLS 1.2 | Weak, not approved (ISM-1139) |
| `tls-1-2-classic-load-balancer` | Classic Load Balancer policy accepts TLS 1.2 | Weak, not approved (ISM-1139) |
| `tls-1-2-cloudfront` | CloudFront minimum version is TLS 1.2 | Weak, not approved (ISM-1139) |
| `tls-1-2-api-gateway` | API Gateway minimum version is TLS 1.2 | Weak, not approved (ISM-1139) |
| `tls-cipher-not-aes-gcm` | Cipher suite that is not AES-GCM | Weak, not approved (ISM-1369) |
| `vpn-ikev1` | Tunnel permits IKEv1 | Weak, not approved (ISM-1233) |
| `classical-ok` | Anything else (catch-all) | OK |

### 7.5 Facts the rules depend on that AWS does not return

Two facts come from hand-checked tables in `lib/aws/tls-policies.ts`, not from an API:

- **Load balancer key exchange groups.** `DescribeSSLPolicies` returns protocols and
  ciphers but not groups. The table maps each policy with PQ in its name to hybrid
  groups or to ML-KEM-1024 alone, and the collector copies the result into the
  finding. A PQ-named policy missing from the table is reported by
  `unlisted-elb-pq-policy` for a check by hand; it is never guessed.
- **CloudFront TLS 1.3-only policies.** Used by the readiness figure.

Both carry the date they were checked (`TLS_POLICY_GROUPS_CHECKED_ON`). Security
policy names quoted in rule text were checked on the date in the rules file header
(`awsNamesCheckedOn`). Re-check all three when AWS adds or renames a policy.

### 7.6 Readiness figures

Both figures are defined in `lib/readiness.ts` and nowhere else. They read findings
and assessments; they are not rules.

**Key exchange (the headline).** The percentage, rounded down, of in-transit endpoints
(load balancer listeners, CloudFront distributions, API Gateway domains, VPN tunnels
and Transfer Family servers) that are post-quantum ready. An endpoint is ready when
its quantum status is hybrid or post-quantum and none of these holds:

- it permits ML-KEM-512;
- it is a TLS endpoint whose lowest accepted version is not TLS 1.3 (for CloudFront,
  any policy other than a TLS 1.3-only one);
- it is a VPN tunnel without an ML-KEM round required on both phase 1 and phase 2.

The dial lists how many endpoints missed for each reason.

**Signatures and certificates.** The percentage, rounded down, of customer-managed
signing keys, certificates and certificate authorities that use ML-DSA-65 or
ML-DSA-87. AWS-managed certificates are counted separately and left out of the
percentage, because the customer cannot change their algorithm.

### 7.7 How to change a rule

1. Edit or add the rule in `lib/rules/default.yaml`. Put a specific rule above any
   general rule that would also match the same finding.
2. Add or update its fixture in `tests/rules/engine.test.ts`. A test fails if any rule
   has no fixture, so a new rule cannot ship untested.
3. If the rule needs a fact no collector records, add the field to the collector's
   `details` and cover it in `tests/aws/collectors.test.ts`.
4. If the change names an AWS policy, key spec or method number, check it against the
   current AWS documentation and update `awsNamesCheckedOn`.
5. Run `npm run lint`, `npm run typecheck` and `npm test`.

> The rules were compared with the ASD Information Security Manual (December 2026)
> on 15 December 2026, but the owner has not signed them off. `ismVersion` and
> `ismCheckedOn` in the file header stay empty until that is done, and every output
> says the statuses are provisional until then. Only the owner sets those two fields.

## 8. Outputs

All four outputs are built in the browser from the findings in memory.

| Output | How it is built |
| --- | --- |
| Dashboard | Readiness dial, the signatures figure, priority actions, assets against the ISM, assets by status, key exchange seen in CloudTrail, a filterable findings table, and coverage gaps |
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

344 automated tests run on every push. They include:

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

- It reads configuration, not traffic. An endpoint counted as ready only uses
  post-quantum key exchange with clients that support it.
- It covers the AWS services listed in section 6. Cryptography inside applications,
  on EC2 instances and containers, and in third-party products is not seen.
- It scans one AWS account at a time.

**Not yet done**

- Owner sign-off of the rules file against the ISM.
- A scan of a real account.
- The automated end-to-end browser test.

**Open decisions**

- Legal owner of the repository, and the licence.
- Product name and domain. A Clerk production instance needs the domain.
- Default classification marking for reports.
- Whether hosting on platforms headquartered in the United States is acceptable for
  the intended clients. A self-hosted design may be required for government use.
- Moving the Vercel project to a company team on a paid plan.
