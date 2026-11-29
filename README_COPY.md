# Nematollah Store Suite — full source copy

Exported 20 November 2026. All 147 application source files match production deployment `dpl_BHeYHUKTSnBCZynQbGXgqsYd2ZKv` byte for byte. This README, `.env.example`, and `EXPORT_INFO.json` are additional handover files.

Live app: https://nematollah-store-suite-kappa.vercel.app

## Included

- React frontend, Express/tRPC backend, shared business rules and tests.
- Drizzle database schema, all five SQL migrations, and migration metadata.
- Administrator bootstrap script, dependency lockfile, dependency patch, and Vercel configuration.

Production passwords, session secrets, database records, browser-local records, installed dependencies, and generated build outputs are not included. The running Vercel project retains its configured secrets. This is a complete source copy, not a backup of live data.

## Run locally

Use Node.js 22 and pnpm 10.4.1. On Windows, use WSL or Git Bash for the package scripts, which use POSIX environment-variable syntax.

1. Extract this folder and open a terminal in it.
2. Install dependencies with the pinned package manager:

   ```sh
   npx --yes pnpm@10.4.1 install --frozen-lockfile
   ```

3. Copy `.env.example` to `.env`. Set `DATABASE_URL` to your MySQL/TiDB connection URI. For TiDB, retain TLS certificate verification as shown in the example. Generate a fresh JWT secret:

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

4. For a NEW database only, create an empty database using your provider console and apply the included migrations with a database account that has schema-management privileges:

   ```sh
   node --env-file=.env node_modules/drizzle-kit/bin.cjs migrate
   ```

   The live `nematollah` database already has all five migrations applied and recorded. Its application database user has only SELECT, INSERT, UPDATE, and DELETE permissions. Use separate administrative credentials for schema changes.

5. For a NEW database without an administrator, temporarily set `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` in `.env`, then run:

   ```sh
   npx --yes pnpm@10.4.1 exec tsx scripts/bootstrap-first-admin.ts
   ```

   Remove the bootstrap credentials afterward. The script refuses to run when an administrator already exists. Use a unique password of at least 12 characters.

6. Start development:

   ```sh
   npx --yes pnpm@10.4.1 dev
   ```

   Open the localhost address printed by the server (normally http://localhost:3000).

## Build and validate

```sh
npx --yes pnpm@10.4.1 check
npx --yes pnpm@10.4.1 test
npx --yes pnpm@10.4.1 build
npx --yes pnpm@10.4.1 start
```

These are the project's provided commands. The export was checked for source integrity; no new code changes or fresh full test-suite run were performed for this packaging request.

## Deploy on Vercel

Import this project with Node.js 22, install using pnpm 10.4.1, and configure `DATABASE_URL` and `JWT_SECRET` as server-side secrets. The included `vercel.json` sets the build command, output directory, and API rewrites. Redeploy after setting environment variables. `/api/health` checks the API process; `/api/ready` checks session configuration and the authentication database.

## Current limitations

The production connection, administrator login, session persistence, authorization checks, logout/session revocation, and database write/read rollback test passed on 20 November 2026.

The store interface still uses browser localStorage for products, repairs, employee records, contacts, invoices, and sales. Some dashboard information is seeded or static. Those screens are not fully connected to the database, even though backend catalog and sales endpoints exist. Their data does not automatically synchronize between devices or users. This version is not ready for real business use without completing that integration and testing the business workflows.

Optional Manus OAuth and Forge/AI integrations require their own service configuration; local email/password login does not require them. No availability of those optional services is asserted by this copy.
