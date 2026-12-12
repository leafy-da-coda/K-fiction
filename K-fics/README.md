# K-fics

A story-reading and publishing site built as a vanilla-JavaScript multipage app with Vite. Supabase Auth handles accounts; Supabase Postgres and its Data API store shared stories, chapters, and library entries. Row Level Security (RLS) protects author drafts and reader libraries.

## Before using the site

1. Copy the SQL from `supabase/schema.sql` into **Supabase Dashboard → SQL Editor → New query**, then run it. It creates the required tables and access rules but adds no example stories.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in your local `.env.local` or your host's build settings. Use your project's base URL without `/rest/v1/`. The publishable key is browser-safe; never use a secret/service-role key in this site.
3. For public client email confirmation and password resets, configure custom SMTP in Supabase Auth. Supabase's built-in email sender only supports testing with organization email addresses.

For the full beginner steps, see [`SUPABASE_CLOUDFLARE_SETUP.md`](./SUPABASE_CLOUDFLARE_SETUP.md).

After the role and Overwrite migrations are installed, apply `supabase/xp.sql` to enable XP. A book earns 20 XP the first time it is published and each chapter earns 5 XP once; existing published books and chapters are included in the one-time backfill. Profile XP is public, while changes are restricted to Overwrite RPCs and owner-only admin RPCs.

## Development and deployment

- `pnpm dev`: start the Manus Preview development server on port 3000.
- `pnpm build`: build the static Vite site to `dist/public` for Cloudflare Pages.
- Cloudflare Pages build command: `pnpm build`.
- Cloudflare Pages output directory: `dist/public`.
- `pnpm check`: run a JavaScript syntax sweep and the Vitest regression suite.
- `pnpm test`: run the existing test suite.

The Cloudflare deployment is static; Supabase provides sign-in and shared data. The user connects GitHub and deploys to Cloudflare themselves. This project is set up to launch empty and does not seed stories or chapters.

## Kobo-friendly client

The client is intentionally built from semantic HTML, the existing CSS system, and Kobo-conscious vanilla JavaScript in `client/public/`. It does not use React or TypeScript. The client talks directly to Supabase Auth and the PostgREST API using the browser-safe publishable key.

Set these build variables before running `pnpm build`:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

With those values present, the client supports sign-in, published-story loading, search/filtering, story and chapter loading, library saves, reading-progress updates, and saving a new draft with its first chapter. Supabase Row Level Security remains the authorization boundary; never place a service-role key in the client.
