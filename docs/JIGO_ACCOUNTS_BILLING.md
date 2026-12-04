# jigo customer accounts and memberships

This branch contains first-party customer account screens and server endpoints. It is a development implementation, not a production-ready public launch.

## Account setup

Run the server in team mode and configure:

- `JIGO_APP_URL`: the exact public HTTPS origin of the jigo web app, for example `https://jigo.example.com`
- `RESEND_API_KEY`: a Resend API key held only by the server
- `JIGO_EMAIL_FROM`: a sender address verified with the email provider

The customer account endpoints require an exact matching browser `Origin` and use the configured app URL for verification and password-reset links. Configure the same canonical origin users visit; do not use an untrusted host header to construct email links.

Customer endpoints:

- `POST /auth/customer/register`
- `POST /auth/customer/verify-email`
- `POST /auth/customer/login`
- `POST /auth/customer/logout`
- `POST /auth/customer/request-password-reset`
- `POST /auth/customer/reset-password`

The web client includes registration, login, email verification, and password recovery views. Browser sessions are HttpOnly cookies backed by revocable API-key records.

## Membership display

- `GET /api/v1/account/subscription` returns the current account plan and a descriptive entitlement summary.
- Settings displays the plan returned by this endpoint.
- Paid upgrade and cancellation actions are intentionally unavailable.

**Important:** entitlement values are currently descriptive. They are not yet enforced across AI usage, connected sources, saved knowledge, document analysis, collaboration, or advertising. Do not represent the paid plans as active services.

## Payment status

Flutterwave integration is not ready for live use. Recurring billing lifecycle, provider-side cancellation, renewals, refunds, chargebacks, failed-payment handling, and comprehensive webhook contract tests remain unfinished. Do not configure live payment credentials or collect real payments from this branch.

Any future payment-provider account, secret-key, or live-transaction setup must be handled by an appropriately responsible adult and tested in the provider's sandbox first.

## Before launch

1. Run the complete monorepo build, type checks, and test suite.
2. Add integration tests for registration, verification, login, logout, password reset, session expiry, and CSRF rejection.
3. Review password hashing parameters, abuse controls, email delivery, and token lifecycle.
4. Enforce subscription entitlements in every relevant server endpoint.
5. Complete and independently verify the provider's recurring subscription/webhook lifecycle in sandbox.
6. Confirm HTTPS, canonical origin, backups, monitoring, privacy notice, terms, and account deletion behavior.

No payment credentials or customer secrets belong in source control.
