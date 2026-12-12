# Headroom

A mobile personal finance PWA for tracking income, expenses, bills and savings in Namibian dollars (NAD).

[Open Headroom](https://saldo-nad.didireloaded.chatgpt.site) and choose **Explore the demo** to try it with sample records.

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

## Data and privacy

Headroom uses IndexedDB on this origin. A profile revision and its balanced journal entries commit together. Transfer legs remain linked and corrections record reversing entries. The first load imports the existing browser profile if present. The original localStorage copy stays on the device as a migration safeguard. It stops receiving updates. Close older tabs before using the new version.

Local data is unencrypted. Signing out disconnects Firebase and leaves the tracker available on this device. Use a private browser profile on a trusted device. Clearing site data removes local records. JSON exports from Profile → Settings contain unencrypted data. Keep exports and receipt photos out of Git.

## Firebase

The Headroom web client uses Firebase Authentication in headroom-ff8b4 with email/password or Google. Email accounts need verification for Firestore access. The Firebase web configuration in src/firebase.json identifies the public app. Never put admin keys or service-account files in the client.

From Profile → Headroom account, save an encrypted snapshot manually. Each backup creates a document under users/{uid}/backups in the default Frankfurt Firestore database. The verified owner can read it. Other users cannot. The app sends AES-GCM ciphertext, a salt, nonce, version and server timestamp. A separate passphrase derives the key using PBKDF2-SHA256 with 600,000 iterations. Choose a strong, unique passphrase and store it safely. Account password resets cannot decrypt backups.

Each backup covers the current personal profile, excluding chat history and the local journal. The ciphertext limit is 900,000 bytes. Previous snapshots remain stored. To restore the latest one, sign in on a device without a personal tracker and enter the backup passphrase. Restore never overwrites a personal tracker. This release has no automatic sync or account-based locking of the device.

## Development and verification

Use Node 22 or later and npm ci. Run npm run build after changing src/cloud.js or the Firebase config. Commit the generated dist/cloud.js for static hosting. Other application scripts in dist are editable source.

For integration tests use Chrome, the Firebase CLI and Java 21. Serve dist on port 8191 and run the following from the repository root.

```sh
npm test
firebase emulators:exec --project demo-headroom --only auth,firestore 'node tests/rules.mjs && node tests/account.cjs'
```

The account test intercepts the cloud bundle in an isolated browser and uses only the Firebase emulators. Firestore access policy lives in firestore.rules. Review and test it before deploying updates.
