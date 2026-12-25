# UI/UX Workflow — Partner-Created Services

Rules: one primary action per screen; actions from server `allowed_actions`; loading / empty / error / success states; no fake data; existing layouts and colours.

## Customer
| Page | Route | Primary action |
|---|---|---|
| New request (describe) | `/customer/requests/new` | Continue to matching partners — request type choice (work at a location / move an item), title, description, address + area, timing, budget |
| Pickup & drop form | `/customer/requests/new/pickup-drop` | Create request (existing form without partner selection) |
| Request detail | `/customer/requests/:id` | While open: **Choose partners** card (matches with explanation, radio: one partner / up to 5 / broadcast for pickup-drop, radius slider, Send). **Partner replies** card (accepted / waiting / declined; Confirm; Message). Then the existing price/agreement, progress, completion, review, report sections. |

Empty states: "No matching partners right now — try a larger radius or add more detail".

## Partner
| Page | Route | Primary action |
|---|---|---|
| My service | `/partner/service` | Submit for approval / Save changes — status chip (Waiting for admin approval / Approved / Not approved / Suspended), Admin note, history, D4 warning when an edit needs re-approval, reviews |
| Requests | `/partner/offers` | Accept / Decline (pickup-drop inline) or View and respond (on-site); each card explains what Accept does |
| Request detail | `/partner/offers/:offerId` | Accept request (optional quote + message), Not for me, Withdraw acceptance, messages after accepting a multi-Partner request |
| Jobs | `/partner/deliveries`, `/partner/deliveries/:id` | Existing job pages |

## Admin
| Page | Route | Primary action |
|---|---|---|
| Partner services | `/admin/services` | Review → Approve / Reject (reason) / Suspend (reason) / Reinstate; filters and search |
| Problem reports | `/admin/reports` | Mark reviewed |

Removed pages: service-category picker, category service-request form, multi-category "My services".
