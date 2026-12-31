# portfolio

lives at [pybash.xyz](https://pybash.xyz)

## Development

Needs Node.js 22.23.4+ (Astro's minimum) and Bun.

```sh
bun install
cp .env.example .env.local   # fill in the secrets
bun run dev                  # http://localhost:4321
```

Astro + React + Tailwind, deployed to Vercel. `/` is the desk; `/inspo` is the
inspiration board. The board's items live in PostgreSQL (`inspo` schema), and
its uploads live in S3. Vercel's edge caches the page and the public list of
items until one is added or deleted, and resizes the card images
(`src/lib/thumbnails.ts`). The owner signs in through Authentik to add or delete
items. Deleting one also deletes its files and their thumbnails on Vercel;
anything that fails is retried while the owner has the deployed board open. A
CDN in front of the bucket may keep a deleted file for up to a day. The ticket's visitor count uses
CountAPI, asked once per browser on the homepage; after that the ticket keeps the
number it was given. Visits to the dev server and
preview deployments aren't counted. The desk renders
without waiting for the counter; the ticket starts with a numeric fallback.

## Database

Schema changes go through Drizzle: edit `src/server/db/schema.ts`, then

```sh
bun run db:generate   # write the SQL migration into drizzle/
bun run db:migrate    # apply it (needs DATABASE_MIGRATION_URL in .env.migrations.local)
```

If migrating stops without "migrations applied successfully", it failed:
drizzle-kit doesn't print why, so check the URL, password and certificate.

`bun run db:studio` opens the data for inspection.

On a new database, create the site's own login (the one in `DATABASE_URL`), run
the migrations, then give it access once, as the user that runs migrations:

```sql
GRANT USAGE ON SCHEMA inspo TO portfolio_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA inspo TO portfolio_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA inspo TO portfolio_app;
-- and to tables that later migrations add
ALTER DEFAULT PRIVILEGES IN SCHEMA inspo GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO portfolio_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA inspo GRANT USAGE, SELECT ON SEQUENCES TO portfolio_app;
```

## Rendered hardware

The pen and breadboard sprites in `public/hardware/` are Blender renders. The
scripts that made them are in the git history: `scripts/pen-render/` and
`scripts/breadboard-render/` at commit `3bab8af`.

## Fonts

The fonts in `public/fonts/` are cut down to Latin characters. Any others show in
a fallback font.
