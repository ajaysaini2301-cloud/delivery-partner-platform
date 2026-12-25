# Customer–Partner Connection Vision

Status: approved (2026-12-25). Decision records in `09-open-decisions.md`: "Multi-service Customer–Partner connection" and "Partner-created services and dynamic matching" (the latter supersedes the seeded catalogue).

## The model
A dynamic, service-based Partner marketplace. **Partners create the services they offer; there is no Admin catalogue.** As Partners join, new kinds of services appear on their own (electrician, plumbing, parcel delivery, AC repair…).

**Partner creates service → Admin approves service → Customer describes requirement → system finds matching eligible Partners → Customer compares them → Customer sends the request → Partner accepts → existing price/agreement workflow → work → completion → review.**

## Principles
1. **One service per Partner account.** A Partner offers exactly one service; different Partners may offer the same type.
2. **Admin approval per service.** Only approved services of KYC-approved, active Partners are matched. Changing a service's name, description or mode needs re-approval; price, area and availability do not.
3. **Customers describe, they do not pick from a catalogue.** Matching uses the words of the requirement against Partners' service names and descriptions (PostgreSQL full-text search, no AI), plus service area, availability and capacity. Never all Partners.
4. **Explainable matches.** Each match shows the Partner's service, matched words, self-declared experience, price information, distance, KYC-verified flag, platform reviews and completed jobs.
5. **Acceptance ≠ agreement.** Work is booked only after both sides agree on the price/terms.
6. **Private by default.** No contact details; exact address only after connection; communication in the platform.
7. **Backend authoritative; no fake paths** (no simulated payments, OTP or verification).

## Two request types
| Request type | Partner service mode | After connection |
|---|---|---|
| Work at a location | `on_site` | Versioned agreement (price, scope, dates, materials) → start → progress → completion → Customer confirms |
| Move an item | `pickup_drop` | Price proposals/confirmation → pickup code → delivery code (existing delivery flow) |

## How a request reaches Partners (Customer's choice)
1. **One Partner** — they accept or decline; on decline the Customer picks another.
2. **Up to five Partners** — each accepts or declines; the Customer confirms one of those who accepted; the others wait on standby until terms are agreed.
3. **Broadcast (pickup-drop only)** — nearby eligible online Partners; the first acceptance wins (row lock + unique index).

## Not in this version
Partner profile/portfolio pages (existing profile unchanged; comparison uses match information), errand/purchase money flow, multi-partner projects, on-hold, automatic completion, dispute mediation, payments/commission, AI matching, request attachments, Partner → Customer ratings.

## Document map
`customer_workflow.md`, `partner_workflow.md`, `matching_system_design.md`, `connection_and_agreement_lifecycle.md`, `database_gap_analysis.md`, `api_design.md`, `ui_ux_workflow.md`, `implementation_roadmap.md`.
