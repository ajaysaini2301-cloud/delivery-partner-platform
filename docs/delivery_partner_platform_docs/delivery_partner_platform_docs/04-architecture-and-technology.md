# 04 — Architecture and Technology

## Architecture style
Use a modular monolith for MVP. Keep domain boundaries clear without prematurely splitting into microservices.

## Proposed stack
### Frontend
- React
- TypeScript
- Vite
- Tailwind CSS
- React Router
- TanStack Query
- Zustand where shared client state is actually needed
- React Hook Form and Zod for forms/validation
- Axios or the existing API client
- Socket.IO client for justified real-time features

### Backend
- Python
- Flask
- Flask-SocketIO for real-time communication where required
- Existing application configuration and authentication conventions

### Data and infrastructure
- PostgreSQL
- PostGIS for proximity/location queries
- Redis for suitable temporary state, presence, cache and coordination
- Docker
- Nginx for deployment/reverse proxy as appropriate

## Database access — mandatory restriction
- Use raw SQL with psycopg2.
- Reuse the project's existing database connection utilities/pool.
- Use parameterized queries.
- Use explicit transactions for critical state changes.
- Use manual SQL migration files.
- Do not use SQLAlchemy, Flask-SQLAlchemy, Flask-Migrate, Alembic or GeoAlchemy2.

## Backend responsibility
- Authentication and authorization.
- Validation and business rules.
- Partner approval enforcement.
- Matching and atomic offer acceptance.
- Pricing and negotiation state.
- Request lifecycle transitions.
- Audit events and notifications.

## Frontend responsibility
- Present role-appropriate screens.
- Collect and validate input for usability.
- Display server-authoritative statuses.
- Handle loading, empty, error and retry states.
- Never act as the source of truth for approval, assignment, price agreement or request status.

## Security baseline
- Strong password hashing (Argon2id preferred).
- Secure session/token handling consistent with the existing app.
- HttpOnly/Secure/SameSite cookie settings where cookie auth is used.
- RBAC and backend checks on every protected endpoint.
- Rate limits for authentication and sensitive actions.
- Strict validation and parameterized SQL.
- Upload validation if document uploads are later approved.
- Controlled location sharing.
- Audit logs for privileged and critical transitions.
- Secrets only in backend environment configuration; never in frontend bundles.

## External providers not selected
Maps/geocoding, OTP/SMS/email, payment, push notifications and object storage providers remain undecided. Do not fake provider success. Implement integrations only after provider and behaviour decisions are approved.
