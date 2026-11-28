-- "Too many filters" trade search failures by part of the app (app 0.5.10+), plus how many the app
-- fixed by dropping filters itself. Counts per install per day only, never the search.
-- The worker also makes this table itself the first time it's needed, so applying it is optional:
-- npx wrangler d1 migrations apply poe-upgrade-stats --remote -c wrangler.site.jsonc
CREATE TABLE IF NOT EXISTS trade_complex (
  day TEXT NOT NULL,
  install TEXT NOT NULL,
  gear INTEGER NOT NULL DEFAULT 0,
  pob INTEGER NOT NULL DEFAULT 0,
  spend INTEGER NOT NULL DEFAULT 0,
  price INTEGER NOT NULL DEFAULT 0,
  similar INTEGER NOT NULL DEFAULT 0,
  weights INTEGER NOT NULL DEFAULT 0,
  saved INTEGER NOT NULL DEFAULT 0,
  other INTEGER NOT NULL DEFAULT 0,
  fixed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, install)
);
