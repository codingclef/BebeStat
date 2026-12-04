# Changelog

The app's Korean and Japanese release notes live in [`lib/release-notes.ts`](lib/release-notes.ts). When bumping the production app version, add the new version at the top with concise user-visible changes in both languages.

## 0.3.3 — 2026-08-30

- Allow accepted parents to request a new OTP after their one-time invitation is consumed.
- Restrict v0.2 detail/history tables to authenticated read access and add database security checks to CI.
- Add browser security headers, system fonts, correct document language, zoom support, and modal focus isolation.
- Keep the live app snapshot bounded while loading older timeline records on demand without deleting source data.
- Request persistent browser storage when available and expose encrypted device backup from settings.
- Normalize calendar and input conversions to the family `Asia/Tokyo` timezone.
- Add scheduled production availability checks and Dependabot configuration.
