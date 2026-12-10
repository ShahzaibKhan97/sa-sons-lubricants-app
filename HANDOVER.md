# S A & Sons Lubricants Management System — Handover Documentation

## 1. Project Overview
- **Business Name:** S A & Sons Lubricants
- **Shop ID (Supabase):** `6ccf0b35-ce08-4e87-badc-d82ebf2a2ff1`
- **Owner Auth ID:** `9c3c7587-e031-4358-a9a7-cd732352b86c`
- **Supabase Project URL:** `https://mnacdbxgbbigcthpqgjl.supabase.co`
- **Frontend Stack:** React 19 + Vite 7 + TypeScript + Tailwind CSS v4 (`@tailwindcss/vite`) + `@supabase/supabase-js` + `jspdf` + `html2canvas` + `lucide-react`

---

## 2. Completed Modules
1. **Authentication & RBAC (`src/context/AuthContext.tsx`, `src/pages/LoginPage.tsx`)**
   - Email/password login via Supabase Auth (`get_my_shop_membership()`).
   - Database-enforced `owner` vs. `staff` roles via `public.shop_members`, `private.is_shop_owner`, and `private.is_shop_member`.
   - Staff access is restricted to Dashboard, Sales & Billing (`sale` bills only), Products/Units (read), Stock Inventory (read), Customers (view/create), and Rate List (without `B.P`).
2. **Branding & Business Settings (`src/components/OilDropLogo.tsx`, `src/components/BusinessHeader.tsx`, `src/pages/BusinessSettingsPage.tsx`)**
   - Navy-blue (`#0B1F3A`) & gold (`#D4AF37`) theme with custom Oil-Drop SVG logo.
   - Owner-configurable shop name, tagline, address, primary/secondary phones, email, and private logo upload to `business-attachments`.
   - Mandatory dynamic `BusinessHeader` rendered on all bills, receipts, Rate Lists, ledgers, stock sheets, and reports.
3. **Dashboard (`src/pages/DashboardPage.tsx`)**
   - Live database metrics from `v_product_stock`, `business_transactions`, `payments`, `parties`, and `party_ledger_entries`.
4. **Products, Categories, Units & Stock Inventory (`src/pages/ProductsPage.tsx`, `src/pages/InventoryPage.tsx`)**
   - Unlimited products, categories (`product_categories`), units (`Litre`, `KG`, `Piece`, `Millilitre`, `Gram`, `Gallon`, `Drum`, `Carton`, `Box`, plus custom), and per-product unit conversions (`product_unit_conversions`).
   - Live stock calculated from `v_product_stock` (`opening_stock + SUM(quantity_change)`), displaying **`OUT OF STOCK`** when `<= 0` and **`LOW STOCK`** when `<= minimum_stock`.
   - Product-wise stock movement history and owner stock adjustments.
5. **Custom Rate List & Private `B.P` (`src/pages/RateListPage.tsx`)**
   - Heading: **S A & Sons Lubricants**, **RATE LIST**, and manual date selector (`effective_date`).
   - Sections **A. Packing Oil** (`700ml`, `1L`, `3L`, `4L`, `10L`), **B. Loose Oil** (`100ml`, `200ml`, `500ml`, `700ml`, `1L`), **C. KG Items**, **D. Oil Filters**, **E. Air Filters**, **F. Other Items**, plus unlimited custom categories.
   - `Old Rate` automatically receives previous `New Rate` on update (`trg_rate_list_shift_old_rate`) and logs to `rate_list_price_history`.
   - Owner-only **`B.P`** column with Show/Hide toggle (hidden by default), exact mapping `L=1, U=2, B=3, R=4, I=5, C=6, A=7, N=8, T=9, S=0` (preserving decimal points), **AUTO** weighted-average mode (`get_owner_rate_list_bp`), and protected **MANUAL** mode (`rate_list_bp_secrets`).
   - Strictly isolated from sales bills and `products.sale_price`.
6. **Sales & Billing (`src/pages/SalesPage.tsx`)**
   - `Cash Bill` (customer optional; manual walk-in name supported), `Credit Bill` (party mandatory), `Debit Bill` (party mandatory).
   - Blocks selling `OUT OF STOCK` items on new bills; supports unit conversions, partial payments, draft/post/edit/cancel with automatic stock & ledger reversals, attachments, Print/PDF/Picture export, and contact-verified WhatsApp sharing.
7. **Purchases (`src/pages/PurchasesPage.tsx`)**
   - Owner-only supplier purchases with multi-line items, units, initial payments, edit/cancel reversals, `purchase_bill` attachments, and Rate List Auto `B.P` feed.
8. **Customers, Suppliers & Independent Ledgers (`src/pages/PartiesPage.tsx`, `src/pages/LedgersPage.tsx`)**
   - Separate Customer and Supplier views with phone, WhatsApp, address, opening balance, and live ledger balance.
   - Chronological party statements with `debit`, `credit`, running `Dr`/`Cr` balance, date filters, manual adjustments, and Print/PDF/Picture/WhatsApp exports.
9. **Payments, Receipts, Cash Book & Expenses (`src/pages/PaymentsPage.tsx`, `src/pages/CashBookPage.tsx`)**
   - Customer receipts, supplier payments, bill-linked or on-account settlements, voiding with `void_reason` and automatic ledger reversal.
   - Unified Cash Book (`v_cash_book_entries`), cash adjustments (`cash_book_adjustments`), expense categories & expenses with receipt attachments.
10. **Reports, Audit History & Attachments (`src/pages/ReportsPage.tsx`, `src/pages/AuditHistoryPage.tsx`, `src/components/AttachmentManager.tsx`)**
    - Sales, Purchases, Stock Valuation, Party Balances, and Expense Reports.
    - Owner-only `record_edit_history` audit viewer.
    - Private file uploads and signed URLs via `business-attachments`.

---

## 3. Applied Database Migrations (Supabase Project `mnacdbxgbbigcthpqgjl`)
1. `001_stabilize_existing_schema_and_rls_performance`
2. `002_business_settings_categories_and_parties`
3. `003_rate_list_bp_and_expenses_cash_book`
4. `004_polish_rls_policies_and_indexes`
5. `005_make_get_owner_rate_list_bp_invoker`

All pre-existing tables, shop record `6ccf0b35-ce08-4e87-badc-d82ebf2a2ff1`, 9 seeded units, `sync_transaction_stock`, triggers, and `business-attachments` bucket/policies were preserved.

---

## 4. Security Status & Remaining Manual Dashboard Toggles
- **Database Advisors (`get_issues`, severity `warning`)**: Zero Postgres warnings remain; RLS is enabled on all `public` tables with `(select auth.uid())` optimization and owner/staff separation.
- **Anonymous REST Check**: Verified `401 Unauthorized` on unauthenticated queries against `shops`, `rate_list_bp_secrets`, `payments`, `party_ledger_entries`, `record_edit_history`, `expenses`, `business_transactions`, and `products`.
- **Supabase Dashboard Auth Settings (Owner Action Required):**
  1. **Authentication → Sign In / Providers → User Signups**: Disable **Allow new users to sign up** (`disable_signup = true`).
  2. **Authentication → Attack Protection / Password Security**: Enable **Prevent use of leaked passwords**.

---

## 5. Local Development & Deployment Instructions
```bash
# Install dependencies (from project root)
npm install

# Start local development server
npm run dev

# Build production bundle (TypeScript check + Vite)
npm run build
```
Deploy the `dist/` output to any static host (Vercel, Cloudflare Pages, Netlify) with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` configured (never expose a `service_role` or secret key in frontend env vars).
