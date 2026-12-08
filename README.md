# Money Ledger

A browser-based MYR ledger for people who keep payment screenshots and want to track everyday expenses without retyping every receipt.

- [Open Money Ledger](https://vincentong427.github.io/Money-Ledger/)
- [Download the competition demo (1:47)](https://github.com/Vincentong427/Money-Ledger/releases/download/demo-final/Money-Ledger-Demo-Judges-Cut.mp4)

## Try it

1. Choose **Try a sample receipt** to see screenshot reading with fictional data.
2. Crop a receipt to show only the merchant, amount and date. Cover names, account numbers, payment references and QR codes, then tick the confirmation below the scan area.
3. Review the suggested fields and save the transaction. On DuitNow QR bank screenshots, the reader can fill in the merchant and signed MYR amount. Restaurant, café and kedai makan names suggest Food & drink. The reader tries another layout when key fields are missing and leaves conflicting readings for you to check. The category suggestion can reuse a consistent choice from your saved transactions with the same merchant. Mark a wallet top-up or movement between your own accounts as **Transfer**.
4. Use **Import CSV** to review a statement in bulk, or **Export CSV** to make a private backup.

English and Bahasa Melayu screenshots are read on-device by [Tesseract.js](https://github.com/naptha/tesseract.js) and [Tesseract language data](https://github.com/tesseract-ocr/tessdata_best). [Papa Parse](https://www.papaparse.com/) reads and writes CSV. Screenshots and raw OCR text are temporary. Only the reviewed fields are stored in the current browser. Clear browser data to remove the ledger, and keep a private CSV backup if you need to move between devices.

**Optional account sync.** The app can offer email sign-in backed by Firebase Authentication and Firestore, so one account can be used across devices. Sync is opt-in: the sidebar shows a sign-in button only when a Firebase project is configured in `src/firebase-config.js`, and the published demo runs unconfigured, staying fully local. Signed-in ledgers are merged by transaction id across devices, and signing out leaves the local copy in place.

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

## Competition evidence

The team can verify the development contribution in the ILMUcode task **Redact Ledger Description with JS Tests** from 7 December 2026. Its two-pass design helped shape the English and Bahasa Melayu identifier filter, reviewed and tested before use. ILMUcode was used for development. The running site reads receipts locally and requires no AI service credentials.

The demo uses fictional receipts to demonstrate the workflow. A separate, consenting person outside the team must use the product, with their approved proof submitted through the official portal. Keep personal and financial account information out of demo and proof materials. Enable judge access only through the public demo and repository links.

The [ILMUcode Jom Bina competition page](https://hackathon.ilmu.ai/competitions/2) lists the required submission materials. Confirm team eligibility and use the 8 December 2026, 11:59 a.m. MYT cutoff stated in section 9.1 of the competition terms.
