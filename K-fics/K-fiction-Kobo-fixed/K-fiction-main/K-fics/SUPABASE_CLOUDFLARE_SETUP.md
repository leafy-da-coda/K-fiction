# K-fics: Supabase + Cloudflare Pages setup

## Supabase database

1. In Supabase, open **SQL Editor** and choose **New query**.
2. Open `supabase/schema.sql` from this project, copy all of it into the query editor, and click **Run**. It creates the empty K-fics tables and row-level security policies; it does not insert sample stories.
3. Check **Authentication → Sign In / Providers** and ensure Email is enabled. For real visitors to confirm sign-ups or reset passwords, configure a custom SMTP sender under **Authentication → SMTP Settings**. Supabase's built-in sender is for testing and only delivers to emails belonging to the project's organization. Do not disable confirmation for a public launch unless you knowingly accept unverified email accounts.
4. Under **Authentication → URL Configuration**, add the Cloudflare Pages site URL to **Site URL** and **Redirect URLs**. Add your preview URL too if you use Cloudflare preview deployments.

## Cloudflare Pages build settings

- Framework preset: **Vite**
- Build command: `pnpm build:static`
- Build output directory: `dist/public`
- Root directory: `/`
- Environment variables (Production, and Preview if wanted):
  - `VITE_SUPABASE_URL` = `https://YOUR_PROJECT_REF.supabase.co` (the base URL, without `/rest/v1/`)
  - `VITE_SUPABASE_PUBLISHABLE_KEY` = your `sb_publishable_...` key

The publishable key is designed to be used in browser apps. Never add a Supabase secret/service-role key or database password to this site, GitHub, or a `VITE_` variable. The schema enables RLS and restricts writes to the signed-in story author/reader.

## GitHub

Push the project files to a GitHub repository, then in Cloudflare choose **Workers & Pages → Create application → Pages → Connect to Git** and select that repository. After setting the build settings and variables above, start the deployment. Cloudflare Pages serves the static Vite build; Supabase provides sign-in and shared story data.
