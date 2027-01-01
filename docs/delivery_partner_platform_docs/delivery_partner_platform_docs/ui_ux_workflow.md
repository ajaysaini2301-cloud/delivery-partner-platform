# UI/UX Workflow — Partner-Created Services

Rules: one primary action per screen; actions from server `allowed_actions`; loading / empty / error / success states; no fake data; existing layouts and colours.

## Customer
| Page | Route | Primary action |
|---|---|---|
| Dashboard | `/customer/dashboard` | Always-visible map: active delivery route pins, active service work-location pin, or default India overview with a message when no order is active; single active order card + recent orders |
| New request (describe) | `/customer/requests/new` | Continue to matching partners — request type choice (work at a location / move an item), title, description, address + area, timing, budget |
| Pickup & drop form | `/customer/requests/new/pickup-drop` | Create request (existing form without partner selection) |
| Request detail | `/customer/requests/:id` | While open: **Choose partners** card (matches with explanation, radio: one partner / up to 5 / broadcast for pickup-drop, radius slider, Send). **Partner replies** card (accepted / waiting / standby; Confirm for accepted or waiting, Remove for waiting; Message). Then the existing price/agreement, progress, completion, review, report sections. |

Empty states: "No matching partners right now — try a larger radius or add more detail".

## Partner
| Page | Route | Primary action |
|---|---|---|
| Dashboard | `/partner/dashboard` | Always-visible map: active delivery route or service work-location pin; no active job shows fresh live location (when online) or service base location, else default India overview with a message |
| Profile & KYC | `/partner/profile?tab=profile\|kyc\|status`, `/partner/profile/edit` | Read-only profile/KYC tabs, standalone profile edit; KYC messaging explains service can be added/updated while KYC is under review and both are approved together |
| My service | `/partner/service`, `/partner/service/new`, `/partner/service/edit` | Read-only view + add/edit form modules tied to the same `GET/PUT /api/partner/service`; KYC-first guidance when KYC is not submitted yet, combined-approval guidance while KYC is pending, status chip (Waiting for admin approval / Approved / Not approved / Suspended), Admin note, history, D4 warning when an edit needs re-approval, reviews |
| Requests | `/partner/offers` | Accept / Decline (pickup-drop inline) or View and respond (on-site); each card explains what Accept does |
| Request detail | `/partner/offers/:offerId` | Accept request (optional quote + message), Not for me, Withdraw acceptance, messages after accepting a multi-Partner request |
| Jobs | `/partner/deliveries`, `/partner/deliveries/:id` | Existing job pages |
| Messages | `/partner/messages`, `/partner/messages/:requestId` | Conversation list of the Partner's own customers (active + completed); select a thread to read the full chat history, send while active, read-only after completion |

## Admin
| Page | Route | Primary action |
|---|---|---|
| Applications | `/admin/applications`, `/admin/applications/:partnerId` | Review KYC + partner service together; detail shows the service summary, history and a combined-approval note; approving KYC also approves any pending service. List shows a "Service pending" badge. |
| Partner services | `/admin/services` | Review → Approve / Reject (reason) / Suspend (reason) / Reinstate; filters and search; Approve is hidden until Partner KYC is approved, with a note linking to the partner application |
| Problem reports | `/admin/reports` | Mark reviewed |

Removed pages: service-category picker, category service-request form, multi-category "My services".
