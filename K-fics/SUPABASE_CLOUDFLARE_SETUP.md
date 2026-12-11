# K-fics: Supabase + Cloudflare Pages setup

## Supabase database

1. In Supabase, open **SQL Editor** and choose **New query**.
2. Open `supabase/schema.sql` from this project, copy all of it into the query editor, and click **Run**. It creates the empty K-fics tables and row-level security policies; it does not insert sample stories.
3. Apply the supporting SQL files in this order, each in its own query: `admin.sql`, `presence.sql`, `inactive.sql`, `accounts.sql`, `suggestions.sql`, `reader_limits.sql`, `chat.sql`, `owner_only_ips.sql`, `cloudflare_ai_chapters.sql`, `book_reader_features.sql`, `book_quizzes.sql`, `social_features.sql`, then `bookmark_progress_separation.sql`. The chat migration uses the admin audit helpers, the server-observed IP helper from `accounts.sql`, and the suggestions tables. `owner_only_ips.sql` tightens the earlier IP protection after the account and chat migrations.
4. `reader_limits.sql` defaults to 750 words per page and 10 pages per chapter. It stops without applying changes if existing chapters exceed the initial 7,500-word cap; follow the chapter IDs in the error and edit or split those chapters before retrying. Later admin reductions are also rejected if they would place any existing chapter over the new cap. No chapter text is truncated.
5. `chat.sql` adds chat moderation and admin-managed IP/network and browser-profile device bans. Each ban must target chat, writing, suggestions, or all three. The matching page shows an access-blocked message, while database policies and RPC checks reject that feature’s data actions. Other features remain available when a ban targets only one feature. IPv4 network bans must be `/24` or narrower; IPv6 bans must be `/48` or narrower. The chat device list records the latest request IP and a random browser-profile token for chat posters. Add this IP/device data collection to the site privacy notice. The token is not a hardware identifier; a visitor can reset or spoof it. IPs can be shared by family members, schools, mobile networks, VPNs, and other users.
6. These controls block access to the selected K-fics features and database operations. Cloudflare Pages still serves the static page shell, and Supabase Auth sign-in endpoints are not blocked by these database bans. A full front-door network block would require separate Cloudflare edge rules and Auth controls.
7. Check **Authentication → Sign In / Providers** and ensure Email is enabled. For real visitors to confirm sign-ups or reset passwords, configure a custom SMTP sender under **Authentication → SMTP Settings**. Supabase's built-in sender is for testing and only delivers to emails belonging to the project's organization. Do not disable confirmation for a public launch unless you knowingly accept unverified email accounts.
8. Under **Authentication → URL Configuration**, add the Cloudflare Pages site URL to **Site URL** and **Redirect URLs**. Add your preview URL too if you use Cloudflare preview deployments.

## Overwrite RESET authorization

After applying the Overwrite reset-tier migrations, apply `supabase/overwrite_reset_creator_or_soul.sql` to let either the Creator or the unique active non-Creator soul-holder use all RESET tiers. The migration keeps every other role denied and does not run a reset.

## Cloudflare Workers AI chapter drafts

Apply `supabase/cloudflare_ai_chapters.sql` after `chat.sql` to the existing Supabase project. It adds a private quota ledger and server-side RPCs that limit each signed-in writer to two generation attempts per UTC day. The browser reserves and saves through Supabase so IP and device writing bans use the visitor's actual request context. The Cloudflare Pages Function verifies the signed-in user's recent reservation and returns generated text; it does not write to the database. A reservation that never reaches generation can be released, and abandoned unused reservations expire. Once a provider request starts, it counts toward the daily limit even if generation or saving fails. Successful chapters are inserted only into the author's draft.

`wrangler.jsonc` defines the `AI` Workers AI binding for production and preview. It preserves the existing public Supabase URL and publishable key. Cloudflare treats this Wrangler file as the source of truth for Pages Functions configuration after deployment. Keep the `AI` binding and `pages_build_output_dir` in the file.

The `[AI HELPER]` control is part of the existing signed-in main-menu Overwrite controls; it does not create or require a separate Overwrite page. Its Pages Function verifies the Supabase access token and checks `kfics_overwrite_status` before using Workers AI. If Workers AI errors (including quota/availability failures), it can fall back to Gemini using the server-side Cloudflare Pages secret `GEMINI_API_KEY`; never expose the key to browser code. Set that secret in the Cloudflare Pages project for Production (and Preview only if desired), then redeploy. The fallback model is `gemini-4-hydrogen` and uses Gemini's JSON structured-output response mode. Without the secret, normal Workers AI use still works, but no Gemini fallback is available.

The helper understands ordinary-language requests and sends the AI a bounded outline of visible page text/tags/selectors to identify the right elements; form values are excluded. For a whole-page clear it saves a page-scoped `clear_page` effect only after a separate in-app confirmation; it clears rendered content on that page, preserves `[OVERWRITE]` and `[RESET]`, and does not delete stories, accounts, or database records. For other visible edits (formatted content, links, images, hide/remove, and allowlisted styles), it generates Kobo-compatible page-edit commands and requires confirmation before saving them. Apply `supabase/overwrite_helper_clear_page.sql` for the existing clear-page feature, then apply `supabase/overwrite_helper_actions_unbounded_xp.sql` to allow validated helper actions and replace the Overwrite XP RPC with a `bigint` delta. Apply `supabase/overwrite_admin_xp_unbounded.sql` afterward to remove the arbitrary Owner XP limit while preserving the reserve required to reverse Overwrite adjustments. These changes keep the existing access guards; page-only and whole-site RESET delete helper actions along with all other page edits. XP changes still cannot reduce a balance below zero, change Creator XP through Overwrite, violate the Owner reversal reserve, or exceed PostgreSQL `bigint` storage limits. The helper has no persistent chat history; RESET closes and clears its transient input/result state.

Before generation, the editor asks the writer to consent to sending the story title, summary, genre, requested direction, and an excerpt from the previous chapter to Cloudflare Workers AI. No external provider API key is used in this phase.

## Book, social, and quiz features

The feature migrations add required book age labels, book-level comments, private answer-key quizzes, username search and friend requests, accepted-friend draft sharing, bookmarks, and reading progress. `bookmark_progress_separation.sql` adds `library_entries.is_bookmarked`; existing library rows remain bookmarks, while progress-only rows are not automatically bookmarked. My Library has separate Continue Reading and Bookmarked Books sections. On an already configured database, apply only migrations that have not already succeeded; these SQL files are additive and safe to reapply where their statements use `if not exists` or replace existing functions.

`social_features.sql` creates usernames through the signup trigger with a restricted `search_path`, and its `social_remove_friend` function removes draft shares when a friendship ends. The current source includes the cleanup behavior also applied as the `social_friend_removal_cleanup` database migration.

## Story HTML safety

The reader keeps a safe formatting and semantic-tag allowlist, including numeric `<marquee scrollamount="5">` values from 1 to 100. It discards event-handler attributes and unsafe link schemes. Scripts, styles, forms, frames, embedded media, and other active-content tags remain blocked.

## Cloudflare Pages build settings

- Framework preset: **Vite**
- Build command: `pnpm build:static`
- Build output directory: `dist/public`
- Root directory: `K-fics`
- Environment variables (Production, and Preview if wanted):
  - `VITE_SUPABASE_URL` = `https://YOUR_PROJECT_REF.supabase.co` (the base URL, without `/rest/v1/`)
  - `VITE_SUPABASE_PUBLISHABLE_KEY` = your `sb_publishable_...` key

The publishable key is designed to be used in browser apps. Never add a Supabase secret/service-role key or database password to this site, GitHub, or a `VITE_` variable. The schema enables RLS and restricts writes to the signed-in story author/reader.

## GitHub

Push the project files to a GitHub repository, then in Cloudflare choose **Workers & Pages → Create application → Pages → Connect to Git** and select that repository. After setting the build settings and variables above, start the deployment. Cloudflare Pages serves the static Vite build; Supabase provides sign-in and shared story data.
