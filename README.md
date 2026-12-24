# BK's Perfect Fit Collections — inventory & point of sale (demo)

_Look Good. Feel Good. Be Perfect._ · Mechlin Street, around Aminata Gas Station, Monrovia · 0770764365 / 0881131915

A clickable, front-end-only demo of the shop's inventory and point-of-sale system. It runs
entirely in the browser: there is no backend and no network call at runtime. Every screen
reads and writes sample data kept in the browser's `localStorage`, so work survives a
refresh. **Reset demo data** (in the sidebar, and on the sign-in screen) puts the sample data back.

> **This is a demo with sample data.** Customer names, supplier names, phone numbers other
> than the shop's own, stock levels and sales figures are invented for the demo.
> Mobile money and card payments are recorded as references only; nothing is ever charged.

## Demo users

All demo users have the PIN **1234**. These PINs are for the demo only and are **not real
security**: anyone with the browser can read or change the data. The sign-in screen says so.

| Username | Role        | Starts on | Can do                                                                         |
| -------- | ----------- | --------- | ------------------------------------------------------------------------------ |
| bendu    | Owner       | Dashboard | Everything, including settings, exchange rate, staff, audit log, transfers     |
| grace    | Manager     | Dashboard | Everything except settings and the audit log; discounts up to 20%              |
| musu     | Cashier     | Sell      | Sell, own sales and shift, look up products, stock and customers; up to 5% off |
| james    | Storekeeper | Stock     | Products, costs, stock adjustments, receiving purchases; never sells           |

## Running it

Requires Node.js 20 or later.

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:3000. To build the static site and serve it the way it will be deployed:

```bash
npm run build
```

```bash
npm run preview
```

The preview serves `out/` at http://localhost:4173.

| Script              | What it does                                                      |
| ------------------- | ----------------------------------------------------------------- |
| `npm run dev`       | Development server                                                |
| `npm run build`     | Static export to `out/` (`output: "export"`)                      |
| `npm run preview`   | Serves `out/` on port 4173, with `404.html` for unknown addresses |
| `npm test`          | Unit tests (Vitest): money, stock, costing, cash-up, repository   |
| `npm run test:e2e`  | Browser tests (Playwright), including axe accessibility checks    |
| `npm run lint`      | ESLint                                                            |
| `npm run typecheck` | TypeScript                                                        |
| `npm run format`    | Prettier                                                          |

### Deploying on Vercel

Import the repository; the defaults work. The build is a static export, so any static host
(or opening `out/` behind any web server) works the same way.

## Screens

- **Sign in** — username and PIN, with demo-user shortcuts.
- **Sell** — product picture cards with category chips, search and barcode entry, size and
  colour picker, cart with discounts
  inside the role's limit, split payments (USD cash, LRD cash, Orange Money, MTN MoMo,
  card, credit to a named customer), change in the sale currency.
- **Receipt** — printable 80 mm receipt, `BK-YYYYMMDD-NNNN` numbers (`BK-NNNN` short form).
- **Cash-up** — open a shift with floats, count USD and LRD at close, a reason is required
  for any difference, history of shifts.
- **Dashboard** — net sales, gross profit, stock value, low and out-of-stock, daily sales
  chart (with a table view), sales by category, best sellers, reorder list, money balances,
  amounts owed.
- **Sales**, **Returns** (inspection then approve or reject), **Customers** (credit ledger
  and payments), **Products** (picture cards or a list; size × colour variations, each with its
  own USD and LRD price; optional product photo),
  **Stock** (levels, movement ledger, adjustments with reasons), **Purchases** (order,
  receive in part or in full, pay), **Suppliers**, **Expenses**, **Money** (cash, bank and
  wallet accounts, transfers), **Reports** (CSV download), **Settings**, **Audit log**.

## How it is built

- **Next.js App Router, TypeScript, Tailwind CSS**, exported as a static site. Detail views
  use query parameters (`/customers/?id=…`) so every page can be pre-rendered.
- **`lib/types`** — the data model.
- **`lib/domain`** — pure functions with no I/O: money arithmetic, sale totals and change,
  weighted average cost, stock on hand, cash-up expected amounts, permissions, dashboard
  metrics and reports. These carry the unit tests.
- **`lib/data/repository.ts`** — the `Repository` interface. Every method returns a
  Promise, so a server-backed implementation can replace it without touching the screens.
- **`lib/data/local-repository.ts`** — the `localStorage` implementation. Each write
  reads the store, applies the change to a copy and saves once, so a write either happens in
  full or not at all. Permissions are checked here as well as in the UI.
- **`lib/data/seed.ts`** — 45 days of sample trading, generated from fixed values so it is
  the same every time it is reset.
- **Components never touch `localStorage`**; they call the repository through
  `lib/state/app-state.tsx`.

### Money

- Amounts are **integers in minor units**, never floating point: US cents for USD and
  whole Liberian dollars for LRD.
- Exchange rates are stored in hundredths (`18500` means L$185.00 for $1). Conversions
  round exactly, half away from zero.
- Every product variation has its **own USD price and its own LRD price**; LRD prices are
  not calculated from the rate at the till.
- Each sale, payment and expense stores the rate in force when it was recorded. Totals that
  mix currencies (the dashboard, reports) convert each record at its own rate. The dashboard
  shows USD by default, with an LRD switch.

### Ledgers

Balances are never stored as editable numbers. They are sums of ledger rows:

- **stock on hand** = sum of stock movements (opening, sale, return, purchase receipt,
  adjustment, supplier return);
- **cash, bank and wallet balances** = sum of account entries;
- **customer balance** (in LRD) = sum of customer entries (credit sales, payments, return
  credit);
- **supplier balance** = opening balance + value of goods received − payments.

### Swapping in a real backend (e.g. Supabase)

1. Write a class that implements `Repository` against the database, keeping the same
   method names and error type (`DomainError` with a user-facing message).
2. Move the permission checks and the multi-row writes (`recordSale`, `receivePurchase`,
   `decideReturn`, `closeShift`, …) into database functions or transactions; the current
   `LocalRepository` shows the exact rows each one writes.
3. Replace PIN sign-in with real authentication, and enforce roles with row-level security.
4. Return the new class from `getRepository()` in `lib/data/index.ts`. The screens do not
   change.
5. Remove the demo-user shortcuts and **Reset demo data**.

## Decisions, assumptions and open items

Decisions taken where the brief or the mock-up left a choice:

- The mock-up's "Shop server connected" status was replaced with honest text: the demo
  works offline and keeps data on this device.
- Discount limits: cashier 5%, manager 20%, owner unlimited (changeable in Settings).
- Credit sales: any selling role, named customer only, within that customer's credit limit.
  Customer credit is kept in LRD.
- Storekeepers never appear as sellers and cannot open a till.
- Purchases from suppliers are recorded in USD.
- Settings and the audit log are visible to the owner only; the manager has everything else.
- A storekeeper can edit products and record costs but cannot create new variations,
  because a new variation needs prices and price changes need the price permission.

Placeholders that need real information before this is used:

- **Return policy** on the receipt shows `[RETURN POLICY]`.
- **Supplier and customer phone numbers** are placeholders (`0770 000 101` style). Only
  the shop's own numbers are real.
- **Supplier names, customers, prices, costs and stock** are sample data.

## Light and dark themes

The theme switch (Light, Dark, Auto) is in the top header and on the sign-in screen. Auto
follows the device setting and is the default. The choice is a display preference kept in its own
`localStorage` key, separate from the shop's data, and an inline script in `<head>` applies it
before the first paint, so the page never flashes the wrong theme.

- Both themes use the same token names (`app/globals.css`); any element can pin a theme for
  its part of the page. The sign-in brand panel stays black in both themes; the
  cart and receipts stay white.
- Brand gold is used for fills with black text. Where gold is text or a border it uses the
  `accent` token: brand gold on dark, a deeper gold (`#8a6400`) on light, because brand gold
  on white fails contrast.
- Chart colours are chosen per theme and checked for lightness, colour-blind separation and
  contrast against each theme's surface.

## Product pictures

- **Illustrations, not photos.** Without a photo, each product is drawn as an illustration of
  its type (shirt, jeans, sneaker, slide, belt…) in the colour of the variation shown; Ankara
  prints get a pattern. The type comes from the product name, then its category.
- **Real photos.** Anyone who can edit products can add a photo on the product screen. The
  browser crops it to a 600 px square JPEG; the repository accepts only small JPEG, PNG or WebP
  data (up to about 225 KB) and records photo changes in the audit log. Photos live in the
  browser with the rest of the demo data.

## Camera scanning

A **Scan** button opens the phone or laptop camera on:

- **Sell:** continuous; each item is added as it is read.
- **Products:** finds the item, or offers to create a product carrying the scanned barcode.
- **Product form:** fills a size and colour's barcode, and refuses one already in use.
- **Stock and Purchases:** picks the item, through the shared item picker.
- **Returns:** a receipt's barcode opens that sale.

How it reads codes:

- Codes are matched by barcode, then SKU, and receipt numbers are recognised (`lib/domain/scan.ts`).
- Reads EAN-13/8, UPC-A/E, Code 128 and 39, and QR. A UPC-A code matches its EAN-13 form.
- Repeat reads of the same code within 1.5 seconds are ignored.
- **Built-in detection** is used where the browser has it and reads tag barcodes (Chrome on Android).
- **Elsewhere** (notably iPhone and iPad), a ZXing WebAssembly decoder (`barcode-detector`) is
  loaded the first time the scanner opens.
- **Self-hosted engine.** `npm run build` copies the decoder's engine (about 400 KB compressed)
  into `public/zxing/` after checking its SHA-256 checksum, and the app loads it from there. The
  library's default jsDelivr CDN is never contacted.

Practicalities:

- Camera access needs a secure (https) address; Vercel and `localhost` qualify.
- "Type the code instead" is always available, and a USB barcode scanner still works in the Sell
  search box.
- The camera stops when the scanner closes or the tab is hidden.
- Scanning cannot look up a product's name or price: clothing barcodes are not in public
  databases, and the app makes no network calls. "Take photo" on the product form opens the
  phone camera for the picture.

## Tables, motion and layout

- **Tables:** long tables sort by any column (click a header; screen readers hear the order) and
  are paged, 25 rows per page by default. Changing a filter goes back to page 1. Sorting and
  paging live in `lib/domain/table.ts` (tested) and `components/table-tools.tsx`.
  - Mixed USD and LRD amounts sort by their USD value at each record's own rate.
  - Money-account entries store no rate, so their amounts sort only when one account is chosen.
- **Motion:**
  - Pages fade in through React's `<ViewTransition>`.
  - Dialogs, toasts, cards, buttons, the chart line and report bars have short, eased motion.
  - Switching theme cross-fades.
  - All of it is off when the device asks for reduced motion.
- **Reports on any screen:** wide reports show one card per row where space is narrow, with a
  Sort by menu; short reports (the profit statement, expenses by category) stay tables. In table
  form the first column stays pinned while the rest scrolls sideways, and a fade marks hidden
  columns. Every sortable report is paged.
- **Layout:** the header (with the theme switch) and the sidebar stay in place while the page
  scrolls.

## Accessibility

Colours meet WCAG AA contrast on the black, gold and white palette; touch targets are at
least 44 px; charts have keyboard focus and a table view; the browser tests run axe
(WCAG 2.1 A/AA) on every screen in both the light and the dark theme. Layouts are checked
at desktop and tablet (820 px) widths.
