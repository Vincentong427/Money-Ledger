# Money Ledger

Money Ledger helps Malaysian students and households who pay by bank transfer, DuitNow QR or e-wallet turn receipt screenshots into a spending record without retyping the details.

| ILMUcode Jom Bina | Link |
| --- | --- |
| Working product | [Open Money Ledger](https://vincentong427.github.io/Money-Ledger/) |
| Demo video | [Download the 1:47 walkthrough](https://github.com/Vincentong427/Money-Ledger/releases/download/demo-final/Money-Ledger-Demo-Judges-Cut.mp4) |
| Build-week Git history | [View the 7 December 2026 commits](https://github.com/Vincentong427/Money-Ledger/commits/c0619dddce8af95113e5bec982b3331c75c55526/) |

## Try it without an account

1. Select **Try a sample receipt** to preview the merchant, amount, date and category suggested from a fictional TNG receipt.
2. To try saving, use **Add transaction** with fictional values or scan a receipt after covering personal names, account numbers, payment references and QR codes. Check the suggested fields before saving. Record wallet top-ups and movements between your own accounts as **Transfer**.
3. Select a spending category to filter the ledger. You can edit a row, post a monthly bill from **Fixed expenses**, or download a backup with **Export CSV**.

## Build-week evidence

The public repository has 15 commits from 7 December 2026 MYT. The `demo-final` tag points to that evening's build. The live site runs from `main`, which also includes the 8 December corrections for transaction edit sync and browser caching.

- ILMUcode task **Redact Ledger Description with JS Tests** informed the English and Bahasa Melayu identifier filter. [ILMUcode-related change and regression test](https://github.com/Vincentong427/Money-Ledger/commit/097b19f)
- DuitNow QR parsing reads the merchant and signed amount. Restaurant, café and kedai makan names suggest **Food & drink**. [Bank receipt implementation](https://github.com/Vincentong427/Money-Ledger/commit/055136a)
- The reader retries a different layout when fields are missing and flags conflicting readings for review. Category suggestions can reuse a consistent choice from saved transactions with the same merchant. [Receipt review improvements](https://github.com/Vincentong427/Money-Ledger/commit/5a28693)

The demo uses fictional data. Proof of use from a consenting person outside the team belongs in the [competition submission portal](https://hackathon.ilmu.ai/competitions/2).

## How it works

English and Bahasa Melayu screenshots are read on-device with [Tesseract.js](https://github.com/naptha/tesseract.js) and its [language data](https://github.com/tesseract-ocr/tessdata_best). [Papa Parse](https://www.papaparse.com/) reads and writes CSV. Screenshots and raw OCR text are temporary. Only reviewed transaction fields are saved in the browser. Receipt scanning needs no AI service credentials.

Optional email sign-in uses [Firebase Authentication and Cloud Firestore](https://firebase.google.com/) to sync saved transactions across devices. If you sign in, the reviewed ledger syncs to your account. Signing out leaves the local copy in place.

## Run locally

With Node.js 24 and npm installed:

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run build
npm.cmd run dev
```

Open http://127.0.0.1:4317. The same static build is deployed by GitHub Pages.

**Deploy on Render.** The repository includes a `render.yaml` describing a static site. In Render, choose **New → Web Service**, connect the GitHub repository, and Render reads this blueprint to build (`npm ci && npm run build`) and publish `dist` at a public URL such as `https://money-ledger.onrender.com`. Add that URL to the Firebase console's authorised domains once account sync is configured.

## CSV format

Use `Date,Description,Amount,Type,Category`, or separate `Debit` and `Credit` columns. A signed Amount uses a minus sign for an expense and a positive number for income. Set `Type` explicitly for unsigned expenses and own-account transfers. Amounts are in MYR by default; an optional `Currency` column accepts `SGD`, with an optional `Rate` column recording the ringgit rate captured at transaction time. Download the template in the import dialog to see an example. Money Ledger supports imports and exports, with manual review of duplicates.

## Fixed expenses

Monthly commitments like rent, insurance and subscriptions can be saved once under **Fixed expenses** and posted into the current month's ledger with one click when they are paid. Each posting becomes a normal transaction (dated the 1st of the month, source "Fixed") that syncs, exports and filters like any other record, and posting the same month twice is a no-op. Fixed expenses support both currencies and a category.

## Multi-currency

Transactions can be recorded in MYR or SGD, chosen per transaction in the entry form. The exchange rate to ringgit is entered (or accepted from the default) when saving an SGD transaction and kept on that record, so historical totals stay stable. Overview totals, the spending chart and net cash flow are shown in a base currency — RM by default, switchable to S$ in the period controls. Each transaction's own currency is always shown in the table. Receipt scanning reads `S$`/`SGD` amounts directly; other foreign currencies are still flagged for manual review.
