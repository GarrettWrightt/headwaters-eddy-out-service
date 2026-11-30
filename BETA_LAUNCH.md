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
4. Review the production database schema in publishing, required secrets,
   reference emission-factor data, and production database recovery settings.
   A source ZIP does not contain database rows.
5. Review the beta terms/privacy notice and choose your customer support,
   feedback, data-deletion, and incident-response contacts/process.
6. Publish only after the preceding setup and a two-organization access check.
   No publishing is performed by the beta preparation changes.

## Preview

The workspace Run button uses `npm run preview`: it builds the browser client
and serves bundled assets instead of Vite's development-module requests.
The server remains in development mode, so both sample workspaces remain
available and production-only signup restrictions are unchanged.
After changing client code, rerun the workflow to rebuild it. `npm run dev`
remains available for live-reload development.

Use the workspace Run button. Near the top of the beta landing page, find
**Development preview** and select either **Preview consultant workspace** or
**Preview business workspace**. These are real development demo sessions, not
production authentication bypasses. You can also register a fresh development
account without Stripe.

If the embedded preview does not retain sign-in in your browser, use
**Open preview in a new tab** in the same section. Development preview sessions
use secure partitioned cookies; production retains its separate cookie policy.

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
- Organization logos require a connected, private default **App Storage** bucket.
  Use the same bucket for development and publishing; do not replace the default
  bucket without migrating its objects. New uploads do not use runtime disk.
  See `LOGO_STORAGE.md` for existing-logo migration and verification.
- The frontend bundle remains large. Check loading behavior on testers'
  networks; performance optimization is separate from correctness.
- Beta mode prevents new in-app billing operations; it does not cancel any
  subscription that may already exist independently in Stripe.
