This is a new [**React Native**](https://reactnative.dev) project, bootstrapped using [`@react-native-community/cli`](https://github.com/react-native-community/cli).

# Getting Started

> **Note**: Make sure you have completed the [Set Up Your Environment](https://reactnative.dev/docs/set-up-your-environment) guide before proceeding.

## Step 1: Start Metro

First, you will need to run **Metro**, the JavaScript build tool for React Native.

To start the Metro dev server, run the following command from the root of your React Native project:

```sh
# Using npm
npm start

# OR using Yarn
yarn start
```

## Step 2: Build and run your app

With Metro running, open a new terminal window/pane from the root of your React Native project, and use one of the following commands to build and run your Android or iOS app:

### Android

```sh
# Using npm
npm run android

# OR using Yarn
yarn android
```

### iOS

For iOS, remember to install CocoaPods dependencies (this only needs to be run on first clone or after updating native deps).

The first time you create a new project, run the Ruby bundler to install CocoaPods itself:

```sh
bundle install
```

Then, and every time you update your native dependencies, run:

```sh
bundle exec pod install
```

For more information, please visit [CocoaPods Getting Started guide](https://guides.cocoapods.org/using/getting-started.html).

```sh
# Using npm
npm run ios

# OR using Yarn
yarn ios
```

If everything is set up correctly, you should see your new app running in the Android Emulator, iOS Simulator, or your connected device.

This is one way to run your app — you can also build it directly from Android Studio or Xcode.

## Step 3: Modify your app

Now that you have successfully run the app, let's make changes!

Open `App.tsx` in your text editor of choice and make some changes. When you save, your app will automatically update and reflect these changes — this is powered by [Fast Refresh](https://reactnative.dev/docs/fast-refresh).

When you want to forcefully reload, for example to reset the state of your app, you can perform a full reload:

- **Android**: Press the <kbd>R</kbd> key twice or select **"Reload"** from the **Dev Menu**, accessed via <kbd>Ctrl</kbd> + <kbd>M</kbd> (Windows/Linux) or <kbd>Cmd ⌘</kbd> + <kbd>M</kbd> (macOS).
- **iOS**: Press <kbd>R</kbd> in iOS Simulator.

## Congratulations! :tada:

You've successfully run and modified your React Native App. :partying_face:

### Now what?

- If you want to add this new React Native code to an existing application, check out the [Integration guide](https://reactnative.dev/docs/integration-with-existing-apps).
- If you're curious to learn more about React Native, check out the [docs](https://reactnative.dev/docs/getting-started).

# Troubleshooting

If you're having issues getting the above steps to work, see the [Troubleshooting](https://reactnative.dev/docs/troubleshooting) page.

# Learn More

To learn more about React Native, take a look at the following resources:

- [React Native Website](https://reactnative.dev) - learn more about React Native.
- [Getting Started](https://reactnative.dev/docs/environment-setup) - an **overview** of React Native and how setup your environment.
- [Learn the Basics](https://reactnative.dev/docs/getting-started) - a **guided tour** of the React Native **basics**.
- [Blog](https://reactnative.dev/blog) - read the latest official React Native **Blog** posts.
- [`@facebook/react-native`](https://github.com/facebook/react-native) - the Open Source; GitHub **repository** for React Native.

## ExhibitionApp — Phase 1 reliability checks

Run `npm run test:logic` for validation and duplicate-detection unit tests.
For the native app, use a React Native-compatible Node version (at least 20.19.4 in
the Node 20 series), install dependencies, and build the Android or iOS app.

Registration requires a visitor name and at least one valid contact method
(email or phone). A matching phone or email warns about a possible duplicate;
staff can intentionally save another record. One unfinished registration is
persisted locally. A new scan never replaces an existing draft without an
explicit choice. Saving a visitor and removing that draft share a SQLite
transaction. Existing installations use additive schema migrations.

Device verification checklist:
- Start from an existing database and verify earlier visitors remain exportable.
- Enter details, navigate away, reopen, and restart the app to confirm recovery.
- Scan a second card while a draft exists; test both resume and replace choices.
- Reject camera permission, return from settings, use gallery or manual entry,
  scan an unreadable card, and background/foreground the app.
- Capture, retake, remove and save a selfie, including after a draft restart.
- Test invalid contact information, duplicate phone/email, rapid save taps,
  and a successful save followed by fresh manual entry.
- Share CSV and cancel sharing on Android and iOS. Phone values beginning
  with + are exported as spreadsheet-safe text.
- Test offline and with low available device storage.

No ERP endpoints or synchronization are implemented in this phase.

## Phase 2 — Dashboard and registration UI

- Dashboard counts use the device's local calendar date and saved SQLite records.
- Saved visitors can be searched and expanded to view details. Editing and
  deleting existing visitor records are reserved for the management phase.
- Export is available from both the dashboard and the saved visitors screen.
- Registration keeps contact details first, with optional notes and selfie
  controls grouped together. The priority label "Low" still stores the existing
  value "Not Important" for compatibility.
- "Save & scan next" saves through the same validated, duplicate-aware
  transaction as "Save visitor", then returns to the card scanner with a fresh
  navigation stack.

On a physical device, verify the dashboard refreshes after saving, search
works with old records, save controls stay visible with the keyboard open,
successive scans do not accumulate navigation screens, and layouts respond
to small screens, larger system text and system navigation insets.

## Phase 3 — Smart card scanner

The card scanner now uses a capture → photo preview → read → review workflow.
Staff may add the reverse side of a card before continuing to registration.
The alignment frame is a visual guide, not an automatic crop. Live torch and
tap-to-focus are enabled only for devices that report the required hardware.
Camera captures are temporary and removed after OCR, retake, or leaving the
scanner; gallery originals are never explicitly removed. The combined raw OCR
text is saved when continuing to the registration draft.

Extraction now supports explicit international calling codes, formatted
numbers, alternate phones and emails, websites, printed organization names
and international/Latin-script names. Unprefixed phone numbers remain
unprefixed. Personal email domains are not inferred as companies. Missing or
inferred key fields receive a review indicator in registration. These are
offline heuristics, not calibrated confidence scores. Weak text warnings
indicate limited OCR text, not a measured pixel-level blur score.

Additive SQLite migrations introduce secondaryEmail, secondaryPhone,
companyWebsite and personalWebsite. Existing draft data is hydrated with safe
defaults. CSV export, saved visitor search, details, validation and duplicate
checks include the new values. Original card photographs are not permanently
stored in this phase.

Run `npm run test:logic` to check extraction, validation, duplicates, dashboard
counts and search. Native-device checks still required:
- Camera initialization, permission denial/settings recovery and gallery-only
  scanning on devices with and without a rear camera.
- Tap-to-focus coordinates, torch availability, image orientation in preview,
  retake, front/back scan, and returning from the saved visitor screen.
- Sharp, blurred, low-light, reflective and vertically oriented cards.
- OCR accuracy using a representative set of real cards (including different
  languages/scripts; the installed recognizer has not been expanded).
- Older databases and unfinished drafts, saving the new fields, and CSV export.
- Confirm temporary photo cleanup and no deletion of gallery originals.

## Phase 4 — Exhibition and visitor management

- Create and activate an exhibition from the dashboard. New visitors inherit
  the active exhibition, while saved drafts keep their existing assignment.
  Existing visitors remain unassigned until explicitly edited.
- Saved visitors can be edited and deleted with confirmation, searched, and
  filtered by exhibition, priority, category, client, and date. CSV export
  uses the current filters; dashboard export includes all visitors.
- Phone, email and international-format WhatsApp shortcuts are available.
  Card front/back images are now retained in app-owned storage with the
  draft/record and can be viewed alongside the selfie in Saved visitors.
- Exhibition reports show visitor totals, important leads and client counts.
- Versioned JSON backups support full (with photos) and data-only copies.
  Full backups are bounded to 40 MB to limit memory use on tablets. Backups
  are local files, can be shared to a trusted location, and can be restored
  using stable record keys; existing records are never overwritten. Android
  can import an external backup JSON file using the existing native picker.
  iOS can restore local backups and share them, but external file import is
  not implemented there. Unfinished drafts are not included. If an existing
  visitor already has the same record key, its images are also left unchanged.
  Backups contain personal data and are not separately encrypted.
- Run `npm run test:logic` and `node tests/database-integration.cjs` (requires
  installed dependencies including SQLite3) to check logic and actual SQLite
  statements via an in-memory adapter. `npx tsc --noEmit` type-checks the app.

Tablet verification: create/switch exhibitions; save a front/back card with
selfie; view, edit, filter and export that visitor; create a backup, delete
the visitor, restore and verify their photos. Re-import a shared backup and
cancel the Android file picker. Check older records, drafts, large datasets,
device storage limits, and app restart. These native interactions still
require real-device testing.

## Phase 5 — Verification and performance

Run all automated checks with:
```sh
npm run check
npm run lint
```

The check command runs TypeScript, pure logic tests, real in-memory SQLite
integration tests (using a WebSQL adapter to emulate the native transaction
boundary), and React/Jest screen and backup tests with native bridges mocked.
The database tests include 1,000 additional records, legacy migration,
indexed duplicate matching, draft-write coalescing and ordering, and failed
transaction rollback. These checks do not measure physical-device FPS,
startup time, camera performance, or native storage permissions.

Reliability/performance changes:
- Dashboard counts and exhibition totals are calculated inside SQLite;
  only three recent visitor records are fetched for the dashboard.
- Duplicate matching uses normalized primary/alternate phone and email
  indexes. Existing records are backfilled by an additive migration.
- Rapid queued draft edits coalesce into the latest pending snapshot without
  crossing a later read, save or discard transaction boundary.
- Visitor list loads omit raw OCR text and filtering is deferred during typing.
- CSV and backup creation write in bounded batches (full backup restoration is
  still limited to 40 MB). Incomplete temporary files are not published as
  backups. Older generated CSV files and abandoned backup temporaries are
  cleaned up conservatively.
- Render failures have a restart-interface recovery screen; this does not
  catch native crashes or every asynchronous error. If storage fails while
  retaining a scan image, staff may explicitly keep extracted text only.

### Connected Android tablet: pre-exhibition acceptance checklist

Use a compatible Node version (20.19.4 or newer; preferably a supported LTS),
JDK 17, Android SDK, USB debugging and an authorized device. Run
`adb devices -l`, `adb reverse tcp:8081 tcp:8081`, and
`npx react-native run-android` to install a debug build. For future production
distribution, configure a proper release keystore: the current Android
release configuration still uses the debug signing key.

- Launch after upgrading an existing installation; confirm visitor counts,
  earlier photos and unfinished drafts are unchanged.
- Register 30–50 consecutive visitors using both scan and manual entry.
  Confirm Save & Scan Next always creates a fresh registration and never
  duplicates a visitor through a rapid double tap.
- Test cards with glare, poor focus, small text, international phone formats,
  front and back images, missing fields, and camera permission rejection.
- Switch exhibitions, edit and delete a test visitor, filter by exhibition,
  export the visible subset, and open the resulting CSV.
- Kill the app after the draft-saved indicator appears; reopen and resume.
  Switch airplane mode on and verify the complete offline workflow.
- Test low storage and image-retention failure, gallery cancellation,
  backup import cancellation, and backup/restore including attachments.
- Time cold startup, OCR processing and save operations on the actual tablet;
  only mark performance targets met after device measurements.

Use fictional visitor data for this checklist. Backups are not separately
encrypted; store them in approved destinations and protect the device.
## Phase 6 — ERP integration foundation

Contract: `ExhibitionApp_ERP_API (2).md` (Rahul, latest live API guide, 15 Dec 2026). The API client in
`src/erp/client.ts` implements login, options, exhibitions, duplicate lookup,
visitor create/update/read and multipart photo upload. The contract mapper in
`src/erp/contract.ts` maps only supported fields, validates ERP numeric
exhibition/category selections, and derives a stable UUID v4 from the existing
SQLite visitor record key. That identifier survives edits and local backups.

**Login-first test and live modes.** Rahul reports all endpoints live. Test
mode remains the default; live mode is available only after an explicit
on-device confirmation. Both modes connect to the live ERP. No live ERP requests have been made by the
developer assistant. The version header currently matches native app version
1.0; update it when that version changes.

### Phase 6B — ERP workflow and persistent sync

- Dashboard > ERP & sync opens employee sign-in, ERP exhibition selection,
  local-only mode, and a queue summary with manual retry controls. Login and
  syncing are available after mandatory ERP authentication.
- Android encrypts the ERP session with an AES-GCM Android Keystore key.
  Passwords never enter SQLite or persistent storage. iOS currently retains
  sessions in memory only; add a Keychain bridge before releasing for iOS.
- Options and exhibitions are cached in SQLite by employee/company. Selecting
  an ERP exhibition creates a linked local exhibition for dashboard/reporting.
  Fresh registrations use that binding; an existing draft retains its original
  account, exhibition and category. Local-only registrations do not enter ERP.
- The visitor, owner, stable visitor UUID and stable selfie/card UUIDs are
  committed atomically. ERP lead ID and each upload checkpoint are persisted.
  Updates increment the local revision so an edit during sync stays pending.
- Foreground sync polls every 15 seconds and also runs after app resume or
  a new ERP save. It runs sequentially, honors persisted retry backoff, and
  pauses on authorization errors. Expired sessions require sign-in; pending
  records remain intact.
- Android prepares a temporary JPEG at no more than 1600px (quality 80)
  before sending each image, without replacing the original. Photo upload
  itself remains unverified against the real ERP.
- ERP-linked visitors cannot be deleted locally (no ERP delete endpoint).
  Exhibition, company and category are pinned during editing. Other contact
  and note edits requeue the record. Sync state and errors appear in the list.
- Legacy and restored records remain local only. Existing backup exports
  do not yet preserve ERP queue metadata or secure sessions; do not use them
  as a complete ERP disaster-recovery backup.

### Phase 6C — Live ERP test mode

- Only the Compage account's unique exact "TEST – ExhibitionApp integration"
  exhibition with numeric ID 2 returned by the API is selectable. A missing or ambiguous event
  blocks writes. Every eligible sync run refreshes the reference values before
  sending records. The worker skips other employees, companies and exhibitions,
  and verifies existing linked leads before PATCH or photo uploads.
- Each test registration requires a name starting with TEST, a reserved
  example-domain email and an empty mobile number. Confirm that the OCR text,
  comments and photos are fictional before saving. This restricts test scope;
  it cannot automatically detect real personal information in photographs or
  free text. Never scan real visitor cards while conducting these tests.
- Run `npx react-native run-android`, open Dashboard > ERP & sync, and sign in
  with Rahul's dedicated test employee credentials. Select the exact test event,
  then register a fictional visitor (e.g. TEST Visitor 01 with
  test01@example.com, no mobile), confirm the test prompt and check sync.
  Use only fictional sample card/attachment images. Re-run with airplane
  mode enabled after sign-in, then reconnect and verify the pending queue
  resumes. Confirm in ERP that the same client UUID does not duplicate.
- The updated spec says photos are private authenticated ERP URLs. This app
  continues displaying local photo copies; its API client now also supports
  authenticated image retrieval by ID, not an arbitrary external URL.

### Phase 6D — Latest API guide and Postman handover

- The ERP options endpoint, not the login role string, decides eligibility.
  Access-denied messages display the ERP's bounded permission explanation and
  ask the user to sign in with their permitted personal account. A denied sync
  stops rather than repeatedly retrying.
- Rahul's original `ExhibitionApp_ERP.postman_collection.json` remains
  unchanged. Import `ExhibitionApp_ERP_TEST.postman_collection.json` for
  the restricted test workflow instead. The copy pins the ERP host, verifies
  Compage and exact event ID 2, requires explicit fictional-data confirmation,
  uses a fixed fictional visitor, and confirms the returned lead before
  updating or attaching a photo.
- Set local email/password values in Postman (do not export populated
  credentials or token). Run Login, Options, Active exhibitions, Lookup.
  Set `confirmFictionalData` to YES only after verifying you are using fictional
  test data. Run Create visitor twice to test idempotency, then Get visitor
  and Update visitor; run Get visitor again before Upload photo. Choose a
  fictional photo file, then View a stored photo uses the actual returned ID.
  For retries, keep the same client visitor and photo UUIDs; clear these
  variables only for a genuinely new test record. All scripts were tested
  with mock responses, not a live Postman session. A current version supporting
  skipRequest is required.
- Generate the safe collection again with
  `python3 scripts/make-erp-test-collection.py` (this replaces the generated
  copy with blank credentials and session values).

Before releasing:
- Obtain the personal test credentials from Rahul. The Postman collection
  is now supplied. The dedicated event and category IDs are fetched from ERP. There is no
  separate staging server.
- Verify login, Keystore, offline/online sync, native photo compression,
  idempotency and account switching on the actual Android tablet. Native
  Gradle compilation was blocked by the workspace's Gradle-cache permissions.
- Add online duplicate lookup UI with explicit update-existing vs save-new;
  the current worker uses create/idempotent retry and ERP duplicate flags.
- Alternate email/phone and websites remain local until ERP supports them.
  Follow-up status is read-only.
- iOS secure storage/compression and the full ERP backup/recovery workflow
  require separate implementation and device verification.


### Phase 7 — Login-first application and explicit live mode

Launch now restores the encrypted Android session or shows the employee login
screen. The main navigation is not mounted until the employee has signed in
and selected an eligible ERP exhibition. The settings screen changes the
exhibition, displays queue progress and signs out. Mode switching uses the already authenticated ERP session, after the backend
returns the eligible exhibitions. The default is Test mode, which requires exhibition
#2 and fictional details; choosing Live ERP requires a clear on-device
confirmation. Live mode uses ERP-supplied categories and non-test exhibitions,
and synchronizes only records explicitly enrolled in live mode.

An additive SQLite migration marks previous outbox records as test records.
New drafts, visitor lists, counts, exports, edits, and sync queues are scoped
to the authenticated employee, company and mode. The original legacy
unassigned visitors/drafts and older backups are preserved but not presented
in the authenticated workflow or auto-uploaded, because their employee
ownership cannot be established. Unscoped backup/restore and local exhibition
creation are intentionally not exposed in the final authenticated navigation.
An administrator-approved legacy data migration and ERP-aware backup/recovery
are separate tasks. No real data has been sent during development.

Online duplicate lookup checks the entered primary email/mobile before save.
If a synced lead also exists locally under the current account, the operator
may open it for editing, or choose to register a separate visit. For a remote
match without a local record, the operator can cancel or register a separate
visit; cross-device duplicate merging is not automatic. Offline saves
continue and the ERP flags duplicates when syncing. The ERP record & photos
screen on synced visitors verifies lead ID, company, exhibition and UUID,
then loads authenticated photo bytes into memory, with no bearer token placed
in a URL. Follow-up status is read-only.

Acceptance checklist:
1. Rebuild the Android debug app and launch it. Sign in using Rahul's personal
   test login, choose TEST mode and exhibition #2.
2. Register fictional test details and attachments. Verify offline save,
   reconnect, exactly one lead, photo retrieval, duplicate prompts,
   edit/retry, sign-out, relaunch and account/mode isolation with Rahul.
3. Sign in with a permitted personal employee account, choose Live ERP after
   authentication, confirm and select a genuine active exhibition. Only do this
   after successful test acceptance. Check with Rahul before the first actual
   visitor upload.
4. Before distribution, verify native Android compilation and install,
   secure-storage behavior, private photos, lifecycle, signing with the
   organization's release keystore and data-retention policy. On iOS,
   persistent secure storage and native photo compression still require a
   Keychain/native implementation and device acceptance.

The referenced PDI ERP repository was not accessible; the login screen is an
original design using ExhibitionApp's existing logo and palette.


### Login and account switching correction

The ERP uses the same /auth/login request for both modes. Authenticate once;
the exhibition picker and ERP settings show only modes made eligible by
the returned active exhibition list. The dedicated test exhibition does not
appear in live mode. Successful authentication with no live exhibition is
an exhibition-access/configuration issue, not an invalid-password failure.
A clearly labeled Logout action is now on the dashboard as well as ERP
settings and the exhibition picker. Logout cancels active ERP HTTP requests,
invalidates the former session immediately, waits for ongoing local
checkpoints and then clears the stored session. It does not delete visitors
or drafts. Sign-in errors distinguish rejected credentials from permissions
and reference-loading errors.
