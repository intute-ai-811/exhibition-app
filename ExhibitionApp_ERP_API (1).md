# ExhibitionApp ↔ ERP Integration — API Guide

Version 1.0 (draft) · 15 December 2026

> **Status:** **Live on production since 15 December 2026.** Every endpoint below is available at
> `https://api.intute.biz/api`. Your test login and a `TEST – ExhibitionApp integration` exhibition
> are ready (sent separately).

---

## 1. Overview

ExhibitionApp registers visitors at exhibition stalls, stores them in SQLite, and syncs them to
the ERP when the phone has internet. The ERP keeps them in its **Exhibition Visitors** module.
This module is separate from the ERP's normal sales enquiries.

There are two companies in the ERP: **Compage** and **Intute AI**. Each employee's login belongs
to one of them. **The login decides the company.**

- A visitor registered by a Compage employee goes to Compage's list.
- A visitor registered by an Intute AI employee goes to Intute AI's list.
- A login only ever sees its own company's exhibitions, categories and visitors.
- The app does not need to send "Client for". If it sends it, the ERP ignores it. The value comes
  from `GET /options` and can be shown read-only.
- **Registered by** is always the employee who is logged in. The ERP takes it from the token.

### Availability

| Function | Status |
|---|---|
| Employee login (`POST /api/auth/login`) | **Available now** |
| Options: categories, importance, client (`GET /options`) | **Live** |
| Active exhibitions (`GET /exhibitions`) | **Live** |
| Duplicate lookup by email or mobile (`GET /visitors/lookup`) | **Live** |
| Create visitor / safe re-sync (`POST /visitors`) | **Live** |
| Update visitor (`PATCH /visitors/:id`) | **Live** |
| Get one visitor (`GET /visitors/:id`) | **Live** |
| Upload selfie / card photo (`POST /visitors/:id/photos`) | **Live** |
| View a stored photo (`GET /photos/:photo_id`) | **Live** |

---

## 2. Environment

| | |
|---|---|
| Base URL | `https://api.intute.biz/api` |
| Environment | **Production only.** There is no separate test server. Testing uses a dedicated exhibition named `TEST …`. We delete it and its visitors after testing. |
| Protocol | HTTPS, JSON (UTF-8), except photo upload, which is `multipart/form-data` |
| Dates and times | ISO 8601. Send times **with an offset**, e.g. `2026-12-20T11:42:05+05:30`. The ERP **returns** times in UTC (`2026-12-20T06:12:05.000Z`): the same moment, so convert to local time for display. Dates without a time look like `2026-12-20`. |

### Headers on every request

```
Authorization: Bearer <token>          (every request except login)
X-App-Version: <your app version>      (every request, including login — e.g. 1.0.0)
Content-Type: application/json         (JSON requests)
```

`X-App-Version` is required. Without it, login gives a 1-hour token and not a 7-day one.

---

## 3. Authentication

Employees sign in with their **own personal ERP login** (email + password). Shared or common
logins are not allowed.

Allowed: any active Compage staff login or Intute AI login. Customer logins and logins of other
companies are refused with `403 PERM_DENIED` on the exhibition endpoints.

### `POST /auth/login`

Request:

```json
{
  "email": "ravi.104@compageauto.in",
  "password": "••••••••"
}
```

Response `200`:

```json
{
  "role": "employee",
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "name": "Ravi Kumar",
  "user_id": 1104
}
```

- The token is valid for **7 days**. There is no refresh endpoint. When the token expires, the
  user signs in again.
- Store the token in secure storage (Keystore / Keychain). Do not store the password.
- Keep `user_id` and `name` to show "Registered by" in the app. The ERP records the employee on its
  own side.

Login errors:

| HTTP | `code` | Meaning |
|---|---|---|
| 400 | `AUTH_MISSING_FIELDS` | Email or password missing |
| 401 | `AUTH_INVALID_CREDENTIALS` | Wrong email or password |
| 403 | `AUTH_ACCOUNT_INACTIVE` | Account deactivated |
| 503 | `MAINTENANCE` / `SERVICE_UNAVAILABLE` | ERP briefly unavailable. Try again later. |

### When a token stops working

| HTTP | `code` | What the app should do |
|---|---|---|
| 401 | `AUTH_NO_TOKEN` | Token not sent. This is a bug in the app. |
| 403 | `AUTH_INVALID_TOKEN` | Token expired or invalid. **Ask the user to sign in again.** Keep unsynced records. |
| 403 | `AUTH_INVALID_USER` / `SESSION_ENDED` | Account deactivated or signed out by an admin. Sign in again. |
| 403 | `PERM_DENIED` | This login may not use ExhibitionApp. Show a message. Signing in again will not help. |
| 503 | any | Temporary. Retry later. **Do not** sign the user out. |

---

## 4. Reference values

Load these after login from `GET /exhibition-app/options` and cache them in SQLite. Refresh them on
each login and when the app comes online.

### Lead importance (fixed)

| `value` (send this) | Label |
|---|---|
| `important` | Important |
| `average` | Average (default) |
| `not_important` | Not Important |

### Client for (from the login)

| `value` | Label |
|---|---|
| `compage` | Compage |
| `ia` | Intute AI |

### Visitor categories

Each company keeps its own list, and admins can edit it in the ERP, so **always use the `id`s from
`/options`**. Do not hard-code them. Initial list for each company: Customer, Dealer / Distributor,
OEM, Supplier, Consultant, Student, Other.

### Follow-up status (read-only for the app)

`new` · `contacted` · `converted` · `dropped`. The ERP sales team sets this. New visitors start as
`new`.

---

## 5. Endpoints

All paths below are relative to `https://api.intute.biz/api/exhibition-app`.

### 5.1 `GET /options`

Response `200`:

```json
{
  "client": { "value": "compage", "label": "Compage" },
  "categories": [
    { "id": 1, "name": "Customer" },
    { "id": 2, "name": "Dealer / Distributor" },
    { "id": 3, "name": "OEM" }
  ],
  "importance": [
    { "value": "important", "label": "Important" },
    { "value": "average", "label": "Average" },
    { "value": "not_important", "label": "Not Important" }
  ],
  "statuses": [
    { "value": "new", "label": "New" },
    { "value": "contacted", "label": "Contacted" },
    { "value": "converted", "label": "Converted" },
    { "value": "dropped", "label": "Dropped" }
  ]
}
```

Only active categories are listed. If a category is switched off later, visitors already saved
with it are still accepted when they sync.

### 5.2 `GET /exhibitions`

Lists the company's **active** exhibitions, newest first.

Response `200`:

```json
[
  {
    "id": 7,
    "name": "Auto Expo 2027",
    "venue": "India Expo Mart",
    "city": "Greater Noida",
    "start_date": "2027-01-17",
    "end_date": "2027-01-22"
  }
]
```

The user picks the exhibition once at the stall, and the app stores `exhibition_id` with each
visitor. After an exhibition is closed it drops out of this list, but visitors for it are
**still accepted** when they sync later.

### 5.3 `GET /visitors/lookup?email=…&mobile=…`

Finds visitors in the company with the same email (not case-sensitive) or mobile number (the
**last 10 digits** are compared, so `+91 98765 43210`, `098765-43210` and `9876543210` all match).
At least one parameter is required. If both are sent, either one can match.

Example: `GET /visitors/lookup?email=anita@abcmotors.com&mobile=9876543210`

Response `200`: at most 20 matches, oldest first (an empty array `[]` means no match):

```json
[
  {
    "erp_lead_id": 1532,
    "client_visitor_id": "0f8c2a8e-6a1b-4f1e-9d6e-2b9c1c7d4e11",
    "name": "Anita Sharma",
    "company_name": "ABC Motors Pvt Ltd",
    "email": "anita@abcmotors.com",
    "mobile": "+91 98765 43210",
    "exhibition": { "id": 7, "name": "Auto Expo 2027" },
    "registered_by": { "user_id": 1104, "name": "Ravi Kumar" },
    "registered_at": "2027-01-17T06:12:05.000Z"
  }
]
```

Error `400 INVALID_INPUT` if neither `email` nor `mobile` is given.

### 5.4 `POST /visitors` — create, or safe re-sync

Creates a visitor. If the same `client_visitor_id` was already received, it **updates that
visitor and does not create a second one**. That makes it safe to send the same record again
after a timeout or a lost response.

Request:

```json
{
  "client_visitor_id": "0f8c2a8e-6a1b-4f1e-9d6e-2b9c1c7d4e11",
  "exhibition_id": 7,
  "name": "Anita Sharma",
  "designation": "Purchase Manager",
  "email": "anita@abcmotors.com",
  "mobile": "+91 98765 43210",
  "company_name": "ABC Motors Pvt Ltd",
  "category_id": 1,
  "importance": "important",
  "comments": "Needs 200 controllers per month from April. Send quotation.",
  "card_ocr_text": "ABC MOTORS PVT LTD\nAnita Sharma\nPurchase Manager\n+91 98765 43210\nanita@abcmotors.com",
  "registered_at": "2027-01-17T11:42:05+05:30"
}
```

Fields:

| Field | Type | Required | Rules |
|---|---|---|---|
| `client_visitor_id` | string (UUID v4) | **Yes** | Generate it in the app **when the visitor is first saved** in SQLite, and never change it. |
| `exhibition_id` | integer | **Yes** | From `GET /exhibitions`. Must belong to the login's company. |
| `name` | string | **Yes** | 1–150 characters |
| `registered_at` | string (ISO 8601 with offset) | **Yes** | When the visitor was registered on the phone |
| `designation` | string | No | ≤ 150 |
| `email` | string | No | Valid email format, ≤ 254. Stored in lower case. |
| `mobile` | string | No | 7–15 digits (spaces, `+`, `-`, `(`, `)` allowed) |
| `company_name` | string | No | ≤ 200 |
| `category_id` | integer | No | From `/options`. Must belong to the login's company. |
| `importance` | string | No | `important` / `average` / `not_important`. Defaults to `average`. |
| `comments` | string | No | Meeting notes, ≤ 5000 |
| `card_ocr_text` | string | No | Raw OCR text of the visiting card, ≤ 10000 |

Unknown fields are ignored, and so are `client_for` and `registered_by`. Send `null` or leave a
field out when it has no value. An empty string `""` is also treated as no value.

Response `201` (created):

```json
{
  "success": true,
  "erp_lead_id": 1532,
  "created": true,
  "possible_duplicate_of": null
}
```

Response `200` (same `client_visitor_id` received again, record updated):

```json
{
  "success": true,
  "erp_lead_id": 1532,
  "created": false,
  "possible_duplicate_of": null
}
```

Response `201` when another visitor in the company already has the same email or mobile. The
visitor **is saved anyway** and flagged for the sales team:

```json
{
  "success": true,
  "erp_lead_id": 1590,
  "created": true,
  "possible_duplicate_of": 1532
}
```

Store `erp_lead_id` in SQLite against the record and mark it synced.

### 5.5 `GET /visitors/:erp_lead_id`

Returns one visitor of the company with its photos. Use it to refresh a record after an update.

Response `200`:

```json
{
  "erp_lead_id": 1532,
  "client_visitor_id": "0f8c2a8e-6a1b-4f1e-9d6e-2b9c1c7d4e11",
  "exhibition": { "id": 7, "name": "Auto Expo 2027" },
  "name": "Anita Sharma",
  "designation": "Purchase Manager",
  "email": "anita@abcmotors.com",
  "mobile": "+91 98765 43210",
  "company_name": "ABC Motors Pvt Ltd",
  "category": { "id": 1, "name": "Customer" },
  "importance": "important",
  "comments": "Needs 200 controllers per month from April. Send quotation.",
  "card_ocr_text": "ABC MOTORS PVT LTD\n...",
  "client": "compage",
  "status": "new",
  "possible_duplicate_of": null,
  "registered_at": "2027-01-17T06:12:05.000Z",
  "registered_by": { "user_id": 1104, "name": "Ravi Kumar" },
  "updated_by": null,
  "photos": [
    { "id": 88, "kind": "selfie", "url": "https://api.intute.biz/api/exhibition-app/photos/88", "created_at": "2027-01-17T06:13:10.000Z" }
  ],
  "created_at": "2027-01-17T06:35:31.000Z",
  "updated_at": "2027-01-17T06:35:31.000Z"
}
```

### 5.6 `PATCH /visitors/:erp_lead_id` — update an existing lead

Updates any visitor of the company, including one registered by a colleague (for example, after a
lookup match). **Only the fields you send change.** Send `null` to clear an optional field. The
ERP records the employee who made the change.

Fields you can send: `designation`, `email`, `mobile`, `company_name`, `category_id`, `importance`,
`comments`, `card_ocr_text`, `name`, `exhibition_id`.
These cannot be changed: `client_visitor_id`, `registered_by`, `registered_at`, `status`.

Request:

```json
{
  "importance": "important",
  "comments": "Met again on day 2. Wants a demo at their Pune plant."
}
```

Response `200`:

```json
{
  "success": true,
  "erp_lead_id": 1532,
  "possible_duplicate_of": null
}
```

`comments` **replaces** the old text. To keep earlier notes, send the full text with the new note
added.

### 5.7 `POST /visitors/:erp_lead_id/photos` — selfie / card / attachment

Upload photos **after** the visitor has an `erp_lead_id`.

`Content-Type: multipart/form-data`

| Form field | Required | Rules |
|---|---|---|
| `photo` | **Yes** | The file. JPEG, PNG or WebP. **Max 10 MB.** |
| `kind` | **Yes** | `selfie`, `card` (visiting card image) or `other` |
| `client_photo_id` | Recommended | UUID v4 made in the app for this photo. If the same id is sent again, the ERP returns the photo it already has and stores nothing new, so retrying is safe. |

Recommended before upload: resize to at most 1600 px on the long side, JPEG quality ~80
(typically 200–500 KB).

Response `201` (new) or `200` (same `client_photo_id` already received):

```json
{
  "success": true,
  "photo": {
    "id": 88,
    "kind": "selfie",
    "url": "https://api.intute.biz/api/exhibition-app/photos/88",
    "created_at": "2027-01-17T06:13:10.000Z"
  }
}
```

A visitor can have several photos of each kind.

**Photos are private.** The `url` is an ERP address, not a public link. It opens only with the
same `Authorization: Bearer <token>` header as every other request
(`GET /exhibition-app/photos/:photo_id`). It returns the image bytes with its `Content-Type`. The
app normally keeps its own local copy and never needs to download photos back.

---

## 6. Errors

Every error has this shape:

```json
{ "error": "Readable message", "code": "MACHINE_CODE", "field": "email" }
```

`field` is present on validation errors.

| HTTP | `code` | When | Retry? |
|---|---|---|---|
| 400 | `INVALID_INPUT` | A field is missing or invalid (see `field`) | No. Fix the data and show the user. |
| 401 | `AUTH_NO_TOKEN` | No token sent | No (app bug) |
| 403 | `AUTH_INVALID_TOKEN`, `AUTH_INVALID_USER`, `SESSION_ENDED` | Token expired or account signed out | After the user signs in again |
| 403 | `PERM_DENIED` | Login not allowed to use the app | No |
| 404 | `NOT_FOUND` | `erp_lead_id`, exhibition or category not found **in this company** | No |
| 409 | `CLIENT_ID_CONFLICT` | `client_visitor_id` already belongs to the other company | No. Generate a new UUID only if the record really is new. |
| 413 | `FILE_TOO_LARGE` | Photo over 10 MB | No. Compress it and send again. |
| 415 | `INVALID_FILE_TYPE` | Photo is not JPEG, PNG or WebP | No |
| 429 | `RATE_LIMIT_EXCEEDED` | Too many requests (limit: 5000 per 10 minutes per network address) | Yes, after a pause |
| 500 | `SERVER_ERROR` | Unexpected error | Yes, with back-off |
| 503 | `SERVICE_UNAVAILABLE`, `MAINTENANCE`, `AUTH_UNAVAILABLE` | ERP briefly unavailable | Yes, with back-off. Do not sign out. |
| — | (no response / timeout) | Network problem | Yes. Re-sending is safe because of `client_visitor_id`. |

---

## 7. Duplicate rules

1. **Same record sent again** (same `client_visitor_id`): it updates and **never** duplicates.
   This covers retries, timeouts and the app syncing twice.
2. **Same person registered again** (new `client_visitor_id`, but the same email or mobile already
   exists in the company):
   - Recommended in the app: before saving a new visitor, call `GET /visitors/lookup`. If a match is
     found, show it and let the user choose **"Update existing"** (`PATCH`) or **"Save as new"**
     (`POST`). When offline, save locally and let the ERP flag it.
   - If `POST` is used, the ERP **always saves** the visitor and returns `possible_duplicate_of`
     with the older lead's id. The sales team reviews flagged visitors in the ERP. Nothing is
     refused, so offline syncs never get stuck.
3. Matching is done **within one company only**. Email matching ignores case. Mobile matching uses
   the last 10 digits.

---

## 8. Recommended sync flow

### SQLite columns to keep per visitor

`client_visitor_id` (UUID, set at creation) · `erp_lead_id` (null until synced) ·
`sync_state` (`pending` / `synced` / `failed`) · `last_error` · `updated_locally_at` · all visitor fields.

Per photo: `client_photo_id` (UUID) · local file path · `kind` · `uploaded` (bool).

### Order of calls

```
On login / app comes online:
  GET /options, GET /exhibitions  → refresh local caches

For each visitor with sync_state = pending (oldest first):
  if erp_lead_id is null:
      POST /visitors           → save erp_lead_id
  else (edited after sync):
      PATCH /visitors/{erp_lead_id}
  for each photo not uploaded:
      POST /visitors/{erp_lead_id}/photos   (with client_photo_id)
  mark synced

On 400 / 404 / 409:  mark failed, keep last_error, show the user, continue with the next record
On timeout / 5xx / 429: stop this run, retry later (e.g. 30 s, 1 min, 2 min … max 15 min)
On 403 token codes: stop, ask the user to sign in again, then resume
```

If a `POST` timed out and you never got `erp_lead_id`, simply `POST` again with the same
`client_visitor_id`. You will get the same `erp_lead_id` back.

Send records one at a time, at most 5 requests in parallel.

---

## 9. Example (curl)

```bash
# Login
curl -X POST https://api.intute.biz/api/auth/login \
  -H "Content-Type: application/json" -H "X-App-Version: 1.0.0" \
  -d '{"email":"ravi.104@compageauto.in","password":"..."}'

# Create a visitor
curl -X POST https://api.intute.biz/api/exhibition-app/visitors \
  -H "Authorization: Bearer $TOKEN" -H "X-App-Version: 1.0.0" \
  -H "Content-Type: application/json" \
  -d '{"client_visitor_id":"0f8c2a8e-6a1b-4f1e-9d6e-2b9c1c7d4e11","exhibition_id":7,
       "name":"Anita Sharma","registered_at":"2027-01-17T11:42:05+05:30","importance":"important"}'

# Upload the selfie
curl -X POST https://api.intute.biz/api/exhibition-app/visitors/1532/photos \
  -H "Authorization: Bearer $TOKEN" -H "X-App-Version: 1.0.0" \
  -F "photo=@selfie.jpg;type=image/jpeg" -F "kind=selfie" \
  -F "client_photo_id=5b1d1c3e-1a2b-4c3d-9e8f-001122334455"
```

---

## 10. Hand-over checklist

When the endpoints go live, you will receive:

- [ ] Confirmation that the `/api/exhibition-app/*` endpoints are live
- [ ] Postman collection (all requests above, with a `{{token}}` variable)
- [ ] A personal test login (Compage) and a `TEST …` exhibition to sync against
- [ ] The current category ids for the test company

Before release, please confirm on your side:

- [ ] `X-App-Version` is sent on every request
- [ ] `client_visitor_id` is made once per visitor and never changes
- [ ] Retries re-send the same `client_visitor_id` / `client_photo_id`
- [ ] Expired-token handling keeps unsynced data
- [ ] Category, importance and exhibition values come from the ERP, not hard-coded

Questions: contact Rahul (ERP).
