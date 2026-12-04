# Jigo product and launch plan

**Tagline:** Your information, all in one place.

This document records planned product work. It does not claim that the listed account, billing, advertising, or mobile capabilities are already implemented.

## Current foundation

The repository currently contains a React/Vite web client, a TypeScript API/server, document ingestion and retrieval, model-provider plugins, source connectors, workspace-oriented authentication, and cited AI answers.

The current web login uses a workspace API key. It is not yet a consumer email/password account system. The repository does not contain complete native Android or iOS client applications.

## Customer account architecture — planned

1. Add a customer identity layer separate from workspace API keys.
2. Support verified email sign-up, sign-in, password reset, sign-out, and account deletion.
3. Keep workspace membership and roles server-side; never trust plan or role values supplied by the browser.
4. Use secure, HttpOnly, Secure, SameSite cookies for browser sessions; add CSRF protection to state-changing requests.
5. Add rate limits, email verification, audit events, session revocation, and an account recovery process.
6. Keep private document content out of analytics, logs, advertising systems, and payment metadata.

Do not replace the existing API-key auth until the new identity flow and migration path have been tested.

## Subscription tiers — hypotheses to validate

These are proposed test tiers, not live offers or implemented limits.

| Tier | Indicative price | Candidate value |
|---|---:|---|
| Free | $0/month | Small document allowance, limited AI usage, basic search |
| Plus | $15/month | Higher usage, more sources, saved searches, no ads |
| Pro | $30/month | Higher capacity, advanced retrieval, priority processing |
| Team | Quote / per-seat test | Shared workspace, member controls, audit and administration |

Before enforcing plans, define measurable server-side entitlements: indexed document count, storage, monthly AI queries/tokens, connector count, sync frequency, and seats. Enforce limits in the API, not only by hiding UI controls. Show usage and renewal/cancellation status clearly.

Prices and limits require customer research and cost modelling before publication.

## Flutterwave — secure integration plan

**Not implemented. Do not add live credentials to this repository.**

A production integration should be implemented only after the merchant account and financial arrangements are set up with responsible adult oversight.

Proposed flow:
1. Browser asks our server to create a checkout session for a server-defined plan.
2. Server selects the amount/currency and creates the Flutterwave payment using secret credentials stored in the hosting provider's secret manager.
3. Customer completes hosted checkout.
4. Server verifies the transaction directly with Flutterwave, checking status, transaction reference, expected amount, currency, and customer/order association.
5. A verified webhook is signature-checked and processed idempotently.
6. Server records the subscription/payment state and updates entitlements.
7. Cancellation is performed through a server endpoint; the UI displays the effective end date and renewal state.

Never trust a browser redirect as proof of payment. Never put secret keys in React code, GitHub, mobile bundles, or logs. Keep payment records minimal and do not send document contents to Flutterwave.

For Zambia, confirm current supported payment methods, settlement currency, recurring-payment rules, fees, refunds, and merchant eligibility directly with Flutterwave before choosing the checkout design. Do not assume one-off mobile-money support means recurring mobile-money subscriptions are supported.

## Advertising — planned

Do not show ads in document contents, search results, AI answers, or connected-source data. If advertising is introduced, use clearly labelled placements in non-sensitive dashboard areas and keep targeting independent of user documents. Premium ad removal must be enforced by server-verified entitlements.

## Native mobile investigation

The current repository does not include native Android or iOS application projects. The responsive web client can be evaluated on mobile browsers first.

A later mobile client could use the existing HTTP API, but it will need:
- a documented mobile-safe authentication/session flow,
- secure token storage using platform facilities,
- upload and background-sync handling,
- accessible navigation and offline/error states,
- Android and iOS build, signing, privacy, and store-review work.

A PWA may be an interim option, but it is not the same as delivering native Android and iOS applications.

## Release gates

- Build and test the web client and server from a clean checkout.
- Review all third-party dependency and asset licences.
- Complete security review of authentication, workspace isolation, file upload, and secrets.
- Verify backup, restore, retention, and deletion behavior.
- Complete payment, privacy, tax, and consumer-term review with responsible adult oversight.
- Test on small Android and iPhone browser viewports.
- Do not accept customer payments until the paid service and support process are actually available.
