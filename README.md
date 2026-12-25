# BenchVerse - Transfer Pricing Benchmarking (web edition)

The same BenchVerse workspace as the desktop app - **Dashboard, Upload, Process, Review, Search Trail, Preview, Export** - running
entirely in your browser. No Python, no installation, no server: your CMIE files and scanned statements never leave your computer.

## Publish it with GitHub Pages
1. Create a new GitHub repository (e.g. `benchverse`) and upload the **contents of this folder** (or `git push` it) to the `main` branch.
2. In the repo go to **Settings -> Pages -> Build and deployment -> Source: GitHub Actions**.
3. The included workflow (`.github/workflows/pages.yml`) deploys automatically on every push. Your site will be at
   `https://<your-user>.github.io/<repo>/` (the Actions tab shows the exact link).

(Alternatively choose *Deploy from a branch -> main / root*; the `.nojekyll` file is already included.)

## Using it
Open the site in **Chrome or Edge** (recommended: they can save exports into a folder you choose; Firefox/Safari save to Downloads).
Workflow is identical to the desktop app: upload the two CMIE CSVs + scanned Balance Sheet / P&L, press **Run everything** on *Process*,
approve the OCR figures and accept comparables on *Review*, check *Preview*, then *Export* the formula-enabled Excel workbook and the PDF report.
Settings (export folder, ask-each-time) are remembered in your browser.

## What is different from the desktop app
* OCR uses **Tesseract.js** (built in) instead of a separately installed Tesseract; scanned figures can differ in a few characters,
  which is exactly what the *Review* tab is for (the Tesseract-path field therefore does not exist).
* Browsers cannot open a folder in Explorer, so *Open folder* shows where the files went; *Customise...* needs Chrome/Edge.
* The PDF embeds EB Garamond (the desktop app uses Garamond when installed).

## Run locally / test
`python3 -m http.server 8000` in this folder, then open http://localhost:8000. `npm install` is only needed for the parity tests in `tests/`.

## Third-party libraries (vendored in `vendor/`, all permissively licensed)
ExcelJS (MIT), jsPDF + jspdf-autotable (MIT), pdf.js (Apache-2.0), Tesseract.js + Tesseract core + `eng` model (Apache-2.0), UTIF.js (MIT), EB Garamond (SIL OFL).
