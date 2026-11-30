# Organization logo storage

## Required setup

Connect a private bucket in the Replit **App Storage** tool and make it the
project's default. The official `@replit/object-storage` SDK uses Replit-managed
authentication; no access keys or public bucket permissions are required.
Keep that bucket connected when publishing or restarting the application.
Do not change the default bucket without moving its objects.

Files are stored under `organization-logos/<organization ID>/<random ID>.<type>`.
The database stores a stable authenticated application URL, not a filesystem
path or expiring signed URL. Browser access requires a session whose organization
currently references that exact URL. Only administrators can upload, replace,
migrate, or remove logos; ordinary members can view their organization's logo.
DOCX generation loads the bytes from the same private storage.

## Existing local logos: migrate BEFORE replacing the old instance

Runtime files cannot be recovered from a new instance if the old disk has
already disappeared. Existing database references are intentionally preserved.

- In **Settings → Organization**, administrators see a local-storage warning and
  **Move existing logo to safe storage**. This copies the existing image into
  App Storage and updates the reference only after upload succeeds.
- For all organizations on an instance that still has the files, run:

  ```sh
  npx tsx scripts/migrate-logos.ts
  ```

  The script exits nonzero for unresolved files, preserves their references,
  leaves original files intact, and is safe to retry. Run it on the old instance,
  not only on an empty replacement instance. It is deliberately not a build step.
- If an old file is missing, upload the logo again or explicitly remove it in
  settings. No reference is silently cleared. A report with an unreadable saved
  logo fails with an actionable message rather than silently losing branding.

Legacy `/uploads/logos/...` reads remain authenticated and organization-checked
until migration. The runtime uploads directory is no longer publicly served.

## Failure and concurrency behavior

Replacement uploads the new image before an atomic database reference swap.
An upload/database failure preserves the previous logo; a concurrent edit
returns a conflict rather than overwriting someone else's change. Unused newly
uploaded images are removed after a failed swap. Removal revokes application
access before deleting the object. If cleanup fails, the response warns the
administrator and the server logs the failure; the obsolete image remains
private and inaccessible through the application.

## Verification

```sh
npx vitest run tests/integration/logos.test.ts tests/unit/ghg-report-generator.test.ts tests/integration/routes-coverage.test.ts
npm run check
npm run build
```

Tests cover upload validation, role/tenant isolation, replacement, deletion,
failure preservation, conflicts, legacy migration/missing files, fresh storage
instances, and actual image bytes in DOCX cover/header output.

With the real bucket connected, verify an upload and DOCX download, restart the
app, and verify the same image and report again. A second organization must not
read the saved URL. A clean built application must use the same connected bucket
and database and must not require any `uploads` files. Actual publishing is a
separate operator action, not part of fork validation.
