# jigo customer accounts, entitlements and billing

This branch contains first-party customer account screens and server endpoints. It is a development implementation, not a production-ready public launch.

## Account setup

Run the server in team mode and configure:

- `JIGO_APP_URL`: the exact public HTTPS origin of the jigo web app
- `RESEND_API_KEY`: a Resend API key held only by the server
- `JIGO_EMAIL_FROM`: a sender address verified with the email provider

Customer account mutations require an exact matching browser `Origin`. Email verification and password-reset links use the configured canonical app origin.

## Plans and usage

- `GET /api/v1/account/subscription` returns the current plan, daily AI usage, reset time and feature entitlements.
- AI chat and streaming requests consume an atomic daily allowance for Jigo customer accounts.
- Default daily AI allowances are 20 Free, 200 Premium and 1,000 Professional requests. Configure these server-side with `JIGO_FREE_AI_DAILY_LIMIT`, `JIGO_PREMIUM_AI_DAILY_LIMIT` and `JIGO_PROFESSIONAL_AI_DAILY_LIMIT`.
- Connected-source counts are enforced at connector creation: Free 1, Premium 5, Professional 20.
- Saved knowledge is available on Premium and Professional, with plan-specific item limits.
- Team collaboration and document analysis are Professional features.
- Settings displays current usage and ad eligibility. The responsive workspace selector switches only to workspaces where the signed-in account has a membership.

The daily allowance uses UTC calendar days. Review these defaults against actual model costs before public launch.

## Professional document analysis

`POST /api/v1/documents/:id/analyze` requires a signed-in Professional customer, a document in the active workspace that is fully indexed, and a ready language model. The response contains a structured, evidence-focused report. Source text is bounded before it is sent to the configured model. Model unavailability and invalid documents are rejected before consuming the AI allowance.

## Advertising

Free accounts are eligible for advertising; Premium and Professional accounts are ad-free. Eligibility is separate from ad delivery. Delivery remains disabled unless the server has `JIGO_ADS_ENABLED=true`. No ad network, placement, tracking, or user-targeting integration is included in this development milestone. Do not enable the flag until an approved provider, privacy review, and placement controls are in place.

## Payment status

Flutterwave is not ready for live use. Recurring billing lifecycle, provider-side cancellation, renewals, refunds, chargebacks, failed-payment handling, and comprehensive webhook contract tests remain unfinished. Upgrade and cancellation actions must not be presented as available services. Do not configure live payment credentials or collect real payments from this branch.

Any future payment-provider account, secret-key, or live-transaction setup must be handled by an appropriately responsible adult and tested in the provider's sandbox first.

## Before launch

1. Run the complete monorepo build, type checks, and test suite.
2. Add integration tests for registration, verification, login, logout, password reset, session expiry, CSRF rejection, subscription webhooks and payment lifecycle.
3. Review password hashing parameters, abuse controls, email delivery, and token lifecycle.
4. Review plan limits and model costs; verify quotas under concurrent requests.
5. Complete and independently verify the provider's recurring subscription/webhook lifecycle in sandbox.
6. Confirm HTTPS, canonical origin, backups, monitoring, privacy notice, terms, and account deletion behavior.
7. Integrate ads only after provider, privacy, and placement review.

No payment credentials or customer secrets belong in source control.
