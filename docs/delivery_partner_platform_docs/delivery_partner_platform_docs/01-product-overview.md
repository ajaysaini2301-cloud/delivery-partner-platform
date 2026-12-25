# 01 — Product Overview

## Product vision
> Direction updated 2026-12-25: the platform now connects Customers with Partners for any service that Partners create themselves (one service per Partner account, approved by an Admin; e.g. electrician, plumbing, AC repair, parcel delivery). See `customer_partner_connection_vision.md`. The delivery-specific principles below still apply to the Delivery category; purchase-on-behalf (errands) remains out of scope until its money flow is decided.

A platform that connects Customers who need a product picked up and delivered with nearby Delivery Partners who can accept and complete the delivery.

## MVP users
### Customer
- Creates a delivery request.
- Provides product, pickup/source and destination details.
- Chooses delivery timing.
- Chooses a pricing mode and initial offer.
- Selects one or more Partners or opens the request to eligible Partners.
- Discusses details and delivery charges with an accepting Partner.
- Confirms the final agreement and tracks delivery.

### Delivery Partner
- Registers and verifies contact details.
- Waits for Admin approval before using Partner services.
- Manually switches Online after approval.
- Receives eligible delivery offers.
- Accepts or declines an offer.
- Discusses details and price with the Customer.
- Performs pickup and delivery after mutual confirmation.

## MVP exclusions
- Seller role, seller portal and seller integrations.
- Product catalogue or marketplace.
- Platform-managed product purchase by Partner.
- Automated product sourcing or shop integrations.
- Native mobile apps (web first).

## Product principles
- Customer pays the product price directly in advance; Partner does not purchase the product.
- Partner is responsible for pickup and delivery, not product procurement/payment.
- Acceptance reserves an opportunity temporarily; it does not by itself confirm the delivery.
- Final delivery confirmation requires mutual agreement.
- Confirmed product details and delivery charge are locked unless both parties agree to a change.
- Partner approval and Partner Online availability are separate states.
- Backend/database rules are authoritative; frontend state or socket events alone must never decide assignment.
