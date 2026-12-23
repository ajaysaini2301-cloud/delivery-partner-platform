# Delivery Partner Platform — Project Documentation

## Purpose
This documentation is the product and engineering source of truth for the Delivery Partner Platform. Development must follow these documents and the staged task roadmap.

## MVP boundary
- Roles: Customer and Delivery Partner.
- Seller/shop/product sourcing integrations are out of scope for MVP.
- Customer and Partner coordinate product/shop/pickup details directly.
- Web application first; architecture should allow future mobile clients.
- One account may eventually have multiple role capabilities, but only one active role at a time (Option A).

## Document map
| File | Purpose |
|---|---|
| `01-product-overview.md` | Product vision, users, MVP scope and exclusions |
| `02-business-rules.md` | Confirmed business rules and constraints |
| `03-workflows-and-lifecycle.md` | Main user journeys and request lifecycle |
| `04-architecture-and-technology.md` | Technical architecture and stack constraints |
| `05-data-model-planning.md` | Data entities and database design direction |
| `06-api-and-ui-planning.md` | API domains and frontend screens to plan |
| `07-development-roadmap.md` | Stages, task order and completion gates |
| `08-task-execution-template.md` | Standard format for implementing one task at a time |
| `09-open-decisions.md` | Decisions that must not be silently guessed |
| `10-architecture-gap-report.md` | Audited repository baseline, gaps and staged implementation plan |
| `11-frontend-architecture.md` | Frontend pages, routing, API integration and UI quality rules |

## Working rules
1. Read the relevant documentation before starting a task.
2. Work on exactly one task at a time.
3. Before coding, explain requirements, existing state, flow, edge cases and files expected to change.
4. Inspect the existing repository before proposing file paths or rewriting files.
5. Preserve the current architecture where reasonable; do not create duplicate layers or duplicate functionality.
6. Use production-oriented implementation. Do not use fake APIs, fake OTP delivery, simulated payments or hardcoded success.
7. Do not claim tests passed unless they were actually run.
8. After implementation, report changed files, migration effects, tests and remaining risks.
9. Update these documents when an approved product decision changes.
10. Do not begin the next task until the current task is reviewed and accepted.

## Technology constraints
- Backend: Python + Flask.
- Database: PostgreSQL with PostGIS where geospatial queries are needed.
- Database access: raw SQL using psycopg2 and the existing connection utilities/pool.
- Strictly no SQLAlchemy, Flask-SQLAlchemy, Flask-Migrate, Alembic or GeoAlchemy2.
- Manual SQL migrations.
- Redis for suitable temporary coordination/cache/presence workloads.
- Frontend: React + TypeScript + Vite + Tailwind CSS.
- Real-time features: Flask-SocketIO where justified.
- Architecture: modular monolith, not microservices.
