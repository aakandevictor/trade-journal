# Read-only share links

The share token is a bearer link: anyone who has it can view the fields selected when it was created. Treat the URL as private. It can be revoked at any time.

## 1. Run the SQL migration

In the Supabase Dashboard, open **SQL Editor**, create a new query, paste all of `sharing-migration.sql`, and run it. It creates the owner-only `share_links` table, removes anonymous table access, and keeps the `shots` bucket private. It does not update or delete any trade rows or stored images. It does not alter Supabase's managed `storage.objects` table.

The existing trades table must have the `user_id` UUID column used by the app's row-level security. The Edge Function filters trades using `share_links.owner_id = trades.user_id`.

After the query succeeds, open **Storage > Policies** and inspect policies on `storage.objects`. Ensure no policy grants the `anon` or `public` role access to the `shots` bucket; keep the existing authenticated owner policies so your journal can still upload and replace images. Supabase already enables row-level security on its Storage table.

## 2. Add the Edge Function secret

In the Supabase Dashboard, open **Edge Functions > Secrets** (or **Settings > Edge Functions > Secrets**).

Add a secret named `TRADE_SHARE_SERVICE_KEY`. Set its value to the project's server-side service-role/secret API key from **Settings > API Keys**. This key bypasses row-level security, so only store it in the Supabase function environment. Never put it in `index.html`, `app.js`, Netlify environment variables, or Git.

Supabase provides `SUPABASE_URL` to Edge Functions automatically.

## 3. Deploy the Edge Function from the Dashboard

1. Open **Edge Functions** in your Supabase project.
2. Select **Deploy a new function > Via Editor**.
3. Name the function `view-share`.
4. Replace the editor contents with [`supabase/functions/view-share/index.ts`](./supabase/functions/view-share/index.ts).
5. Turn **Verify JWT** off for this function. The viewer has no login; the function validates the 32-byte random token itself on every request.
6. Deploy the function.

The matching local configuration is in `supabase/config.toml`. The function is read-only, accepts a POST body containing the token, filters trades by `user_id` and the selected period, and returns only enabled fields. It never returns storage paths or the service-role key. Signed screenshot URLs last five minutes; opening or switching an image requests fresh URLs.

## 4. Test the website before publishing

The site still uses plain HTML, CSS, and JavaScript; there is no build step. To test without pushing this branch, serve the site folder on `localhost` (for example, with VS Code Live Server) and open the local URL. Do not open `index.html` as a `file://` URL. The share link will use the same local URL, so open it in a private/incognito window on the same computer.

`netlify.toml` sets `Referrer-Policy: no-referrer` so the token in a share URL is not sent as a referrer. After the checklist passes, publish the tested website to Netlify through your normal static-site deployment. The `sharing` branch is local and has not been pushed or merged.

## Test checklist

- [ ] Run `sharing-migration.sql` successfully; confirm `shots` remains a private bucket.
- [ ] Deploy `view-share` with **Verify JWT off** and `TRADE_SHARE_SERVICE_KEY` set only in Supabase.
- [ ] With the owner signed in, create month, quarter, and all-time links; check the default switches and each expiry option.
- [ ] Open a link in a private/incognito window. It should show **View only**, the selected period, and no login, Add, Edit, Delete, Share, Import, or Replace controls.
- [ ] Turn **Results and curve** off and inspect the function response: no `r`, `status`, curve, or statistics data should be present.
- [ ] Turn **Screenshots** off: the response should contain no screenshot URLs or storage paths. Turn **Notes** off: no `note` field should be present.
- [ ] Turn screenshots on: previews and the full-screen Before/After switch should work. Wait more than five minutes, open/switch an image, and confirm fresh signed URLs are obtained.
- [ ] Turn off a link and confirm it shows **This link is not available**. Confirm the same for an invalid token and an expired link.
- [ ] Verify unauthenticated direct reads of `trades`, `share_links`, and objects in `shots` are denied. Confirm the authenticated journal still works.
- [ ] Confirm existing trades and images are unchanged.
