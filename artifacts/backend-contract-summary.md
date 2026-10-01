# Backend contract probe — 2026-10-01T11:20:42.892Z

API: https://pride-portal-backend-v1-eta.vercel.app
Frontend origin: https://staff-portal-dev-v1.vercel.app
Authenticated account supplied: false

## Findings
- **info** Route inventory: 93 protected, 34 missing, 10 wrong-method, 3 other
- **warning** Frontend candidate route missing on the backend: GET /api/auth/me — {"status":404}
- **warning** Frontend candidate route missing on the backend: GET /api/documents/PH-DOC-1 — {"status":404}
- **warning** Frontend candidate route missing on the backend: PATCH /api/documents/PH-DOC-1 — {"status":404}
- **warning** Frontend candidate route missing on the backend: DELETE /api/documents/PH-DOC-1 — {"status":404}
- **warning** Frontend candidate route missing on the backend: GET /api/questions — {"status":404}
- **warning** Frontend candidate route missing on the backend: GET /api/forms — {"status":404}
- **warning** Frontend candidate route missing on the backend: GET /api/notifications/preferences — {"status":404}
- **warning** Frontend candidate route missing on the backend: PUT /api/notifications/preferences — {"status":404}
- **warning** Frontend candidate route missing on the backend: GET /api/backgrounds/1 — {"status":404}
- **warning** Frontend candidate route missing on the backend: PATCH /api/backgrounds/1 — {"status":404}
- **warning** Frontend candidate route missing on the backend: DELETE /api/backgrounds/1 — {"status":404}
- **warning** Frontend candidate route missing on the backend: POST /api/backgrounds/upload — {"status":404}
- **warning** Frontend candidate route missing on the backend: GET /api/moderation — {"status":404}
- **warning** Frontend candidate route missing on the backend: GET /api/birthdays — {"status":404}
- **warning** Frontend candidate route missing on the backend: GET /api/resources — {"status":404}
- **warning** Frontend candidate route missing on the backend: GET /api/handbook — {"status":404}
- **warning** Frontend candidate route missing on the backend: GET /api/mentorship — {"status":404}
- **warning** Frontend candidate route missing on the backend: GET /api/activity — {"status":404}
- **warning** Frontend candidate route missing on the backend: POST /api/reports — {"status":404}
- **warning** Frontend candidate route missing on the backend: GET /api/setup — {"status":404}
- **warning** Frontend candidate route missing on the backend: GET /api/bootstrap — {"status":404}
- **warning** Frontend candidate route missing on the backend: GET /api/init — {"status":404}
- **warning** Frontend candidate route missing on the backend: GET /api/seed — {"status":404}
- **warning** Frontend candidate route missing on the backend: POST /api/auth/register — {"status":404}
- **warning** Frontend candidate route missing on the backend: POST /api/register — {"status":404}
- **warning** Frontend candidate route missing on the backend: GET /api/auth/reset — {"status":404}
- **warning** Frontend candidate route missing on the backend: POST /api/auth/forgot-password — {"status":404}
- **warning** Frontend candidate route missing on the backend: POST /api/media — {"status":404}
- **warning** Frontend candidate route missing on the backend: POST /api/media/upload — {"status":404}
- **warning** Frontend candidate route missing on the backend: POST /api/uploads — {"status":404}
- **warning** Frontend candidate route missing on the backend: POST /api/uploads/sign — {"status":404}
- **warning** Frontend candidate route missing on the backend: POST /api/upload — {"status":404}
- **warning** Frontend candidate route missing on the backend: POST /api/files — {"status":404}
- **warning** Frontend candidate route missing on the backend: GET /api/cloudinary — {"status":404}
- **info** Unexpected unauthenticated status for GET /api/auth/session — {"status":200}
- **info** Unexpected unauthenticated status for POST /api/auth/login — {"status":400,"code":"bad_request"}
- **info** Unexpected unauthenticated status for POST /api/auth/logout — {"status":200}
- **info** No PROBE_IDENTIFIER/PROBE_PASSWORD supplied: authenticated session, mutation, authorization and logout-invalidation contracts were not verified

## Route results
| Phase | Route | Status | Code / allowed origin | Foreign origin |
| --- | --- | --- | --- | --- |
| frontendServing |  / | 200 | - |
| frontendServing |  /login | 404 | - |
| frontendServing |  /dashboard | 200 | - |
| frontendDeployment |  / | 200 | - |
| frontendDeployment |  /dashboard | 200 | - |
| frontendBundle |   | undefined | - |
| browserCorsSimulation | GET /api/auth/session | 200 | - |
| browserCorsSimulation | GET /api/auth/session | 200 | - |
| browserCorsSimulation | OPTIONS /api/auth/login | 204 | - |
| browserCorsSimulation | POST /api/auth/login | 401 | unauthorized |
| public | GET /api/health | 200 | - |
| public | GET /api/auth/session | 200 | - |
| public | GET /api/auth/discord | 501 | not_implemented |
| public | GET /api/public/applications | 200 | - |
| public | GET /api/public/applications/staff | 404 | - |
| publicValidation | GET /api/public/applications/some-slug | 404 | - |
| publicValidation | GET /api/public/applications?slug=staff | 404 | not_found |
| publicValidation | POST /api/public/applications | 400 | bad_request |
| loginValidation | POST /api/auth/login | 400 | bad_request |
| loginValidation | POST /api/auth/login | 400 | bad_request |
| loginValidation | POST /api/auth/login | 400 | bad_request |
| loginValidation | POST /api/auth/login | 401 | unauthorized |
| loginValidation | POST /api/auth/login | 401 | unauthorized |
| foreignOriginMutation | POST /api/auth/login | 403 | forbidden |
| preflight | POST /api/auth/login | 204 | https://staff-portal-dev-v1.vercel.app | - |
| preflight | POST /api/auth/logout | 204 | https://staff-portal-dev-v1.vercel.app | - |
| preflight | POST /api/auth/password | 204 | https://staff-portal-dev-v1.vercel.app | - |
| preflight | POST /api/auth/session/renew | 204 | https://staff-portal-dev-v1.vercel.app | - |
| preflight | GET /api/auth/session | 204 | https://staff-portal-dev-v1.vercel.app | - |
| preflight | GET /api/staff | 204 | https://staff-portal-dev-v1.vercel.app | - |
| preflight | GET /api/permissions/effective | 204 | https://staff-portal-dev-v1.vercel.app | - |
| preflight | PATCH /api/staff/PH-0001 | 204 | https://staff-portal-dev-v1.vercel.app | - |
| preflight | POST /api/documents | 204 | https://staff-portal-dev-v1.vercel.app | - |
| preflight | PATCH /api/documents/PH-DOC-1 | 204 | - | - |
| preflight | DELETE /api/documents/PH-DOC-1 | 204 | - | - |
| preflight | PUT /api/permissions | 204 | https://staff-portal-dev-v1.vercel.app | - |
| preflight | POST /api/evaluations | 204 | https://staff-portal-dev-v1.vercel.app | - |
| preflight | PATCH /api/calendar-events | 204 | https://staff-portal-dev-v1.vercel.app | - |
| preflight | PATCH /api/notifications | 204 | https://staff-portal-dev-v1.vercel.app | - |
| preflight | POST /api/training/assignments | 204 | https://staff-portal-dev-v1.vercel.app | - |
| preflight | POST /api/backgrounds | 204 | https://staff-portal-dev-v1.vercel.app | - |
| preflight | PATCH /api/settings | 204 | https://staff-portal-dev-v1.vercel.app | - |
| routeInventory | GET /api/auth/session | 200 | - |
| routeInventory | GET /api/auth/me | 404 | - |
| routeInventory | POST /api/auth/login | 400 | bad_request |
| routeInventory | POST /api/auth/logout | 200 | - |
| routeInventory | POST /api/auth/password | 401 | unauthorized |
| routeInventory | POST /api/auth/session/renew | 401 | unauthorized |
| routeInventory | POST /api/auth/impersonation | 401 | unauthorized |
| routeInventory | DELETE /api/auth/impersonation | 401 | unauthorized |
| routeInventory | GET /api/auth/sessions | 401 | unauthorized |
| routeInventory | POST /api/auth/sessions | 401 | unauthorized |
| routeInventory | GET /api/auth/login-history | 401 | unauthorized |
| routeInventory | GET /api/admin/sessions | 401 | unauthorized |
| routeInventory | POST /api/admin/sessions | 401 | unauthorized |
| routeInventory | GET /api/admin/login-history | 401 | unauthorized |
| routeInventory | GET /api/staff | 401 | unauthorized |
| routeInventory | POST /api/staff | 401 | unauthorized |
| routeInventory | GET /api/staff/me | 401 | unauthorized |
| routeInventory | GET /api/staff/history | 401 | unauthorized |
| routeInventory | POST /api/staff/history | 401 | unauthorized |
| routeInventory | PATCH /api/staff/history | 401 | unauthorized |
| routeInventory | GET /api/staff/administration | 405 | - |
| routeInventory | PATCH /api/staff/administration | 401 | unauthorized |
| routeInventory | GET /api/staff/directory | 401 | unauthorized |
| routeInventory | GET /api/staff/PH-0001 | 401 | unauthorized |
| routeInventory | PATCH /api/staff/PH-0001 | 401 | unauthorized |
| routeInventory | GET /api/staff/PH-0001/applications | 401 | unauthorized |
| routeInventory | GET /api/staff-records | 401 | unauthorized |
| routeInventory | POST /api/staff-records | 401 | unauthorized |
| routeInventory | PATCH /api/staff-records | 401 | unauthorized |
| routeInventory | DELETE /api/staff-records | 401 | unauthorized |
| routeInventory | GET /api/records | 401 | unauthorized |
| routeInventory | POST /api/records | 401 | unauthorized |
| routeInventory | PATCH /api/records | 401 | unauthorized |
| routeInventory | DELETE /api/records | 405 | - |
| routeInventory | GET /api/evaluations | 401 | unauthorized |
| routeInventory | POST /api/evaluations | 401 | unauthorized |
| routeInventory | PATCH /api/evaluations | 405 | - |
| routeInventory | GET /api/evaluations/templates | 401 | unauthorized |
| routeInventory | POST /api/evaluations/templates | 405 | - |
| routeInventory | GET /api/training | 401 | unauthorized |
| routeInventory | POST /api/training | 401 | unauthorized |
| routeInventory | GET /api/training/catalog | 401 | unauthorized |
| routeInventory | POST /api/training/catalog | 401 | unauthorized |
| routeInventory | PATCH /api/training/catalog | 401 | unauthorized |
| routeInventory | GET /api/training/assignments | 401 | unauthorized |
| routeInventory | POST /api/training/assignments | 401 | unauthorized |
| routeInventory | GET /api/documents | 401 | unauthorized |
| routeInventory | POST /api/documents | 401 | unauthorized |
| routeInventory | PATCH /api/documents | 401 | unauthorized |
| routeInventory | GET /api/documents/PH-DOC-1 | 404 | - |
| routeInventory | PATCH /api/documents/PH-DOC-1 | 404 | - |
| routeInventory | DELETE /api/documents/PH-DOC-1 | 404 | - |
| routeInventory | GET /api/documents/bookmarks | 401 | unauthorized |
| routeInventory | POST /api/documents/bookmarks | 401 | unauthorized |
| routeInventory | GET /api/documents/revisions | 401 | unauthorized |
| routeInventory | POST /api/documents/revisions | 401 | unauthorized |
| routeInventory | PATCH /api/documents/order | 401 | unauthorized |
| routeInventory | GET /api/documents/collaborators | 405 | - |
| routeInventory | POST /api/documents/collaborators | 401 | unauthorized |
| routeInventory | DELETE /api/documents/collaborators | 401 | unauthorized |
| routeInventory | GET /api/applications | 401 | unauthorized |
| routeInventory | POST /api/applications | 401 | unauthorized |
| routeInventory | PATCH /api/applications | 401 | unauthorized |
| routeInventory | GET /api/applications/submissions | 401 | unauthorized |
| routeInventory | PATCH /api/applications/submissions | 401 | unauthorized |
| routeInventory | GET /api/applications/privacy | 401 | unauthorized |
| routeInventory | PUT /api/applications/privacy | 401 | unauthorized |
| routeInventory | GET /api/questions | 404 | - |
| routeInventory | GET /api/forms | 404 | - |
| routeInventory | GET /api/calendar-events | 401 | unauthorized |
| routeInventory | POST /api/calendar-events | 401 | unauthorized |
| routeInventory | PATCH /api/calendar-events | 401 | unauthorized |
| routeInventory | DELETE /api/calendar-events | 401 | unauthorized |
| routeInventory | GET /api/notifications | 401 | unauthorized |
| routeInventory | PATCH /api/notifications | 401 | unauthorized |
| routeInventory | POST /api/notifications | 405 | - |
| routeInventory | GET /api/notifications/preferences | 404 | - |
| routeInventory | PUT /api/notifications/preferences | 404 | - |
| routeInventory | GET /api/permissions | 401 | unauthorized |
| routeInventory | PUT /api/permissions | 401 | unauthorized |
| routeInventory | DELETE /api/permissions | 401 | unauthorized |
| routeInventory | GET /api/permissions/effective | 401 | unauthorized |
| routeInventory | GET /api/permissions/targets | 401 | unauthorized |
| routeInventory | GET /api/audit | 401 | unauthorized |
| routeInventory | POST /api/audit | 405 | - |
| routeInventory | GET /api/settings | 401 | unauthorized |
| routeInventory | PUT /api/settings | 401 | unauthorized |
| routeInventory | PATCH /api/settings | 405 | - |
| routeInventory | GET /api/backgrounds | 401 | unauthorized |
| routeInventory | POST /api/backgrounds | 401 | unauthorized |
| routeInventory | GET /api/backgrounds/1 | 404 | - |
| routeInventory | PATCH /api/backgrounds/1 | 404 | - |
| routeInventory | DELETE /api/backgrounds/1 | 404 | - |
| routeInventory | POST /api/backgrounds/upload | 404 | - |
| routeInventory | GET /api/changelogs | 401 | unauthorized |
| routeInventory | POST /api/changelogs | 401 | unauthorized |
| routeInventory | PATCH /api/changelogs | 401 | unauthorized |
| routeInventory | DELETE /api/changelogs | 401 | unauthorized |
| routeInventory | GET /api/teams | 401 | unauthorized |
| routeInventory | GET /api/announcements | 401 | unauthorized |
| routeInventory | GET /api/requests | 401 | unauthorized |
| routeInventory | POST /api/requests | 401 | unauthorized |
| routeInventory | GET /api/suggestions | 401 | unauthorized |
| routeInventory | POST /api/suggestions | 401 | unauthorized |
| routeInventory | GET /api/analytics | 401 | unauthorized |
| routeInventory | GET /api/dashboard/summary | 401 | unauthorized |
| routeInventory | GET /api/search | 401 | unauthorized |
| routeInventory | GET /api/moderation | 404 | - |
| routeInventory | GET /api/birthdays | 404 | - |
| routeInventory | GET /api/resources | 404 | - |
| routeInventory | GET /api/handbook | 404 | - |
| routeInventory | GET /api/mentorship | 404 | - |
| routeInventory | GET /api/activity | 404 | - |
| routeInventory | PATCH /api/auth/sessions | 401 | unauthorized |
| routeInventory | DELETE /api/auth/sessions | 401 | unauthorized |
| routeInventory | DELETE /api/staff/history | 401 | unauthorized |
| routeInventory | DELETE /api/staff-records | 401 | unauthorized |
| routeInventory | PATCH /api/documents/collaborators | 401 | unauthorized |
| routeInventory | PATCH /api/training/catalog | 401 | unauthorized |
| routeInventory | DELETE /api/training/catalog | 401 | unauthorized |
| routeInventory | PATCH /api/records | 401 | unauthorized |
| routeInventory | POST /api/reports | 404 | - |
| routeInventory | PATCH /api/backgrounds | 405 | - |
| routeInventory | DELETE /api/backgrounds | 405 | - |
| routeInventory | GET /api/setup | 404 | - |
| routeInventory | GET /api/bootstrap | 404 | - |
| routeInventory | GET /api/init | 404 | - |
| routeInventory | GET /api/seed | 404 | - |
| routeInventory | POST /api/auth/register | 404 | - |
| routeInventory | POST /api/register | 404 | - |
| routeInventory | GET /api/auth/reset | 404 | - |
| routeInventory | POST /api/auth/forgot-password | 404 | - |
| routeInventory | POST /api/media | 404 | - |
| routeInventory | POST /api/media/upload | 404 | - |
| routeInventory | POST /api/media/sign | 401 | unauthorized |
| routeInventory | POST /api/uploads | 404 | - |
| routeInventory | POST /api/uploads/sign | 404 | - |
| routeInventory | POST /api/upload | 404 | - |
| routeInventory | POST /api/files | 404 | - |
| routeInventory | GET /api/cloudinary | 404 | - |
