# Cryptographic discovery tool (hosted proof of concept)

A web application that reads cryptographic settings from an AWS account through a
read-only cross-account role and produces a post-quantum readiness dashboard, a
printable report, and a CycloneDX cryptographic bill of materials (JSON and Excel).

Status: milestone M0 (scaffold) only; no application features yet. See `BUILD_SPEC.md` for the build specification and
`CLAUDE.md` for the rules Claude Code follows in this repository.

## How access works

- Users sign in with Clerk.
- Each user creates a role named `CryptoDiscoveryReadOnly` in their AWS account using
  `policies/aws-readonly-policy.json` and the trust policy in
  `policies/aws-trust-policy.template.json`.
- The application assumes that role with the user's external ID. No AWS keys are
  entered into the site, and scan results are not stored on the server.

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
