# LedgerAxis — CA Practice Management, GST Reconciliation & Client Portal

**LedgerAxis** is a full-stack practice management, GST reconciliation, and client collaboration platform built for Chartered Accountancy (CA) firms and their clients. It unifies client onboarding, document collection, AI-assisted OCR and GST evidence analysis, multi-return GST reconciliation, statutory compliance calendars, team workflows, billing, and role-based security in a single workspace.

---

## Key Capabilities

### 1. Practice Overview & Dashboards
- **CA Firm Overview**: Real-time summary of active clients, completed documents, pending document requests, and overdue tasks.
- **Interactive Quick Insights**: One-click drill-downs for clients awaiting documents, upcoming compliance deadlines, pending team approvals, outstanding fees, tasks by employee, and recent uploads, with CSV export.

### 2. Client & GST Profile Management
- Multi-GSTIN client registry storing legal name, PAN, state, registration type, monthly/quarterly filing frequency, financial year views, tax configurations, and reconciliation history.
- Bulk client onboarding from Excel spreadsheets with template download and row validation.

### 3. GST Hub (11 Integrated Workspaces)
- **GST Dashboard (`GST Workspace`)**: Client- and period-scoped KPIs (purchase invoices, matched invoices, potential ITC difference, open exceptions) with clickable recommended next actions and drill-down tables.
- **AI-Powered GST Assistant**: Natural-language Q&A grounded strictly in loaded reconciliation, GSTR-1, GSTR-3B, ITC, and supplier records. Explains why invoices are unmatched, ranks suppliers by ITC mismatch, lists invoices missing from GSTR-2B, compares month-over-month snapshots, breaks down tax differences, and drafts supplier follow-up emails—citing explicit evidence and calculations without making unsupported legal ITC eligibility conclusions.
- **GSTR-2B vs Purchase Register Reconciliation**: Intelligent matching engine supporting exact matching, normalized invoice numbers (ignoring spaces, hyphens, special characters, and leading zeros), configurable date/taxable/tax tolerances, one-to-many & many-to-one matching, credit/debit note adjustments, duplicate detection, manual matching, saved corrections, and field-by-field match explanations.
- **Exception Analysis**: Automatic classification (*Missing in GSTR-2B*, *Missing in Books*, *Tax Amount Differs*, *GSTIN Mismatch*, *Duplicate Invoice*, *Date Mismatch*) with supplier-wise, invoice-wise, month-wise, tax-rate-wise, and tax-head-wise reports plus Excel export.
- **ITC Tracking & Analysis**: Separates data matching from statutory eligibility under Sections 16 & 17 of the CGST Act; tracks eligible vs. potentially ineligible ITC, Section 17(5) blocked-credit review checklists, reversals & reclaims, monthly ITC movement, and pending client clarifications.
- **GSTR-1 & Sales Register Reconciliation**: Compares B2B, B2C, Credit Notes, Debit Notes, Exports, HSN summaries, tax liabilities, missing/duplicate invoices, tax rate mismatches, and monthly sales trends.
- **GSTR-3B Comparison**: Compares GSTR-1 vs. GSTR-3B outward liability, GSTR-2B vs. ITC claimed in GSTR-3B, Rule 88A ITC utilization waterfall, cash payment summary, books-vs-return gaps, and prior-month deltas while tagging every figure as **Imported**, **Calculated**, or **Manual**.
- **Branded GST Reports & PDF/Excel Exports**: 12 report types (*Complete Reconciliation*, *Matched Invoices*, *Unmatched Invoices*, *Partial Matches*, *Supplier-Wise Mismatch*, *ITC Difference*, *GSTR-1 Comparison*, *GSTR-3B Comparison*, *Credit Note Report*, *Tax Summary*, *Monthly GST Working Paper*, and *Management Summary*) with client branding, uploaded CA firm logo, FRN, UDIN, and partner signature fields embedded directly into PDF and Excel outputs.
- **Supplier Follow-Up System**: Generates supplier-wise missing/mismatched invoice lists, prepares localized Email and WhatsApp messages (English, Hindi, Gujarati), exports single-supplier PDF/Excel mismatch packs, tracks supplier responses, stores revised documents, reconciles updated records to recalculate recovered ITC, and logs chronological follow-up history.
- **GST Data Import**: Multi-file drag-and-drop upload for Excel, CSV, and JSON (GSTR-2B, GSTR-2A, Purchase Register, Sales Register, GSTR-1, GSTR-3B, Credit/Debit Notes, E-Invoices) with auto column detection, mapping, duplicate file detection, preview, failed-row identification, background job tracking, and reusable import templates.

### 4. Documents, Client Portal & AI OCR Verification
- **Mobile-Friendly Client Self-Service Portal**: Role-isolated portal where clients upload requested documents, track approval/rejection status, and respond to CA queries.
- **AI Document Verification**: Extracts document metadata, checks client PAN/GSTIN alignment, and flags quality issues or potential duplicates.
- **Sharing & Downloads**: Expiring document share links, version history, and ZIP bundle exports.

### 5. Compliance & Deadline Management
- Configurable compliance calendars for GST (GSTR-1, 3B, 9, 9C), TDS, Income Tax, Advance Tax, ROC, Audit, and custom compliance items.
- Supports client-wise and firm-wide calendars, recurring schedules, holiday/due-date configuration, and overdue alerts.

### 6. Fees, Invoices & Collections
- Custom client fee structures, GST-enabled professional invoices, recurring monthly/quarterly billing, partial & full payment tracking, credit notes/adjustments, PDF invoice generation, payment reminders, and collection/revenue reporting.

### 7. Tasks & Team Management
- Client tasks with multi-member assignment, priority levels (*Low, Medium, High, Urgent*), due dates, checklists, comments, file attachments, dependencies, recurring tasks, manager approvals, staff workload dashboards, and productivity reports.

### 8. Admin, RBAC & Security
- Role-based access control (*Firm Owner, Admin, CA, Manager, Employee*) alongside client-specific and document-level access permissions.
- Email/password authentication (with verification) and Google sign-in, two-factor authentication (TOTP), login activity and session management, audit logs, encrypted automated backups, client data export, retention policies, and firm-level data isolation.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons
- **Backend**: Express (Node.js / `tsx`), Multer, ExcelJS, PDFKit, Archiver
- **Database & Auth**: Firebase Authentication & Cloud Firestore (with strict declarative security rules in `firestore.rules`)
- **AI Capabilities**: Server-side `@google/genai` integration via authenticated `/api/*` proxy routes

---

## Project Structure

```text
├── server.ts                        # Express server, auth middleware, file/PDF/Excel/AI API routes
├── server/
│   ├── gstImportEngine.ts           # Excel/CSV/JSON GST parser, validator & background job manager
│   ├── gstReconciliationEngine.ts   # GSTR-2B vs Purchase Register intelligent matching engine
│   ├── gstr1ReconciliationEngine.ts # GSTR-1 vs Sales Register comparison engine
│   ├── gstAnalyticsExport.ts        # Exception analysis & ITC Excel export builders
│   ├── gstReturnComparisonExport.ts # GSTR-1 & GSTR-3B Excel export builders
│   ├── gstReportExportEngine.ts     # Branded PDFKit & ExcelJS report engine (logo & signature)
│   └── gstAiAssistant.ts            # Server-side evidence-grounded AI GST Assistant
├── src/
│   ├── App.tsx                      # Root application shell, auth routing & RBAC data scoping
│   ├── types/index.ts               # Shared domain & API TypeScript interfaces
│   ├── services/firestoreService.ts # Firestore CRUD & real-time query helpers
│   ├── lib/
│   │   ├── api.ts                   # Authenticated client-to-server API helpers
│   │   ├── firebase.ts              # Firebase client initialization
│   │   ├── gstReportBuilder.ts      # 12-report structured payload & supplier mismatch builder
│   │   ├── gstr3bAnalytics.ts       # Rule 88A ITC utilization & provenance calculation engine
│   │   ├── gstAiContextBuilder.ts   # Workspace evidence serializer for AI GST Assistant
│   │   └── formatters.ts            # INR currency, date, and status formatting utilities
│   └── components/
│       ├── dashboard/               # CA Firm Overview dashboard
│       ├── clients/                 # Client directory & Excel bulk import
│       ├── gst/                     # Full 11-tab GST Hub workspace
│       ├── documents/               # Document requests, AI OCR review & sharing
│       ├── portal/                  # Client self-service portal
│       ├── practice/                # Compliance calendar & client queries
│       ├── billing/                 # Fees, GST invoices, payments & credit notes
│       ├── tasks/                   # Tasks, checklists, approvals & team workload
│       ├── admin/                   # Roles, permissions, 2FA, audit logs & backups
│       └── auth/                    # Login, signup, role routing & email verification
├── firestore.rules                  # Firestore security rules (RBAC & schema validation)
├── firebase-blueprint.json          # Firestore entity & collection schema blueprint
├── .env.example                     # Environment variable template
└── package.json                     # Dependencies and npm scripts
```

---

## Getting Started

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` and fill in the required server-side secrets:

| Variable | Required | Description |
| :--- | :---: | :--- |
| `GEMINI_API_KEY` | Yes (for AI OCR & GST Assistant) | Server-side API key used exclusively by backend `/api/*` routes. |
| `APP_URL` | Recommended | Base URL where the app is hosted (for links and callbacks). |
| `TOTP_ENCRYPTION_KEY` | Optional | 32+ character secret for encrypting 2FA TOTP secrets and encrypted practice backups. |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` | Optional | Meta Official WhatsApp Business Cloud API credentials (server-side only). |
| `RESEND_API_KEY`, `EMAIL_FROM` | Optional | Transactional email provider credentials (server-side only). |

Ensure `firebase-applet-config.json` contains your Firebase project's web configuration and Firestore database ID.

### 3. Run in Development
```bash
npm run dev
```
The Express + Vite development server starts on **http://localhost:3000**.

### 4. Build & Verify
```bash
npm run build        # Production Vite client bundle
npm run lint         # TypeScript type-checking (tsc --noEmit)
npm run lint:rules   # Validate Firestore security rules
npm start            # Start production Express server on port 3000
```

---

## Security & Compliance Notes
- **Server-Side Secrets**: AI API keys, encryption keys, and messaging credentials remain strictly on the server and are never exposed to the browser.
- **Authenticated APIs & RBAC**: Protected backend endpoints verify Firebase ID tokens on every request, and Firestore security rules enforce firm-staff roles, client-scoped data isolation, and payload validation.
- **GST Legal Disclaimer**: Reconciliation matching and AI GST Assistant explanations summarize imported books, portal returns, and arithmetic differences only. Matching an invoice in GSTR-2B does not automatically establish legal entitlement to Input Tax Credit under Sections 16 & 17 of the CGST Act, 2017; final statutory review rests with the Chartered Accountant.
