# Getmcos

Build the official McOS website for Mc|Tech|Labs. This is not a landing-page mockup: it is a real product site with real accounts, real cloud storage, real product keys, and a real API that the McOS operating system itself will call. Build it complete and working, using only your built-in database, auth, storage, and edge/server functions. No external services, no placeholder/fake data anywhere a real feature is described below.

============================================================
1. BRAND AND DESIGN
============================================================
- Product: McOS, "the OS for old people, and old PCs that kids have and hate" — a friendly, fast, Windows-familiar operating system by Mc|Tech|Labs, built on Linux.
- Logo: a slanted parallelogram badge filled with a flowing multi-color gradient (pink-red, orange, yellow, green, blue) next to the wordmark "McOS" where "Mc" is white/near-black depending on theme and "OS" carries the same gradient. Recreate this logo in clean SVG/CSS so it is crisp at every size; use it in the sidebar, hero, favicon, emails, and download pages.
- Design language: match the OS itself — dark glassy panels, acrylic blur, soft shadows, big rounded corners (16-24px), the gradient as the one accent, clean sans-serif type, smooth springy animations (hover lifts, page transitions, sidebar expansion). Beautiful on desktop and mobile. Light and dark themes, dark by default.
- Big type, plain language, lots of whitespace. The audience includes older users and kids on weak PCs: nothing tiny, nothing cryptic, every button says exactly what it does.

============================================================
2. LAYOUT: ICON-ONLY SIDEBAR, ALL NAVIGATION INSIDE IT
============================================================
- There is NO top navbar. All navigation lives in a left sidebar.
- The sidebar is icon-only by default (about 72px wide): logo badge at top, then nav icons, then sign-in/avatar at the bottom.
- On hover (desktop) the sidebar smoothly expands to about 240px and labels fade/slide in next to each icon. On touch/mobile it becomes a bottom icon bar or a hamburger that opens the same expanded sidebar. The expansion must be buttery, not jumpy.
- Sidebar items, in order, each with a clean icon + label:
  Home, Features, Security, McOS Cloud, Download, Support, Changelog, and at the bottom: Sign in (or the user's avatar + name when signed in).
- The current page's icon is highlighted with the gradient. Tooltips on the collapsed icons too.
- Signed-in users get extra sidebar items: My Devices, My Keys, Cloud Files, Settings. Admins additionally get: Admin.
- Footer (small, bottom of each page): Mc|Tech|Labs, copyright, Privacy, Terms, contact email.

============================================================
3. PUBLIC PAGES (all content editable by admin, see section 9)
============================================================
- HOME: hero with the badge + wordmark, one-line pitch, big "Download McOS" and "See features" buttons, a hero screenshot/visual area, three headline feature cards (Fast on old PCs / Friendly and familiar / Your stuff, backed up), a short "Why McOS" section, latest release highlight pulled from the Changelog data, and a download call-to-action at the bottom.
- FEATURES: subpage with feature sections and cards — vector UI + Dynamic Island, gradient boot animation, dual-boot alongside Windows/FydeOS/ChromeOS, Recovery environment, Linux apps + real terminal/apt, McOS Cloud backup, activation, updates with rollback, USB Maker tool, weak-hardware performance. Each feature: icon, title, plain-language description.
- SECURITY: subpage explaining account security, encrypted cloud storage, signed downloads with SHA-256 verification, product-key activation, privacy (no ads, no tracking, your files are yours), and how to report a problem.
- McOS CLOUD (public explainer + signed-in dashboard): what gets backed up (files, settings, personalization), storage plans/amounts, restore on a new PC, device list preview.
- DOWNLOAD: see section 6.
- SUPPORT: FAQ accordion, getting-started steps (download, make USB with McOS USB Maker, install, activate), troubleshooting basics, contact form that stores messages for admin.
- CHANGELOG: list of releases (version, date, notes) from the database, newest first; each release can link to its download.

============================================================
4. ACCOUNTS — ONE ACCOUNT FOR WEBSITE AND McOS
============================================================
- Real sign-up / sign-in / sign-out, forgot-password by email, email verification.
- The SAME account is used on this website and inside McOS: during McOS first-time setup (OOBE) the user can sign in with this account or create one right there. So auth must work through the API in section 8, not only through the website UI.
- Profile: display name, avatar (upload), email, password change, delete account (with confirmation; deletes cloud files, devices, and keys).
- Sign-in page lives in the sidebar flow (its own page is fine) with the logo, friendly copy, and "New here? Create your McOS account".
- Sessions: secure, httpOnly where possible, sensible expiry, sign out everywhere button in Settings.

============================================================
5. McOS CLOUD — REAL BACKUP
============================================================
- Every account gets cloud storage (default quota 5 GB; admin can change per user/plan).
- Signed-in Cloud dashboard: storage meter (used / total, gradient bar), file browser (folders, upload, download, rename, delete, search), and backup sets per device (settings/personalization backups shown separately from files).
- Devices page: every McOS PC signed into the account — device name, model, McOS version, last seen, activated or not — with rename, remove device, and "restore settings from this device" info.
- The McOS client syncs through the API (section 8): upload/download files and settings backups, list devices, heartbeat with version. Files are private per account, access-controlled, encrypted in transit (HTTPS) and at rest by the platform storage.
- Friendly empty states: "Nothing backed up yet — sign in on your McOS PC and turn on McOS Cloud."

============================================================
6. DOWNLOAD — SIGNED ISO + PRODUCT KEY
============================================================
- Public Download page shows the current McOS release: version, release notes, file size, SHA-256 checksum (so anyone can verify), system requirements (weak PCs welcome: 64-bit CPU, 2 GB RAM, 16 GB disk), and USB Maker download + instructions.
- Signed-in users download their SIGNED copy: clicking "Download McOS" gives them the ISO plus their personal product key (shown on the page, copyable, also saved under My Keys and emailed if email is set up). The download is tied to their account in the database (who downloaded which version, when).
- The ISO file itself is hosted in your storage (admin uploads/replaces it in Admin, up to ~2 GB, with progress; never block the page on a huge upload — chunked/resumable if needed). If no ISO is uploaded yet, the page says so honestly and still shows version/notes.
- Also support an external ISO URL fallback in Admin (iso_url + sha256 + size fields) in case the file is hosted elsewhere.
- Product keys: format XXXXX-XXXXX-XXXXX-XXXXX-XXXXX (letters+digits, no confusing 0/O/1/I), generated server-side with a secure random source, unique, stored hashed or encrypted at rest with only the last group shown in lists. One key per account download; admin can issue/revoke keys. A key can activate a limited number of devices (default 3, admin-adjustable).

============================================================
7. ACTIVATION — LIKE WINDOWS, BUT FRIENDLY
============================================================
- During McOS setup (OOBE) the user enters their product key, or clicks "I don't have a product key" and continues unactivated.
- Unactivated McOS still works, but shows an "Activate McOS" watermark in the bottom-left corner and locks: personalization (wallpaper/theme), McOS Cloud sync, Dynamic Island customization, and smooth-scaling display option. The website's Features/Security/Download pages explain this plainly and kindly — no scare tactics.
- Activation is checked against the API (section 8): key + device fingerprint in, activation token out. The token is stored on the PC and re-validated periodically; if a key is revoked or over its device limit, McOS falls back to unactivated gracefully (never locks the user out of their files).
- My Keys page: see keys, which devices each key activated, deactivate a device to free a slot.

============================================================
8. API FOR THE McOS CLIENT (document it on an admin/dev page too)
============================================================
All endpoints JSON over HTTPS, bearer-token auth after sign-in, clear error codes/messages, rate-limited. The McOS desktop app (a native C program) will call these directly, so keep responses small and stable:
- POST /api/auth/signup {email, password, display_name} -> {token, user}
- POST /api/auth/login {email, password} -> {token, user}
- POST /api/auth/logout
- GET  /api/me -> profile, quota, used bytes, plan
- POST /api/devices/register {device_name, model, mcos_version, fingerprint} -> {device_id}
- POST /api/devices/heartbeat {device_id, mcos_version}
- GET  /api/devices -> list for account
- POST /api/activate {product_key, device_id, fingerprint} -> {activated: true, token, features: [...]} or a clear error (invalid key / device limit / revoked)
- POST /api/activate/validate {token, device_id} -> {valid, features}
- POST /api/cloud/upload (multipart or signed-URL flow; support large files and resume where the platform allows) {path} -> file record
- GET  /api/cloud/list?path=... -> files/folders with sizes and modified times
- GET  /api/cloud/download?path=... -> file or signed URL
- DELETE /api/cloud/file {path}
- POST /api/cloud/settings-backup {device_id, blob} and GET /api/cloud/settings-backup?device_id=... (settings/personalization restore)
- GET  /api/release/latest -> {version, notes, iso_url, iso_sha256, iso_size} (so McOS and USB Maker can find the current signed release)
Security: passwords hashed by the auth system, tokens expire and can be revoked, every cloud/key/device query scoped to the signed-in account, no user can ever see another user's data, admin role checked server-side on every admin endpoint.

============================================================
9. ADMIN — EDIT THE SITE WITHOUT CODE
============================================================
- Admin role (first admin set by a simple allowlist/flag in the database; document how to grant it).
- Admin pages: edit Home/Features/Security/Support text and cards; manage Changelog releases; upload/replace the ISO + set version/notes/sha256/size or external URL; manage users (quota, plan, disable); issue/revoke product keys; view support messages; see download/activation stats (counts, recent activity).
- Content edits go live immediately, no redeploy.

============================================================
10. QUALITY BAR
============================================================
- Fast first load, works on weak PCs and phones, keyboard accessible, visible focus states, alt text, respects reduced-motion.
- Every form validates with friendly inline errors. Loading states everywhere; no dead buttons, no lorem ipsum, no fake testimonials or fake stats.
- SEO/meta: title, description, Open Graph with the logo, favicon from the badge.
- Privacy page and Terms page with plain-language text (admin-editable).

Build the whole thing now: pages, sidebar, auth, cloud, keys, download, API, and admin. When done, summarize: the pages, how accounts/keys/cloud work, the API endpoints, and how I become admin and upload the first ISO.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://getmcos.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/0f00ccb6-8054-4e83-a08d-6aef79b0fdec).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
