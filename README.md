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
its uploads live in S3. Vercel's edge caches the page and resizes its card images
(`src/lib/thumbnails.ts`). The owner signs in through Authentik to add or delete
items. The ticket's visitor count uses CountAPI in the background and counts a
browser once while its cookie remains available. The desk renders without
waiting for the counter; the ticket starts with a numeric fallback and uses a
locally cached count on return visits.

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

The fonts in `public/fonts/` are cut down to Latin characters. Helvetica Now
Regular also keeps its full file, which loads only for characters the cut lacks
(the inspo board can hold any name). After changing it, re-cut it (needs uv):

```sh
uv run scripts/subset-fonts.py
```
