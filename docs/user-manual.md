# Lattice: user manual

How to scan an AWS account for post-quantum readiness and take away the results.

| | |
| --- | --- |
| Version | 0.1.0 |
| Date | 14 December 2026 |
| Status | Proof of concept |

## 1. What Lattice does

Lattice reads the cryptographic settings of one AWS account and tells you:

- where encryption, keys and certificates are used,
- which of them a future quantum computer could break,
- what to change first.

It only reads settings. It cannot change anything in your account, and it never reads
keys, secrets or your data.

One scan gives you four things: a dashboard, a printable report, a CycloneDX
inventory file (JSON) and an Excel workbook.

## 2. Before you start

You need:

- **An invitation.** Sign-up is limited to invited email addresses.
- **Permission to create an IAM role** in the AWS account you want to scan.
- **A current browser.** Use Chrome or Edge (version 131 or later) if you want page
  numbers and a classification marking on the printed report.
- **About 15 minutes** the first time, mostly to create the role. How long a scan
  takes depends on the size of the account and the regions you choose.

> **Results are not saved.** They live in your browser tab only. If you close or
> reload the tab, they are gone and you must scan again. Download what you need
> before you leave.

## 3. The steps at a glance

1. Sign in.
2. Connect your AWS account by creating one read-only role.
3. Run a scan.
4. Read the results.
5. Download the inventory and print the report.

## 4. Sign in

1. Open the site and choose **Sign in**.
2. Sign in, or create your account with the email address that was invited.

You land on the **Connect** screen. The menu at the top has four screens:
**Connect**, **Scan**, **Results** and **Report**.

## 5. Connect your AWS account

You do this once per AWS account. You create a role named `CryptoDiscoveryReadOnly`
that Lattice is allowed to use.

### Step 1: Note your details

The Connect screen shows two values. Use the copy buttons.

| Value | What it is |
| --- | --- |
| Your external ID | An identifier that belongs to you alone and never changes. It stops anyone else from using your role through Lattice. It is not a password. |
| Tool role ARN | The identity Lattice uses in AWS. Your role will trust this and nothing else. |

### Step 2: Create the role

Choose one of two ways.

**With CloudFormation (quicker)**

1. Choose **Open in CloudFormation**, or **Download the template** and upload it in
   the CloudFormation console.
2. Enter the two values from step 1 when asked.
3. Tick the box acknowledging that the stack creates an IAM role, and create the
   stack.
4. When the stack is complete, copy the role ARN from its **Outputs** tab.

**By hand in IAM**

1. In the IAM console, create a role and choose **Custom trust policy**.
2. Paste the **Trust policy** shown on the Connect screen. It already contains your
   two values.
3. Create a policy from the **Permissions policy** shown on the screen and attach it
   to the role.
4. Name the role exactly `CryptoDiscoveryReadOnly`.
5. Copy the role's ARN. It looks like
   `arn:aws:iam::123456789012:role/CryptoDiscoveryReadOnly`.

### Step 3: Check the role

1. Paste the role ARN into **Role ARN** and choose **Check role**.
2. Lattice shows the AWS account number that answered.
3. If it is your account, choose **Yes, this is my account**. If not, choose
   **No, change the role**.
4. Choose **Set up a scan**.

### If the check fails

| Message | What to do |
| --- | --- |
| That is not a CryptoDiscoveryReadOnly role ARN | Check the ARN. The role must have exactly that name. |
| The role could not be assumed | Check that the role exists, that its trust policy names the tool role ARN, and that the external ID matches yours exactly. A new role can take a minute to become usable. |
| The role answered from a different account | The ARN's account number is wrong. Copy the ARN again. |
| This site has not been given its AWS identity yet | The site is not ready for live scans. Contact the person who invited you. |

### Removing access

Delete the `CryptoDiscoveryReadOnly` role, or its CloudFormation stack, at any time.
Lattice can no longer reach the account from that moment.

## 6. Run a scan

1. Open **Scan**. Lattice lists the regions enabled in your account.
2. Tick the regions to scan. Use **Select all** or **Clear** to change them quickly.
   CloudFront and S3 are account-wide and are always included.
3. Choose how much **CloudTrail history to read**: the last 7, 30 or 90 days. This
   shows which key exchange your callers actually used. A longer period takes longer.
4. Choose **Start scan**.

### While it runs

A grid shows each service in each region as it is read. Above it are running totals:
assets found, regions finished and services not read.

- You can keep the tab open in the background. Do not close or reload it.
- **Stop scan** ends the scan early. What has been found so far is kept and marked as
  a stopped scan.
- A service that cannot be read is marked in the grid and the scan carries on.

### When it finishes

The heading changes to **Scan complete**. Open **Results**.

To run another scan, choose **Discard and scan again**. This throws away the current
results, so download anything you need first.

You can start 20 scans a day. The count resets at midnight UTC.

## 7. Read the results

### Readiness

The dial at the top is the headline figure: the percentage of your in-transit
endpoints that offer post-quantum key exchange and accept nothing older than TLS 1.3.
In-transit endpoints are load balancer listeners, CloudFront distributions, API Gateway
custom domains, VPN tunnels and Transfer Family servers.

Under the dial, **Not ready** lists why endpoints missed. API Gateway domains are
**counted separately** and are not in the percentage, because AWS offers no setting that
would make them ready. They still appear in the findings, and you should still choose a
policy with `PQ` in its name where you can. Those policies also accept TLS 1.2, which the
ISM does not approve, so record that gap in your transition plan.

Beside it are counts of what was found, including how many endpoints are
internet-facing and how many settings are broken or deprecated today.

### Priority actions

The short list of what to fix first, ordered by priority.

| Priority | What it covers | Why |
| --- | --- | --- |
| 1 | Internet-facing endpoints with classical key exchange, and anything broken today | Traffic recorded now can be decrypted later. Exposure is greatest on the internet. |
| 2 | Internal and VPN endpoints with classical key exchange | The same risk, with less exposure. |
| 3 | Classical signatures and certificates | These must change before a quantum computer exists, but cannot be attacked in hindsight. |
| 4 | Symmetric and hash settings below the long-term bar, and items for information | Lowest urgency. |

### Quantum status

Every asset has one status. Each is shown with a symbol as well as a colour.

| Symbol | Status | Meaning |
| --- | --- | --- |
| ▲ | Quantum-vulnerable | Relies on RSA, Diffie-Hellman or elliptic curves. |
| ◆ | Hybrid post-quantum | Offers a key exchange that combines a classical algorithm with ML-KEM. |
| ● | Post-quantum | Uses ML-KEM or ML-DSA. |
| ■ | Symmetric, adequate | For example AES-256. |
| ▽ | Symmetric, below long-term bar | For example AES-128 or SHA-256. |
| ? | Not classified | No rule matched, or nothing is encrypted. |

### The rest of the dashboard

- **Assets by quantum status:** assets per service, split by status.
- **Key exchange your callers used:** taken from CloudTrail. It shows what clients
  negotiated when calling AWS APIs. This can lag behind what your endpoints offer,
  because a client must also support post-quantum key exchange to use it.
- **Findings table:** every asset, with its region, algorithm or policy, status and
  priority. Filter it by service, priority or status.
- **Coverage and limits:** anything that was not read. Items listed here are missing
  from the figures, so check this section before relying on a number.

### Two cautions

- If the dashboard says the rules have not been checked against the ASD Information
  Security Manual, treat every status as provisional.
- If it says **Demonstration data**, you are looking at a made-up example account,
  not yours.

## 8. Download the inventory

Under **Download the inventory** on the Results screen:

| Button | You get | Use it for |
| --- | --- | --- |
| **Download CBOM (CycloneDX JSON)** | A CycloneDX 1.6 cryptographic bill of materials | Loading into other tools; a formal record of the inventory |
| **Download Excel workbook** | The same inventory as a workbook with sheets for Cover, Algorithms, Keys, Certificates, Protocols and Coverage | Reading, filtering and sharing |

Files are named `<account>_cbom_<date>_v<version>`, ending in `.cdx.json` or `.xlsx`.

Both files are built in your browser. Nothing is uploaded. The JSON file is checked
against the CycloneDX schema before it downloads, and a SHA-256 value is shown beside
each button so that you can later confirm a file has not been altered.

## 9. Print the report

1. Open **Report**, or choose **Open the printable report** on the Results screen.
2. If your organisation needs one, type a **classification marking**. It is printed
   at the top and bottom of every page. Leave it empty for none.
3. Choose **Print or save as PDF**.
4. In the print window, choose A4 and keep background graphics on. To make a PDF,
   choose **Save as PDF** as the printer.

The report contains: a cover, a contents page with links, an executive summary, why this matters, readiness at a
glance, priority actions, findings by service, coverage and limits, the method, and
an appendix listing every asset.

## 10. What Lattice does and does not see

**It reads** settings for KMS keys, ACM certificates, private certificate
authorities, load balancers, CloudFront, API Gateway custom domains, Site-to-Site
VPN, RDS and Aurora, S3 default encryption, Transfer Family, and recent CloudTrail
management events.

**It does not see:**

- cryptography inside your applications, or on servers and containers,
- third-party products and other cloud providers,
- other AWS accounts (scan each one separately),
- actual traffic. An endpoint that offers post-quantum key exchange only uses it with
  clients that also support it.

Treat the result as a strong starting inventory, not a complete one.

## 11. Privacy and security

- **Read-only.** The role allows only list, describe and get operations.
- **No keys or secrets.** Lattice never asks for an AWS access key and never reads
  key material or secret values.
- **Not stored.** Findings go straight to your browser. The server keeps none.
- **What is kept:** your sign-in account, your external ID, the role ARN you last
  checked, and a count of today's scans.
- **What is logged:** who scanned which account and when, and how many AWS calls were
  made. Never what was found.
- **Traceable.** Every call Lattice makes appears in your own CloudTrail under a
  session name beginning with `lattice-`.

## 12. Troubleshooting

| What you see | What to do |
| --- | --- |
| "There are no results in this tab" | The tab was closed or reloaded, or no scan has run. Run a scan. |
| "No verified role is saved" | Complete the Connect steps first. |
| "The account's regions could not be listed" | Check that the role still exists, then reload the page. |
| "You have reached today's scan limit" | Wait until midnight UTC. |
| A service is marked as not read | The role may be missing a permission, or the service is not available in that region. Compare the role's policy with the one on the Connect screen. |
| "The file could not be built in this browser" | Try a current version of Chrome, Edge or Firefox. |
| No page numbers or marking on the printed report | Print from Chrome or Edge 131 or later. |
| Colours are missing in the printed report | Turn on background graphics in the print window. |

## 13. Glossary

| Term | Meaning |
| --- | --- |
| Post-quantum cryptography | Algorithms designed to resist attack by a quantum computer. |
| ML-KEM, ML-DSA | The post-quantum standards for key exchange and for signatures. |
| Hybrid key exchange | A key exchange that combines a classical algorithm with a post-quantum one. |
| Harvest now, decrypt later | Recording encrypted traffic today in order to decrypt it once a quantum computer exists. |
| CBOM | Cryptographic bill of materials: a structured list of the cryptography in use. |
| CycloneDX | An open standard format for bills of materials. |
| External ID | A value in a role's trust policy that ties the role to one user of a service. |
| ARN | Amazon Resource Name: the unique name of an AWS resource. |
| ISM | The Australian Signals Directorate's Information Security Manual. |
