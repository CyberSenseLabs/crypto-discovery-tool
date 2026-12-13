# Working rules for Claude Code in this repository

Read `BUILD_SPEC.md` first. It is the source of truth for scope and order of work.

## Hard rules

- The tool is **read-only** against AWS. Never add a call that creates, changes or
  deletes anything, or that returns key or secret values. See section 3 of the spec.
- **No AWS access keys anywhere**: not in code, environment variables, fixtures or
  the interface. AWS access is by Vercel OIDC and cross-account role only.
- **No server-side storage of scan results.** Do not add a database, blob store or
  cache for findings. If a task seems to need one, stop and ask.
- **Logs never contain findings**, customer resource identifiers or credentials.
- Every API route checks the Clerk session server-side. The external ID comes from
  Clerk private metadata, never from the request.
- Never run a scan against a real AWS account yourself. Tests use mocks and fake
  account ID `123456789012`. Live scans are done by the repository owner.
- Do not create accounts, accept terms, install Marketplace integrations, deploy to
  production or change DNS without the owner's explicit go-ahead in the session.
  Preview deployments are fine once the owner has linked the Vercel project.
- Never commit `.env*` files or anything pulled by `vercel env pull`.

## How to work

- Follow the milestones in section 13 in order. Finish and test one before the next.
- Read the Next.js docs bundled in `node_modules/next/dist/docs/` before writing
  Next.js code. This is Next.js 16: the interception file is `proxy.ts`.
- Use the Vercel plugin skills (`vercel:auth`, `vercel:marketplace`,
  `vercel:vercel-functions`, `vercel:env-vars`, `vercel:deployments-cicd`) and the
  `frontend-design` skill where they apply.
- Check current docs for Clerk v7, the Vercel OIDC to AWS helper, CycloneDX
  `cryptoProperties`, and AWS post-quantum policy and key spec names. Do not rely on
  memory for these.
- Run lint, type-check and tests before saying a milestone is done.
- Small commits with plain messages. Do not push or open pull requests unless asked.
- If a spec item is ambiguous or looks wrong, stop and ask.

## Commands

```
npm install
npm run dev
npm run lint
npm run typecheck
npm test
```
