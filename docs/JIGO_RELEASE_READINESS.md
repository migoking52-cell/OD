# JIGO release readiness

Brand: **JIGO**  
Tagline: **Your information, all in one place.**

This repository branch is a release candidate, not a published service.

## Mobile availability

The web client now includes a web app manifest, JIGO app icon, and an app-shell service worker. After the web app is deployed over HTTPS, supported mobile browsers can offer an install/add-to-home-screen experience.

This is **not** a native Android APK/AAB or iOS IPA. No Capacitor/React Native native projects, platform signing configuration, or app-store submissions are included. Do not advertise native store availability until those artifacts have been created, built, and tested on real devices.

## Required server configuration

Set these values in the hosting provider's secret/environment manager, never in source control:

- `JIGO_APP_URL`: canonical public HTTPS origin for the web app. Must exactly match browser Origin for account mutation endpoints.
- `RESEND_API_KEY`: server-only email provider API key.
- `JIGO_EMAIL_FROM`: verified sender address.
- Existing model-provider credentials and storage settings required by the OpenDocuments server.

The production app must be served from the same origin as its API, or the reverse proxy must route `/api` and `/auth` to the server and preserve secure cookies.

## Required release checks

1. Confirm GitHub Actions is enabled and that the CI workflow runs for this branch and pull request.
2. Run `npm ci`, `npm run build`, `npm run typecheck`, `git diff --check`, and `npm test` on Node 20 and Node 22.
3. In staging, test registration, verification email, sign-in, sign-out, password reset, invitation for new and existing accounts, expired/replayed invitations, workspace switching, and revoked membership.
4. Verify HTTPS, secure cookies, canonical Origin, rate limits, email deliverability, backup/restore, monitoring, and account deletion.
5. Test the installable web app on Android and iOS browsers. Native store packages require a separate native project and platform-specific signing.
6. Publish only after the release checklist has been reviewed and all required CI checks pass.

## Payments and advertising

- Paid upgrades remain disabled.
- Flutterwave is not configured for live use.
- Advertising delivery remains disabled; no ad network is integrated.
- Do not collect payments or enable advertising until their separate provider, privacy, compliance, and adult-oversight requirements have been completed.

## Current verification status

A repository connection can commit and inspect source, but cannot substitute for a real CI run or device testing. A missing workflow run is not a passing result. Keep the release pull request in draft until the above checks are verified.
