# Free closed beta

## Current product rules

- The beta is free, without a payment card or automatic paid enrollment.
- `BETA_MODE` defaults to enabled in development and production. Tests exercise
  the retained paid behavior unless they explicitly enable beta mode.
- Beta access bypasses subscription requirements, not authentication,
  organization ownership, or admin/editor/viewer permissions.
- Effective beta plan capacity includes all product features without changing
  stored Stripe customers, subscriptions, tiers, or statuses. No checkout or
  billing-portal sessions can be created while beta mode is enabled.
- Production signup requires an exact approved address in `BETA_ALLOWED_EMAILS`
  or a valid, unused team invitation matching the supplied email.
- Email verification is required before production workspace access.
- Demo accounts and preview sign-in are development-only. Existing demo accounts
  cannot authenticate or restore sessions in production.

## Before inviting customers

1. Add approved tester addresses to the **production** environment variable
   `BETA_ALLOWED_EMAILS` as a comma-separated list. Keep actual addresses out of
   source files. An empty list blocks new organizations; team invitations can
   still be accepted with their matching email.
2. After the published hostname is known, set production `APP_URL` to its exact
   HTTPS origin. Email links fail explicitly without this configuration.
3. Configure `EMAIL_FROM` to a sender permitted by the existing SMTP account.
   Generic SMTP credentials are already supported; SendGrid is optional.
   Test verification, invitation, and password-reset delivery with a mailbox
   you control. The automated suite does not prove inbox delivery.
4. Provision the production database (the Render blueprint creates one) and
   turn on its backups. The server loads the emission-factor library on first
   start, and `npm run db:push` runs before every start to sync the schema.
   Data from the old Replit database does not move automatically; testers on
   the new host start with fresh accounts.
5. Set `ANTHROPIC_API_KEY` if testers should use PDF import and the in-app
   assistant. Without it those two features answer with a clear "unavailable"
   message and everything else works.
6. Review the beta terms/privacy notice and choose your customer support,
   feedback, data-deletion, and incident-response contacts/process.
7. Deploy only after the preceding setup and a two-organization access check:
   sign up two testers in different organizations and confirm neither can see
   the other's clients, projects or logo.

## Preview

`npm run preview` builds the browser client and serves the bundled assets
instead of Vite's development modules. The server stays in development mode,
so both sample workspaces remain available. Rerun it after changing client
code; `npm run dev` gives live reload.

On the landing page, find **Development preview** and choose **Preview
consultant workspace** or **Preview business workspace**. These are real
development demo sessions, not production authentication bypasses, and they
do not exist when `NODE_ENV=production`. You can also register a fresh
development account without Stripe.

## Checks

```sh
npx tsc --noEmit --incremental false
npx vitest run --coverage
npm run build
node scripts/smoke-production.mjs
```

Run test workflows sequentially. Each database-backed test run now cleans up
only its own users, rather than deleting users from concurrent runs.

## Known operational limits

- Request throttles are per application instance. They provide a first layer
  for the small beta, not a distributed rate-limit guarantee. Review shared
  enforcement before scaling or increasing AI/import traffic.
- Organization logos live in the Postgres database (`stored_objects`), so they
  follow database backups. Logos uploaded on Replit must be re-uploaded. See
  `LOGO_STORAGE.md`.
- The frontend bundle remains large. Check loading behavior on testers'
  networks; performance optimization is separate from correctness.
- Beta mode prevents new in-app billing operations; it does not cancel any
  subscription that may already exist independently in Stripe.
