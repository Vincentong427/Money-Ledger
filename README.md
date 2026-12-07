# Ringgit Ledger

Read TNG eWallet, bank, or shop receipt screenshots in English and Bahasa Melayu. OCR runs in the browser using assets served with the app. Check the extracted fields before saving. Images and extracted raw text are not stored. Transaction records live in this browser's local storage. Use **Export CSV** to keep a copy or move your ledger to another browser.

## Run locally

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run dev
```

Open http://127.0.0.1:4317. Run `npm.cmd test` to verify receipt and statement parsing.

## CSV import

The template accepts `Date,Description,Amount,Type,Category`. You can also use `Debit` and `Credit` columns, and optional `Currency` (MYR only). With a signed Amount column, negatives are expenses and positives are income. Set Type explicitly for unsigned expenses and own-account transfers. Review the selected rows before importing. Downloading and reimporting the file can move your records between browsers. There is no direct bank or TNG account link or automatic multi-device sync. A CSV copy contains your transaction details and should be stored privately.
