# ICEBACK TV

Premium streaming platform starter for licensed movies, series, live television and sports.

## Deploy on Vercel

This project runs as an Express application inside a Vercel Node.js Function. The files in `public/` provide the web/PWA interface.

1. Push this repository to GitHub.
2. In Vercel, choose **Add New → Project**, import `icebackm-max/ICEBACK-TV`, and keep the project root at the repository root.
3. Use the Node.js runtime. Vercel can detect the project automatically; the install command is `npm install`.
4. Add the environment variables listed below in **Project → Settings → Environment Variables**.
5. Deploy.

### Required environment variables

- `NODE_ENV` = `production`
- `DATABASE_URL` = connection string for an external PostgreSQL database (Vercel does not create this database automatically).
- `ADMIN_API_KEY` = a long, random secret used for admin API access.
- `SESSION_SECRET` = a different long, random secret used to sign sessions.

Optional:
- `WHATSAPP_NUMBER` = `263788377887`
- `PUBLIC_APK_URL` = public URL of your signed Android APK, when available.
- `PUBLIC_APP_URL` = your deployed site origin, if you want to restrict browser CORS.

Do not put real secrets in GitHub or in `.env.example`. Set them in Vercel's Environment Variables screen. Redeploy after changing environment variables.

### PostgreSQL setup and migrations

Create a PostgreSQL database with a provider such as Neon or Supabase, then copy its connection string into Vercel as `DATABASE_URL`. Use the provider's SSL-enabled connection string.

Run the schema migration once against that database:
```bash
npm install
DATABASE_URL="your-postgres-connection-string" NODE_ENV=production npm run migrate
```
Run this command from a trusted local terminal, replacing the example connection string with your real value. Do not paste the connection string into chat or commit it to GitHub. Alternatively, execute `db/schema.sql` in your database provider's SQL editor. Re-run migrations when the schema changes.

## Current delivery

- Responsive streaming catalogue and installable PWA shell.
- WhatsApp access-key contact CTA: +263 78 837 7887.
- Node.js/Express API with PostgreSQL migrations.
- Hashed, individually expiring access keys with device limits and revocation.
- Admin key-management API protected by an environment secret.

## Important

This repository does not include movie files, TV channel feeds, sports broadcasts, or an Android APK binary. Add only content and streams you own or are licensed to distribute. Add a signed Android APK release URL in `PUBLIC_APK_URL` after building and signing the Android app. Android TV, Samsung Tizen and LG webOS clients are planned integrations; this web/PWA starter is not those native apps.


## Universal video and music discovery

The ICEBACK MEDIA experience includes one search interface for YouTube videos, channels and playlists; Spotify tracks, artists, albums and playlists; and open-licensed media from the Internet Archive.

Optional server-side environment variables:
- `YOUTUBE_API_KEY` — YouTube Data API v3 key from Google Cloud Console.
- `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` — Spotify Developer app credentials.

Add these variables to the Render service environment (not to browser JavaScript and never commit real values). Redeploy after adding them. Without these optional credentials, the corresponding provider search will not return live catalogue results. Internet Archive open-media search remains available. YouTube and Spotify playback stays on their official player/source links; ICEBACK does not bypass provider restrictions or offer unauthorised downloads.

## Admin API

Send `Authorization: Bearer <ADMIN_API_KEY>` to:
- `POST /api/admin/keys` — create a key (JSON: `label`, `expiresAt` ISO timestamp or `null`, `maxDevices`).
- `GET /api/admin/keys` — list keys (codes are never returned).
- `POST /api/admin/keys/:id/revoke` — revoke a key.
- `GET /api/admin/overview` — counts.

The raw key is returned only once at creation. Store it securely and share it privately with the customer.

## WhatsApp

The access-key contact button opens WhatsApp chat with +263788377887.

## Security notes

Use HTTPS in production. Set secrets to long random values, restrict admin access, configure database backups, and use a production video CDN with signed playback URLs. This starter's device fingerprint is an application-level limit, not hardware DRM. Add platform DRM (Widevine/FairPlay/PlayReady) where required by content licensors.


## Zimbabwe TV Guide integration

Set `TV_GUIDE_API_KEY` in the Render service environment (never commit the key or expose it to browser JavaScript). ICEBACK TV uses the TV Guide API server-side to display Zimbabwe channel names, logos and programme listings. These records are guide metadata only; they are not video streams and do not create playback rights. The provider's free key returns yesterday's schedule; current and upcoming listings require the provider's Live plan. Existing playable channels must still be added separately in Content Centre using authorised HTTPS stream URLs.


## ICEBACK Apps Store and Android download

- The signed-in website includes a **Free Apps Store** directory with search and category filters.
- Third-party app cards link to their official F-Droid listings. ICEBACK does not mirror or re-host third-party APKs. Users can inspect each app's current version, licence, permissions and file size at the source before installing.
- F-Droid's package API is intended for displaying package information; use its signed repository indexes for security-sensitive package verification. See https://f-droid.org/en/docs/All_our_APIs/.
- The public Android landing page is `/download.html`. It checks the latest GitHub Release and shows the APK link only when a non-debug APK asset has actually been published. Until then, users can install the PWA from their Android browser; that is an app-style web install, not an APK.
- To publish a signed APK, configure the four GitHub Actions repository secrets described in `android/README.md`, run the **ICEBACK Android signed release** workflow, and publish the resulting signed APK in a GitHub Release. The download page then picks up the latest APK automatically.
- Android website distribution requires a release-ready signed APK and users may need to approve installation from that browser. See https://developer.android.com/studio/publish#publishing-website.


## Sports Centre setup

ICEBACK MEDIA uses API-Football for football fixtures, live scores, finished results and team search.

1. Create an account at https://dashboard.api-football.com/ and generate an API key.
2. In Render, open the ICEBACK MEDIA web service → **Environment**.
3. Add `FOOTBALL_API_KEY` with the key from your API-Football dashboard.
4. Save changes and redeploy. The key must stay in Render; do not put it in GitHub, browser JavaScript, or a public `.env.example` value.
5. Open `/sports.html` and try the LIVE, UPCOMING and ENDED tabs or search for a team.

The server caches football results to reduce API usage. Live results refresh about once per minute. Coverage and update frequency depend on the provider plan and competition.

### Live sports video

Football fixture data provides scores and match status; it does not grant video broadcast rights or include live match streams. To show a live video, add a broadcaster-authorised HTTPS HLS (.m3u8) or MP4 stream under **Admin → TV channel manager**, set its category to **Sports**, and publish it. Do not add pirated links or streams you are not authorised to distribute.

### Free official football videos and live destinations

The Sports Centre includes a free video-discovery layer:
- Reads recent uploads from verified FIFA, UEFA and Premier League YouTube channel RSS feeds. The videos are embedded from YouTube's privacy-enhanced player and link back to the publisher.
- Categorises available uploads as highlights, goal clips or replays based on the publisher's title. It does not claim that every match or goal will be published.
- Shows official live destinations such as FIFA+ and the FIFA/UEFA YouTube live tabs. These are outbound links, not ICEBACK-hosted streams; the rights holder decides which matches are live, free and available in each territory.
- Optionally supports ScoreBat's **Free Feed** using `SCOREBAT_API_TOKEN`. Create a free ScoreBat developer account and use the token from its Access page. The free feed contains selected older matches (at least seven days old); the current team/competition feeds and live-stream endpoint are paid features. The API token is kept server-side in Render and never sent to the browser.
- Do not add unauthorised match streams, scrape protected player URLs, download or rehost publisher videos, or bypass regional restrictions.

Add `SCOREBAT_API_TOKEN` to Render only if you want the optional ScoreBat free archive feed. It is not required for the verified YouTube RSS feeds or the official live-destination links. YouTube uploads are cached for five minutes to reduce requests.

### Admin analytics

The protected admin dashboard records anonymous browser visits, page views, media/APK download starts, and accepted PWA installation prompts. It displays daily totals and a 30-day history. Download counts represent starts/clicks, not confirmed completed transfers from third-party download hosts. Analytics do not identify named people.


## Movie and series catalogue metadata

The universal search can also show movie and series catalogue results, posters, release dates and descriptions from TMDB. Create a TMDB API key in your TMDB account settings and add it to the Render web service as `TMDB_API_KEY`. Keep the key server-side. The catalogue provides discovery metadata and source links; it does not provide movie playback rights or direct movie downloads. Playback and downloads remain available only through authorised providers or media with a verifiable open licence.

## ICEBACK Cinema and video discovery

- Open `/movies.html` for the cinematic movie and series discovery experience.
- Movie search uses the Internet Archive public catalogue. ICEBACK inspects each selected item's metadata and enables playback/download only when it finds a recognised open licence (public domain, CC0, CC BY or CC BY-SA) and a supported video file. Licence notices and attribution/share-alike terms still apply.
- Series search and episode guides use TVmaze's public metadata API. TVmaze does not provide episode video streams.
- The existing home search now requests YouTube **videos only** (not channel or playlist results). YouTube playback remains in the official privacy-enhanced YouTube player. ICEBACK does not download or re-host YouTube videos.
- The movie discovery page does not require a new Render secret. It is a catalogue of legally reusable open media, not a replacement for licensed commercial streaming catalogues.
- To offer commercial movies or current live football broadcasts inside ICEBACK, the administrator must obtain distribution rights and enter the authorised HTTPS playback URL in the protected Content Centre / sports channel manager. A poster, fixture, TV guide listing or third-party link is not a playable stream.


## Free public launch

ICEBACK TV launches free: no paid access keys, VIP plans, payment submissions or subscriptions are accepted. Set `FREE_LAUNCH_MODE=true` in Render (the server defaults to free launch unless explicitly set to `false`). Protected playback APIs allow free-launch sessions without an access key; payment APIs and new access-key creation return HTTP 410 while free launch is enabled. Free ICEBACK user accounts may still be used for profile and app features.

## Watchmode streaming availability

Set `WATCHMODE_API_KEY` in Render only. The backend proxies Watchmode title search and per-title streaming sources; the API key is never sent to the browser. The Cinema page displays provider links and visible attribution to [Watchmode](https://www.watchmode.com/). The free Developer plan allows 2,500 credits/month, up to three selected countries, and non-commercial use with attribution. Watchmode data is cached for less than 30 days and must be refreshed or deleted within 30 days. Watchmode provides availability metadata and provider links, not movie playback or downloads. Before monetising ICEBACK TV, disable this integration until the Watchmode plan/permission allows commercial use.


## YouTube video search and playback troubleshooting

- YouTube search requires a Google Cloud API key with **YouTube Data API v3** enabled. Add it to Render as `YOUTUBE_API_KEY`; do not put it in frontend code or GitHub.
- The key is used only by the ICEBACK server. Do not apply browser HTTP-referrer restrictions to a backend key; restrict it to YouTube Data API v3 and use suitable server-side restrictions if supported.
- Search results display thumbnails and creator information. Selecting a YouTube video opens the official privacy-enhanced YouTube embedded player inside ICEBACK. The **Watch on YouTube** link remains available when the uploader blocks embedding or the video is region-restricted.
- YouTube downloads are not provided. Download only media that the owner or licence explicitly permits you to download; YouTube's own offline features may be available depending on account and country.
- If the API key is missing, invalid, blocked by restrictions, or over quota, ICEBACK shows setup guidance and a direct YouTube search link instead of silently returning an empty result.

### Free launch setting on Render

Set `FREE_LAUNCH_MODE` to the literal value `true` on the **ICEBACK-TV** web service. The server defaults to free-launch mode unless the value is explicitly set to `false`. Save changes and allow Render to redeploy. With free launch enabled, no payments, subscriptions or new VIP/access keys are accepted, and playback routes do not require a paid access key. This flag does not configure YouTube or Watchmode; those use their own API keys.
