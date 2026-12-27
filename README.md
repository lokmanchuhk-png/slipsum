# SlipSum

On-device receipt photo scanner and expense tally web app.

**Live App:** https://lokmanchuhk-png.github.io/slipsum/

## Features
- **Take Receipt Photo / Live Camera Viewfinder**: Capture receipts directly from your phone rear camera or webcam, or upload/drop multiple receipt photos at once.
- **100% On-Device OCR (Tesseract.js)**: Extracts merchant name, date, currency, line items, category, and total privately in your browser — no API keys or server uploads.
- **Bilingual OCR Support**: Switch between English (Fast), English + 繁體中文, and English + 简体中文.
- **Smart Total Picker & Review Sheet**: One-tap detected amount chips, rotate & contrast-enhanced re-scan, editable line items, and raw OCR inspector.
- **Running Expense Sum & Export**: Category breakdown bar, search/date filters, `localStorage` persistence, plain-text summary copy, and CSV export.

## Local Development
```bash
npm install
npm run dev
```
