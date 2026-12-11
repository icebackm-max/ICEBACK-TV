# ICEBACK TV

Premium streaming platform starter for licensed movies, series, live television and sports.

## Current delivery
- Responsive streaming catalogue and installable PWA shell.
- WhatsApp access-key contact CTA: +263 78 837 7887.
- Node.js/Express API with PostgreSQL migrations.
- Hashed, individually expiring access keys with device limits and revocation.
- Admin key-management API protected by an environment secret.
- Render Blueprint for web service and managed PostgreSQL.

## Important
This repository does not include movie files, TV channel feeds, sports broadcasts, or an Android APK binary. Add only content and streams you own or are licensed to distribute. Add a signed Android APK release URL in `PUBLIC_APK_URL` after building and signing the Android app. Android TV, Samsung Tizen and LG webOS clients are planned integrations; this web/PWA starter is not those native apps.

## Local development
1. Copy `.env.example` to `.env` and set strong secrets.
2. Create a PostgreSQL database and set `DATABASE_URL`.
3. Run `npm install`.
4. Run `npm run migrate`.
5. Run `npm run dev`.
6. Open `http://localhost:3000`.

## Render
Create a Blueprint from `render.yaml`. Set `ADMIN_API_KEY`, `SESSION_SECRET`, and any licensed media/CDN configuration in Render environment settings. The Blueprint provisions PostgreSQL and injects `DATABASE_URL`.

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
