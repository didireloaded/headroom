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

Demo and personal records are kept separately in browser storage on the current origin. This is a local profile without cloud sync or login protection. Clearing site data removes records. Use **Profile → Settings → Export records** to save a JSON copy. Keep exports and receipt photos out of Git.

## Source

The editable source is in `dist/`. Start with `app.js` for navigation and ledger operations, `bills.js` for reminders, `money.js` for chat, and `sw.js` for offline caching. Third-party notices are included in `dist/LICENSE.txt`, `dist/ai/` and `dist/ocr/`.
