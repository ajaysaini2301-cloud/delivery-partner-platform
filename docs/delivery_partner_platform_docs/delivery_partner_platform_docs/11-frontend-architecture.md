# 11 — Frontend Architecture and File Structure

## Purpose
This document plans the React web frontend for three role-based experiences: Customer Dashboard, Delivery Partner Dashboard and Admin Dashboard. It is a target structure, not a command to create every file immediately. Inspect the existing repository, reuse existing code and create only what the current approved task needs.

## Planned stack
- React + TypeScript + Vite
- Tailwind CSS
- React Router
- TanStack Query for server state
- Zustand only where shared client state is needed
- React Hook Form + Zod for forms
- Existing API client or Axios
- Socket.IO client only for justified real-time features

Do not add duplicate libraries where an equivalent is already used.

## Application pages

### Public and authentication
- Home/Landing (if approved)
- Register
- Login
- Email/Mobile verification
- Forgot/Reset password
- Active role selection

### Customer Dashboard
- Overview
- Create Delivery
- Find Partners
- My Requests
- Request Details
- Active Delivery / Tracking
- Negotiations
- Messages (if communication method is approved)
- Delivery History
- Payments / Charges (when implemented)
- Profile / Settings

### Delivery Partner Dashboard
- Partner Approval Status
- Overview
- Availability (manual Online/Offline)
- Incoming Offers
- Offer Details
- My Deliveries
- Active Delivery
- Negotiations
- Messages (if approved)
- Delivery History
- Earnings (after settlement rules are finalized)
- Notifications
- Profile / Settings

### Admin Dashboard
- Overview
- Partner Applications
- Partner Review / Details
- Approved Partners
- Rejected Partners
- Customer Management
- Delivery Management
- Disputes / Complaints (after policies are defined)
- Commission / Reports (after financial rules are defined)
- Admin Profile / Settings

## Proposed folder structure

Reconcile this with the actual repository before creating files.

```text
frontend/
├── public/
└── src/
    ├── assets/
    │   ├── images/
    │   ├── icons/
    │   └── fonts/
    ├── components/
    │   ├── common/
    │   ├── forms/
    │   ├── feedback/
    │   └── navigation/
    ├── layouts/
    │   ├── PublicLayout.tsx
    │   ├── CustomerLayout.tsx
    │   ├── PartnerLayout.tsx
    │   └── AdminLayout.tsx
    ├── pages/
    │   ├── public/
    │   ├── auth/
    │   ├── customer/
    │   ├── partner/
    │   └── admin/
    ├── features/
    │   ├── auth/
    │   ├── customer/
    │   ├── partner/
    │   ├── admin/
    │   ├── delivery/
    │   ├── matching/
    │   ├── negotiation/
    │   └── notifications/
    ├── services/
    │   ├── apiClient.ts
    │   ├── authService.ts
    │   ├── customerService.ts
    │   ├── partnerService.ts
    │   ├── adminService.ts
    │   └── deliveryService.ts
    ├── routes/
    │   ├── AppRouter.tsx
    │   ├── ProtectedRoute.tsx
    │   └── RoleRoute.tsx
    ├── hooks/
    ├── context/
    │   └── AuthContext.tsx
    ├── store/
    ├── types/
    ├── schemas/
    ├── utils/
    ├── constants/
    ├── App.tsx
    └── main.tsx
├── .env.example
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## Page and file examples

### Customer pages
- `CustomerOverviewPage.tsx`
- `CreateDeliveryPage.tsx`
- `FindPartnersPage.tsx`
- `RequestsPage.tsx`
- `RequestDetailsPage.tsx`
- `ActiveDeliveryPage.tsx`
- `NegotiationsPage.tsx`
- `MessagesPage.tsx`
- `DeliveryHistoryPage.tsx`
- `PaymentsPage.tsx`
- `CustomerProfilePage.tsx`

### Partner pages
- `PartnerApprovalStatusPage.tsx`
- `PartnerOverviewPage.tsx`
- `AvailabilityPage.tsx`
- `IncomingOffersPage.tsx`
- `OfferDetailsPage.tsx`
- `MyDeliveriesPage.tsx`
- `ActiveDeliveryPage.tsx`
- `NegotiationsPage.tsx`
- `DeliveryHistoryPage.tsx`
- `EarningsPage.tsx`
- `NotificationsPage.tsx`
- `PartnerProfilePage.tsx`

### Admin pages
Implemented in Stage 3:
- `AdminLoginPage.tsx`
- `AdminApplicationsPage.tsx`
- `AdminApplicationDetailPage.tsx`

Planned future pages (not implemented): `AdminOverviewPage.tsx`, `ApprovedPartnersPage.tsx`, `RejectedPartnersPage.tsx`, `CustomersPage.tsx`, `DeliveriesPage.tsx`, `DisputesPage.tsx`, `CommissionReportsPage.tsx`, `AdminProfilePage.tsx`.

Match existing naming conventions and avoid duplicate pages.

## Layout and navigation

### Customer navigation
Overview, Create Delivery, Find Partners, My Requests, Active Delivery (when relevant), Negotiations, Messages (if approved), Delivery History, Payments (when implemented), Profile/Settings, Logout.

### Partner navigation
Overview, Availability, Incoming Offers, My Deliveries, Active Delivery (when relevant), Negotiations, Messages (if approved), Delivery History, Earnings (after finance rules), Notifications, Profile/Settings, Logout.

Partner approval gating:
- `pending` or not submitted: onboarding workspace (profile/photo/KYC) only; Partner operations stay blocked.
- `rejected`: show final rejection state and keep profile/documents read-only; next steps depend on the still-open revocation/re-application policy.
- `approved`: approval unlocks Partner operations server-side after the Partner manually switches the active role; it must not automatically make the Partner Online.

### Admin navigation
Current Stage 3 Admin console navigation: Partner applications, Admin identity display, Main site link and Log out. Future planned sections: Overview, Approved/Rejected Partners, Customers, Deliveries, Disputes (when defined), Commission/Reports (when defined), Profile/Settings.

## Routing and authorization
- Public pages do not require login.
- Authenticated pages require a valid session.
- Customer pages require active Customer role.
- Partner onboarding pages require an active account with an assigned Partner role; Partner operations require active Partner role and server-confirmed approval.
- Admin pages require a server-confirmed Admin identity.
- Frontend route guards are for navigation only. Every protected backend API must enforce authorization.
- Handle unauthenticated, unauthorized, pending and rejected states explicitly.
- Do not trust role/approval values stored only in local storage.

## Page-to-backend mapping

| Frontend page/domain | Backend dependency |
|---|---|
| Registration | Registration/account APIs |
| Contact verification | OTP verification and delivery APIs |
| Customer overview | Customer summary API |
| Create delivery | Request create/validation API |
| Find Partners | Location and matching APIs |
| My Requests | Customer request APIs |
| Request details | Request detail and transition APIs |
| Partner availability | Availability API |
| Incoming offers | Partner offer APIs |
| Negotiations | Negotiation APIs |
| Active delivery | Delivery lifecycle APIs |
| Admin applications | Admin Partner application APIs |
| Admin reports | Authorized reporting APIs |

Define exact request/response contracts in each task specification before implementation.

## Shared components to consider
AppSidebar, AppHeader, PageHeader, Breadcrumbs, StatCard, DataTable, SearchInput, FilterBar, StatusBadge, ConfirmDialog, FormField, PasswordField, OtpInput, EmptyState, LoadingState, ErrorState, Pagination and NotificationBell.

Create reusable components only when reuse or a clear responsibility justifies them.

## API integration rules
- Use a shared API client and central authentication/session handling.
- Keep API calls in service modules or the existing feature pattern.
- Use typed request/response models.
- Handle loading, validation errors, network errors, expired sessions and authorization failures.
- Vite environment variables are public in the browser bundle. Never place backend secrets there.
- Do not hardcode OTPs, approval status, request status, agreed prices or payment success.

## UI quality requirements
- Responsive desktop, tablet and mobile layouts.
- Consistent typography, spacing, colour tokens and component states.
- Accessible labels, keyboard navigation and focus states.
- Loading, empty, success and error states.
- Confirm destructive actions.
- Paginate large tables.
- Minimize unnecessary exposure of personal and location data.
- Follow an existing design system if present.

## Testing
- Route access by authentication and role.
- Pending/approved/rejected Partner states.
- Admin route protection.
- Form validation and API error handling.
- Responsive and accessibility checks for critical flows.
- Regression tests for registration and login.

## Implemented Partner onboarding routes (2026-12-22)

Files: `src/types/partner.ts`, `src/services/partnerService.ts`, `src/schemas/partnerValidation.ts`, `src/utils/partnerPresentation.ts`, `src/routes/PartnerRoute.tsx`, `src/layouts/PartnerLayout.tsx`, `src/components/partner/{Feedback,KycStatusBadge,UploadProgressBar,DocumentUploadCard}.tsx`, `src/pages/partner/{PartnerProfilePage,EditPartnerProfilePage,PartnerKycPage,KycStatusPage}.tsx`.

- `BrowserRouter` wraps `App`; `/` retains login/registration/session/account behavior, and `/partner` nests onboarding routes (`profile`, `profile/edit`, `kyc`, `kyc/status`) with a redirect fallback.
- `PartnerRoute` blocks rendering for unauthenticated users or accounts without the `partner` role; every API call still enforces backend authorization and fresh server state.
- `AccountPanel` exposes the workspace link to `partner`-role accounts and keeps active-role switching separate; approval gates the Partner role switch.
- Onboarding pages include client validation, loading/error states, upload progress, private blob previews/downloads with object URL cleanup, locked/status explanations, and explicit 401 session-expiry handling.
- `src/services/partnerService.ts` calls the real API through `api` and the multipart `uploadApi` client; no mock data or fake success states are used.
- The Partner onboarding implementation originally had no Admin routes; the separate Admin console was added on 2026-12-23 as documented below.

## Implemented Admin console routes (2026-12-23)

Files: `src/types/admin.ts`, `src/services/adminService.ts`, `src/utils/adminPresentation.ts`, `src/routes/AdminRoute.tsx`, `src/layouts/AdminLayout.tsx`, `src/components/admin/{AdminPhotoPanel,AdminDocumentList,AdminReviewPanel}.tsx`, `src/pages/admin/{AdminLoginPage,AdminApplicationsPage,AdminApplicationDetailPage}.tsx`.

- `App.tsx` adds `/admin/login` standalone and `/admin` protected routes (`index → /admin/applications`, `applications`, `applications/:partnerId`, fallback redirect). Existing `/` and `/partner` routes remain separate.
- `AdminRoute` checks `GET /api/admin/auth/me` independently from Customer/Partner session restoration; unauthenticated visits redirect to `/admin/login` with a safe return path, inactive Admin accounts show an access-unavailable screen, and network failures show a retry state.
- `AdminLoginPage` submits email/mobile and password, supports show/hide password, handles existing sessions and maps authentication errors; it states that Admin accounts are CLI-provisioned and separate from public accounts.
- `AdminApplicationsPage` keeps status, search and offset in URL query parameters, supports pagination (20 per page), loading/error/empty/out-of-range states, and links to detail with list filters preserved.
- `AdminApplicationDetailPage` renders application summary, profile, private profile photo, current KYC documents, append-only review history and `AdminReviewPanel`. The review panel derives available actions from `allowed_review_targets`, enforces reason/document/final-confirmation rules client-side (backend remains authoritative), and updates the application from the review response.
- Private photos/documents are fetched as authenticated blobs only, shown via object URLs or downloaded through temporary anchors; object URLs are revoked on cleanup and nothing private is stored in browser storage. `401` responses route through session-expiry handling back to `/admin/login`.
- `AdminRoute` is navigation-only; every Admin API still enforces active Admin authorization, `Cache-Control: private, no-store` and private-file headers server-side.

## Multi-service routes (2026-12-25)
See `ui_ux_workflow.md`. Current (after the Partner-created-services change): `/customer/requests/new` (describe your work, no category cards), `/customer/requests/new/pickup-drop` (existing delivery form without partner selection), `/partner/service` (the Partner's single service), `/partner/offers/:offerId`, `/admin/services`, `/admin/reports`. Request pages use `components/delivery/SendToPartners.tsx` (matches + send option) and `ResponsesPanel.tsx` (Partner replies + confirm). `DeliveryDetailPage` renders `components/delivery/QuoteRequestDetail.tsx` for quote requests; shared detail UI lives in `components/delivery/detailUi.tsx`.

## Implementation discipline
For each task:
1. Inspect current frontend structure and conventions.
2. Identify existing layouts, components, routes and API client.
3. Map the task to this document and business rules.
4. List exact files to add/change and why.
5. Define page behaviour and backend API contract.
6. Implement only the current approved task.
7. Run focused tests and report actual results.
8. Update this document when an approved decision changes.

This document describes the target frontend architecture. It does not mean all pages should be built in one task.
