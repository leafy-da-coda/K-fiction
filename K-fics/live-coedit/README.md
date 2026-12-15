# Live co-editing

Real-time collaborative chapter editing for a story's owner and accepted collaborators, at `/coedit?chapter=<id>`.

* **Everywhere (incl. Kobo):** the page polls every few seconds, shows who else has the chapter open, merges other people's
  changes into yours (three-way, paragraph by paragraph, then word by word) and saves with compare-and-set. A conflict screen
  appears only when two people changed the same passage.
* **Modern browsers:** `kfics-coedit-live.js` is loaded on top. Typing travels over a private Supabase Realtime channel
  (`collab:<chapter id>`) and is merged with Yjs (a CRDT), so simultaneous edits never conflict. If the WebSocket drops, the
  database snapshot keeps everyone converging; if it can't connect at all, the page stays in polling mode and retries later.

## Setup (once)
1. Run `supabase/20261214010000_live_coedit.sql` in the Supabase SQL Editor (safe to re-run).
2. Supabase dashboard -> **Realtime -> Settings**: turn **off** "Allow public access" so only private (authorised) channels work.
   The migration adds the policies on `realtime.messages` that let only the owner and accepted collaborators join `collab:<id>`.

## Rebuilding the live bundle
`kfics-coedit-live.js` is a bundle of `kfics-coedit-live.src.js` + Yjs:

    npm install yjs@13 esbuild
    npx esbuild live-coedit/kfics-coedit-live.src.js --bundle --minify --format=iife --target=es2018 \
        --outfile=client/public/kfics-coedit-live.js
