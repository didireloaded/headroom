# Headroom

A mobile personal finance PWA for tracking income, expenses, bills and savings in Namibian dollars (NAD).

[Open Headroom](https://saldo-nad.didireloaded.chatgpt.site) to set up a tracker or sign in.

## Run locally

The application is plain HTML, CSS and JavaScript. Serve the `dist` directory at the root of a local web server.

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
```

Open http://127.0.0.1:8080 in a browser. For installation on a phone, deploy the contents of `dist` at the root of an HTTPS origin.

## Features and limits

- Record transactions, review spending by category and plan a monthly budget.
- Track bills, confirm payments and export calendar events with reminders seven and two days before the due date. Imported events are independent of the app.
- Scan receipts using on-device OCR. Check the suggested fields before saving.
- Ask Headroom interprets supported finance questions with a local MiniLM model. Ledger functions calculate the answers. The first question downloads approximately 33 MB of model and runtime files.

## Device-only and synced trackers

Use **Profile → Headroom account** or **Sign in** from the welcome screen. Verify your email or sign in with Google. Choose **Move device tracker to this account** to encrypt the existing personal tracker and journal. Close older tabs first. The app removes the original local profile and journal in the same IndexedDB transaction that stores the encrypted copy. It then clears the old localStorage copy. An unlinked device-only tracker is unencrypted and remains accessible after signing out. Former demo records are no longer shown in the app.

Choose **Create synced tracker** to start fresh. On a second device choose **Unlock synced tracker** and supply the same passphrase. Each Firebase UID has a separate local encrypted copy. Opening the app again or signing out locks a synced tracker. Keep your passphrase in a password manager. Resetting the Firebase password cannot decrypt your records.

## Automatic sync

Headroom writes the encrypted current profile and journal to IndexedDB before acknowledging a local save. The current profile includes accounts, transactions, budgets, bills, goals, subscriptions and chat. Receipt photos stay off the server. Offline edits are queued as one current encrypted snapshot. Keep the tracker unlocked while reconnecting and wait for **Synced** before clearing browser data. A first unlock on a new device needs internet.

The verified owner can access users/{uid}/sync/current in Firestore in Frankfurt. A snapshot carries a random ID, previous ID, timestamp, format version, salt, nonce and ciphertext. The app uses PBKDF2-SHA256 with 600,000 iterations and AES-256-GCM with the UID and snapshot ID authenticated. Compression uses browser gzip when available. Keys live in memory while unlocked. The server can observe metadata such as timing and size. The maximum ciphertext is 900,000 bytes. Above this limit new changes stay local and a warning appears.

A Firestore transaction checks the parent version before uploading. Remote changes wait while an editor is open. If both copies changed, compare the balances and up to three differing entries, export for safety and choose one complete version. There is no per-field merge. An encrypted archive of the displaced copy remains on that device. The app has no archive browser. JSON exports are unencrypted.

## Backups and deletion

A separate manual backup under users/{uid}/backups uses its own passphrase and excludes chat and the audit journal. Restore earlier backup starts a synced tracker only when no synced version exists. It uses the backup passphrase to initialize sync. Use Unlock for an existing synced account.

Account deletion requires reauthentication and typing DELETE. It removes cloud backups, the synced document, this device’s vault and local conflict archives, then the Firebase login. The steps span multiple services. If interrupted, retry deletion. Other devices, standalone profiles and downloaded exports can retain data.

## Development and verification

Use Node 22 or later and npm ci. Run npm run build after changing src/cloud.js or the Firebase config. Commit the generated dist/cloud.js for static hosting. Other application scripts in dist are editable source.

For integration tests use Chrome, the Firebase CLI and Java 21. Run `node tests/server.cjs` in a separate terminal, then set `TEST_URL=http://127.0.0.1:8194` for browser tests. This server serves the emulator Firebase bundle to the PWA and service worker. Run the following from the repository root.

```sh
npm test
firebase emulators:exec --project demo-headroom --only auth,firestore 'node tests/rules.mjs && node tests/account.cjs'
```

The account test intercepts the cloud bundle in an isolated browser and uses only the Firebase emulators. Firestore access policy lives in firestore.rules. Review and test it before deploying updates.


Run the checks locally against demo-headroom without production credentials. GitHub Actions is not configured. Deployment is separate. Use the authenticated Firebase CLI for reviewed changes with `firebase deploy --only firestore:rules,firestore:indexes --project headroom-ff8b4`. The public frontend is served by Sites. Production billing and credentials are required to activate the scheduler, push notifications and hosted AI.

## Genkit greeting

The Node 22 backend in functions/ provides a server-only Genkit smoke test. It uses the requested @genkit-ai/googleai plugin and Gemini 3.1 Flash-Lite. The plugin is deprecated upstream. Evaluate @genkit-ai/google-genai before expanding this into financial features. The existing on-device assistant does not call this greeting.

Run npm ci and npm test in functions/. Tests intercept the model HTTP request. With a new server-side GOOGLE_GENAI_API_KEY available, npm run hello -- Chris makes one actual Gemini request and prints the result. A live request may incur charges. Never place the key in dist, source control, a client-side build variable or a chat.

Firebase callable helloFlow expects a verified user, a valid App Check token and a name. Production requires billing-enabled Functions, a configured App Check provider and a new secret. From the repository root use firebase functions:secrets:set GOOGLE_GENAI_API_KEY --project headroom-ff8b4 at the secure prompt, then deploy only functions:helloFlow when ready. The greeting uses no Firestore records. The function runs in Frankfurt, which does not guarantee Gemini processing in the same region.

## Headroom AI and expense review

The published PWA works with cloud assistance disabled. Open Add → Voice, type or use the phone keyboard to dictate “Taxi 50, groceries 240 and 80 petrol”, and check the editable draft before saving. Use digits and up to ten entries with a common account and date. Browser keyboard dictation may require connectivity or a third-party service. The local parser itself works offline.

The headroomAI callable routes to five Genkit flows. Ask Headroom can explain a recorded answer, interpret spending or explain affordability. The local calculation stays authoritative. Receipt analysis selects merchant, total and item lines from OCR text. Voice analysis returns draft entries with amounts checked against the transcript. Review and save happen on the device. The assistant never writes to the ledger or reads Firestore. Model explanations may be wrong even when they pass validation.

When cloud assistance is enabled, only verified users with an unlocked synced tracker can opt in per request. The confirmation screen previews the question and selected answer rows, filtered receipt lines or dictation transcript. These can contain private information. Confirming sends that text to the Firebase function and Gemini. Never send secrets or payment credentials. The browser does not send a receipt image, audio or the encrypted tracker to this function. An in-memory per-user burst limit resets on cold starts and is not a billing cap.

To enable production, configure Firebase billing, register reCAPTCHA Enterprise for the authorized web origin in Firebase App Check, and configure a rotated GOOGLE_GENAI_API_KEY in Secret Manager as above. Deploy only functions:headroomAI. Set cloudAssistant to true only after deployment. Set appCheckSiteKey in src/assistant.json to the public reCAPTCHA Enterprise site key, rebuild with npm run build and publish the updated dist. Never put the Gemini API key in this file. Validate App Check, service quotas and a real user request before rollout.

Run node tests/assistant.cjs against the emulator PWA server with `TEST_URL=http://127.0.0.1:8194` for offline batch review and simulated cloud UI checks. In functions run npm test for callable authorization and Genkit provider tests. The tests use simulated model responses and do not prove a live Gemini request.

## Phone notifications for bills

The optional notification service schedules generic alerts for 9 a.m. Windhoek time, seven and two days before a bill is due. After a user opts in, Headroom sends unpaid due dates for the confirmed tracker revision. Bill names and amounts stay in the encrypted tracker. An offline edit takes effect on the server after the tracker syncs.

Production setup requires Firebase Blaze, App Check and a Firebase Web Push certificate. Set the public VAPID key in `src/assistant.json`, deploy `configureReminders`, `sendBillReminders` and `clearBillReminders`, then rebuild and publish the PWA. Verify delivery on a supported physical phone before enabling it for users. With the public keys unset, the app offers in-app alerts, opt-in system notifications while open on supported phones, and calendar export. Run `node tests/settings.cjs` against the local server to verify onboarding, settings and offline persistence.

## Production checks

Run `node tests/production.cjs` from the repository root. This checks the published mobile welcome page, sign-in controls, a real App Check exchange, and offline access to the privacy notice and app shell. It does not authenticate a user or test physical push delivery. The public App Check site key is configured independently of cloud assistance. Keep `cloudAssistant` false until a new server secret and callable have been deployed. App Check enforcement for Auth and Firestore is a separate rollout after client adoption.
