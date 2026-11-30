# Organization logo storage

## Where logos live

Logos are stored in the application's PostgreSQL database, in the
`stored_objects` table (`server/object-store.ts`). This replaced the Replit App
Storage bucket, so a deployment needs only `DATABASE_URL`: no bucket, no access
keys, no persistent disk. Back up the database and you back up the logos.

Objects use the key `organization-logos/<organization ID>/<random ID>.<type>`.
The `organizations.logo_url` column stores a stable authenticated application
URL, never a filesystem path or signed URL. A browser can read a logo only with
a session whose organization currently references that exact URL. Only
administrators can upload, replace, migrate or remove logos; members can view
their organization's logo. DOCX generation reads the bytes from the same table.
Uploads must be JPG, PNG, GIF or BMP and under 5 MB.

## Logos from the Replit deployment

Logos uploaded on Replit sit in the Replit bucket and do not move with the
code or a database export. After you move to a new host, administrators
re-upload their logo in **Settings → Organization**. Reports for an
organization whose saved logo cannot be read fail with a clear message asking
for a new upload.

## Legacy local files

Very early builds saved logos under `/uploads/logos/...` on local disk. Those
references still read through the same authenticated, organization-checked
route. On an instance that still has the files, move them into the database:

```sh
npx tsx scripts/migrate-logos.ts
```

The script leaves original files intact, preserves references it cannot
resolve, exits nonzero for anything unresolved, and is safe to retry.
Administrators can also click **Move existing logo to safe storage** in
**Settings → Organization**.

## Failure and concurrency behavior

Replacement uploads the new image before an atomic database reference swap.
A failed upload or database write keeps the previous logo; a concurrent edit
returns a conflict instead of overwriting someone else's change. Removal revokes
application access before deleting the stored bytes.

## Verification

```sh
npx vitest run tests/integration/logos.test.ts tests/integration/object-store.test.ts tests/unit/ghg-report-generator.test.ts
```

`object-store.test.ts` runs against the live database in `DATABASE_URL`.
