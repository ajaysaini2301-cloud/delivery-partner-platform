# Matching System Design

Implemented in `backend/app/services/catalog_service.py` (`find_matching_partners`, `eligibility_error`, `partner_cards`). Matching is separate from sending, acceptance and agreement.

## Hard filters (all must pass)
| # | Rule | On-site | Pickup-drop |
|---|---|---|---|
| 1 | Partner KYC approved and account active | ✓ | ✓ |
| 2 | Partner's service `approval_status = 'approved'`, `accepting_work`, mode matches the request | ✓ | ✓ |
| 3 | Relevance: service name/description share at least one meaningful word with the requirement | required | ranking only |
| 4 | Distance ≤ min(Customer radius, service radius) | base location → work site | live location → pickup |
| 5 | Availability | accepting work | online, location updated within 10 min |
| 6 | Workload | active on-site jobs < capacity | no active pickup-drop job |
| 7 | Not the Customer; (when sending) no live offer already on this request | ✓ | ✓ |

## Relevance
- `partner_services.search_vector` is a stored generated `tsvector` (`english` configuration): service name weighted A, description weighted B; GIN index.
- Requirement words come from the title + description (on-site) or item description + notes (pickup-drop). Letters/digits only; English stop words are removed by PostgreSQL; a short list of generic English/Hinglish words (need, help, home, work, kaam, ka, hai…) is removed in code so they cannot match unrelated services.
- Query: OR of the words (`to_tsquery('english', 'w1 | w2 | …')`); rank with `ts_rank`. `matched_words` lists the Customer's own words that hit the service (explanation).
- Limitation: synonyms are matched only if the Partner used those words in the description.

## Ordering
Relevance desc → distance asc → experience desc → Partner id.

## Explanation shown to Customers
Service name and description, matched words, price information, self-declared experience, working hours, vehicle (pickup-drop), distance (0.1 km), KYC verified, platform rating/count, completed jobs. Never contact data or coordinates.

## Re-validation and concurrency
- Eligibility is re-checked when a Partner accepts and when the Customer confirms (`eligibility_error`), under a `FOR UPDATE` lock on the request and the Partner's `partner_profiles` row.
- Broadcast/one-Partner pickup-drop acceptance keeps the existing row lock + unique index `delivery_requests_one_active_job_per_partner_idx` (instant jobs only).
- Auto-offer when a pickup-drop Partner goes online: open broadcast requests nearby, capped at 10 live responses.
- Expiry stays lazy (`sweep`).
