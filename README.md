# এই ভাই (Ei Bhai)

**Restaurant ordering, made simpler.** Ei Bhai is a multi-tenant QR ordering SaaS concept for restaurants in Bangladesh. Guests scan a table QR code to browse the menu and order without creating an account; restaurant teams manage orders and service from their own workspaces.

- **Website / demo:** [eivhai.com](https://eivhai.com)
- **Audience:** Bangladeshi restaurants
- **Product model:** Prepaid monthly subscriptions, with a 30-day free trial

> **Project status:** The current product is a React + TypeScript hosted demo. The production application is planned as a Laravel (PHP) API, MySQL database, and React PWA. The demo should not be treated as a production-ready service.

## Product features

- **QR menu and ordering:** Table-specific QR menus, browsing, and ordering without customer login.
- **Kitchen display:** Order queue with timers to help kitchen teams track preparation.
- **Table service:** Waiter-call requests and bill splitting.
- **Flexible fulfillment:** Parcel/takeaway ordering and pre-booking.
- **Restaurant operations:** Expense tracking and promotional offers.
- **Guest experience:** Anonymous feedback, waiting-room games, and an ebook reader.
- **Offline-first workflows:** Sync designed for customer, waiter, kitchen, and management roles when connectivity returns.
- **Optional hardware bundle:** Tablet and printer options for participating restaurants.
- **Platform administration:** A super admin panel for platform-level operations.

These describe the intended product scope; feature availability in the hosted demo may differ.

## Roles

| Role | Intended use |
| --- | --- |
| Customer | Browse a table QR menu and place an order without signing in. |
| Waiter | Receive table-service requests and assist with orders and bills. |
| Kitchen | View incoming orders and monitor preparation timers. |
| Restaurant owner / manager | Manage restaurant operations such as menus, offers, expenses, bookings, and feedback. |
| Super admin | Administer the multi-tenant platform. |

## Plans

Monthly plans are prepaid. A 30-day free trial is offered.

| Plan | Monthly price |
| --- | ---: |
| Basic | ৳499 |
| Standard | ৳999 |
| Premium | ৳1,999 |

Plan limits, included features, payment methods, and trial eligibility are not specified here; confirm them with Ei Bhai before subscribing.

## Technology

| Stage | Stack |
| --- | --- |
| Current hosted demo | React, TypeScript |
| Planned production platform | Laravel (PHP) API, MySQL, React PWA |

## Try it and local setup

Visit [eivhai.com](https://eivhai.com) to access the hosted demo.

This repository currently contains the README only; it does not include application source code, dependency manifests, or runnable setup scripts. A local installation is therefore not available from this checkout. Local development instructions will be added when the application source is published here.

### Demo PIN warning

If the demo provides a PIN, treat it as a public demonstration credential: do not use a real or reused PIN, password, or other sensitive information. Demo access is not a substitute for production authentication.

## Production readiness

The hosted demo is not evidence that the planned production platform is complete. Before production launch, the project still needs, at minimum:

- The production Laravel API, MySQL schema, and React PWA.
- Secure authentication and authorization, including verified tenant isolation and protected super-admin access.
- Reliable offline data storage, sync, and conflict handling across roles.
- Subscription billing and plan enforcement.
- Production deployment, backups, monitoring, and operational support.
- Validation of tablet and printer compatibility and integrations.
- Security, privacy, and end-to-end testing for restaurant workflows.

## Roadmap

1. Publish the application source and document a reproducible local development setup.
2. Build the production API, data model, tenant isolation, and role-based access.
3. Deliver the restaurant PWA and core QR ordering, kitchen, and waiter workflows.
4. Add offline sync, billing, operational features, and super-admin tooling.
5. Validate hardware bundles, run security and workflow testing, and prepare production operations.

Roadmap items are plans, not delivery commitments.
