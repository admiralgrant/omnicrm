# THE CANVAS - Zoria Access CRM

**What this book is:** the living record of everything implemented on the platform. Features, gates, checklists, who sees what, and every iteration we have made. **Nothing is ever deleted here: anything changed or corrected gets a line across it (strikethrough) with the replacement written beside it.** Updated 2 Dec 2026.

---

## 1. What is LIVE right now (implemented and verified)

### Core CRM
- Customer Book with tags, status, company, phone, email, balances
- Customer Ledger: every naira traceable, opening balances, origin notes flagged when missing
- Sales Pipeline: dedicated section (lead → contacted → qualified → proposal_sent → negotiation → won/lost), open value header
- Pipeline interaction logging: Log button on every row (Date, Time, Type: Call/WhatsApp/Email/Meeting, Notes, Follow-up Date/Time)
- Clickable customer name in Pipeline opens the conversation history (interactions + inbox messages)
- Follow-ups with due dates, overdue in red, AI-drafted messages
- Lead scoring: Hot/Warm/Cold chips on every customer, summary strip
- Forecasting: open pipeline, 25% weighted forecast, won value, conversion %
- CSV import/export (contacts, invoices, ledger)

### Orders & Money
- Orders with catalog auto-pricing, approval chain, order-time stock guard
- Quick sale (Speak-to-CRM): typed or voice (Chrome/Android speech recognition)
- Premium invoices: VAT 7.5% optional, multi-currency with live FX, 1.5% fee at payment time
- Partial payments, receipts with proof images, payment links
- Wallet (virtual balance + ledger only, no funds held)
- Expenses with role-scoped visibility
- Customer invoice chaser: 4 escalating stages (due in 3 days, due today, 3 days overdue, 7 days overdue) with email reminders

### Inbox & Team
- Multi-channel inbox: WhatsApp, Instagram, Messenger, TikTok, Email
- Support desk: claim/release/assignee
- Team Chat: # General, department channels, DMs, mentions
- Broadcast: message templates with {{name}}, queue to all customers or tagged segment (delivery arms when WhatsApp Business is live)

### Inventory & Manufacturing
- Stock ledger with auto-deduction at delivery/payment
- Raw materials vs finished products with filter tabs and "raw" chips; the tab you are on drives the button: Products shows "+ Add product", Raw materials shows "+ Add raw material" and creates it typed correctly. Unit of measure dropdown on every item (liter, kg, drum, square meter, meter, cm, feet, bag, piece, etc.) shown beside the cost; inventory value cards show Stock value (cost), Stock value (price) and Raw material value (cost) at a glance
- Active low-stock alerts: fires the moment stock crosses below minimum, posts into the department Team Chat channel (# Inventory for raw materials, # Sales for finished goods), notifies department staff + owner, reminds every 3 hours until acknowledged or stock recovers
- Inventory Updates icon: daily 8am company-wide AI digest (separate from general bell)
- Production module (PAID ADD-ON): recipes (BOM), production runs, auto-planning from orders that exceed stock, completion deducts raw materials and adds finished goods. Recipe-complete gate: a run cannot be planned (and auto-planning is blocked with a notification naming the product) until the full recipe of raw materials and quantities exists

### AI (Zuri)
- Hero-page bot: answers, books demos, hands off to humans
- In-app agent: live data answers (debtors, unpaid, low stock), deep troubleshooting brain with real diagnostics, how-to index
- AI Activity Reports: one-click My Day Report (conversations, orders, payments; commission only in the owner account), Week/Month compilations, team activity table + AI team summary for supervisors
- Monday 8am owner weekly digest (in-app + email)
- AI department reports (daily/weekly/monthly/quarterly/biannual/year)

### Ads Studio (Grow + Scale)
- Campaign wizard: objective, budget, 10% fee engine, activate/pause
- Meta connection banner (live delivery unlocks with business verification)

### HR
- Staff onboarding with role explainers, payroll runs, salary advances, pension 8%/10%, HMO, leave, attendance, payslips, commissions (payroll)

### Storefront
- Public store page per org (/store/:org_id): product grid, checkout, instant invoice + payment link, "Open my store" in Settings

### Trust & Onboarding
- Mandatory email verification via Resend for all new signups
- Signup emails ledger: live sheet "Zoria Access - Signup Emails" + platform console view
- Onboarding guide cards for every section (what it does, what's required)
- Business profile checklist (see section 4)
- PWA installable, Capacitor wrapper scaffold for app stores (ng.zoriaaccess.crm)

### Platform console (super admin, a tab on the landing page)
- Every org listed with staff/contacts/invoices/fees earned
- Enter any org (2-hour impersonation, audit-logged), reset passwords
- Feature switches per org (Enable all / individual toggles), production add-on granting
- Demo link management, signup emails ledger, audit trail
- Conversion fees earned: all-time total KPI + per-org figure

### Brand
- Zoria Access CRM: deep evergreen #104030/#081C14, gold #D4AF37 accent, white Z mark
- "Zoria" pronounced Zoh-ree-ah (spelled "Zoriah" in voice cues)

---

## 2. Who sees what (tier matrix, live)

| | Basic ₦13,999 | Start ₦24,999 | Grow ₦39,999 | Scale ₦59,999 |
|---|---|---|---|---|
| First month | ₦5,999 | - | - | - |
| Staff | 1 | 3 | 10 | unlimited |
| Contacts | 100 | 500 | 5,000 | unlimited |
| Channels | none | WhatsApp | all 5 | all 5 |
| Dashboard, Customers | ✓ | ✓ | ✓ | ✓ |
| Products, Inventory, Invoices, Expenses, Profile | ✓ | ✓ | ✓ | ✓ |
| Books (cash book, bank sync, statements, snapshot) | ✓ | ✗ | ✗ | ✗ |
| Settings (owner + accountant seat) | ✓ | ✓ | ✓ | ✓ |
| Inbox, Orders, Follow-ups, Feedback, Reports, Pipeline, Mail, Sales | ✗ | ✓ | ✓ | ✓ |
| Wallet, Chat, Support | ✗ | ✗ | ✓ | ✓ |
| Ads Studio | ✗ | ✗ | ✓ | ✓ |
| HR, Accounts | ✗ | ✗ | ✗ | ✓ |
| Production | visible but locked | visible but locked | visible but locked | visible but locked |

- **Yearly billing saves 9%.**
- **Production is a paid add-on on EVERY tier:** visible in the sidebar for all, locked until the org requests it, pays the fee, and the super admin grants it in the platform console.
- **The owner account (Grant, org id 1) has everything unlocked** including production.
- **Super admin (platform console tab)** sees everything platform-wide, including conversion fees earned.

### Access rules
- Staff see only their department's sections (nothing outside their department)
- Basic tier does not see team chat; dashboard shortcuts were removed (see iteration log)
- Guests (demo links): read-only; demo links are created only by the super admin in the platform console
- Conversion fees earned: visible ONLY to the owner account (Settings → Billing) and the super admin (platform console)

---

## 3. What is blocked right now (external dependencies only)
- WhatsApp live delivery + Meta business verification
- Google Ads API approval (Ads Studio Phase B/C)
- TikTok verification (optional)
- Paystack live keys
- Resend domain verification (zoriaaccess.com/.ng)
- Play Store / App Store signing accounts
- Permanent domain + hosting (yearly plan shortlist ready)

---

## 4. Checklists (live)

### Business profile checklist (shown at first signup, ticks as you fill)
1. Upload your logo (shows on every invoice)
2. Company name (printed on invoices)
3. Email address (receipts and reminders)
4. Phone number (customers can reach you)
5. Business address (printed on invoices)
6. Bank name (where customers pay into)
7. Account number (printed on invoices)
Shown on the dashboard until complete (with Fill in buttons to Profile) and at the top of the Profile page. Verified: owner org 7/7 (card hidden), demo tiers show correct pending items.

### Workspace setup (dashboard, for new orgs)
Add your first customer → Add a product → Raise your first invoice → Upload your logo → Invite your team. Dismissable, each step deep-links.

### Email verification (all new signups)
Register → verification email from onboarding@resend.dev → click link → login unlocks. Existing accounts grandfathered. Verified end-to-end.

### Lead scoring weights
Phone +2, email +2, company +1, hot/urgent/vip tags +3, follow-up set +2, source +1, address +1. Hot ≥7, Warm 4-6, Cold <4.

---

## 5. Iteration log (what changed; superseded items carry a line across, never deleted)

- ~~OmniCRM~~ → **Zoria Access CRM** (rebrand, UK trademark conflict)
- ~~Logins @omnicrm.com~~ → @zoriaaccess.com
- ~~Pricing v0.1 (₦0 / ₦2,500 / ₦7,500 / ₦25,000)~~ → ~~v0.2 three-tier~~ → **final ladder: Basic ₦13,999 (₦5,999 first month) / Start ₦24,999 / Grow ₦39,999 / Scale ₦59,999, yearly -9%**
- ~~Pipeline widget on the dashboard~~ → dedicated Pipeline section (empty Pipeline section was a bug)
- ~~Dashboard shortcuts: Open Customer Book / Open Sales Pipeline / Open WhatsApp Inbox~~ → **removed** (tier leak: linked sections a tier had not paid for)
- ~~Bottom navigation bars~~ → everything through the hamburger menu
- ~~Inventory digests in the general bell~~ → dedicated Inventory Updates icon, company-wide
- ~~Low-stock shown passively on rows~~ → active escalating alert engine (department channels, staff notifications, 3-hour reminders, acknowledge)
- ~~Interaction logging only in the Customer Ledger~~ → also in the Pipeline, with staff attribution and clickable conversation history
- ~~No staff attribution on interaction logs~~ → activities.staff_id records who logged what
- ~~AI reports without commission rules~~ → commission appears ONLY in the owner account's reports; customer orgs see conversations, orders, payments
- ~~Conversion fees under Billing visible to every org~~ → owner account + super admin platform console only
- ~~Owner account limited by its tier~~ → owner org (id 1) unlocks every feature including production
- ~~Static FX~~ → live rates with 1.5% processing fee charged at payment time, never on the document
- ~~Production module hidden~~ → visible on all tiers, locked paid add-on, granted per org by super admin
- ~~Non-verified signups~~ → mandatory email verification (Resend) with signup emails sheet + console ledger
- ~~Zuri basic FAQ~~ → troubleshooting brain with live diagnostics and expanded knowledge
- ~~Guest demo links creatable by orgs~~ → super admin platform console only
- ~~Hosting plan monthly-only~~ → yearly hosting shortlist added (Hostinger prepay / QServers Lagos / Hetzner monthly)
- ~~My Day Report missing~~ → one-click AI day/week/month reports per staff + team summary for supervisors
- ~~Ads Studio "coming soon"~~ → Phase A wizard live (campaigns, budget, 10% fee, activate/pause)
- ~~Broadcast not present~~ → templates + queue live, delivery arms with WhatsApp
- ~~No storefront~~ → public store pages with instant payment links
- ~~No app wrapper plan~~ → Capacitor scaffold in repo (store signing pending)

---

## 6. Open build queue (what we still plan to build)
1. Escalating low-stock alert engine - BUILT ✓ (see section 1)
2. Ads Studio Phase A - BUILT ✓; Phase B-C (Google Ads, ROI matching, AI optimisation) - blocked on Google Ads API
3. Speak-to-CRM - BUILT ✓ (typed + voice quick sale)
4. Invoice chaser - BUILT ✓
5. Monday 8am owner digest - BUILT ✓ (in-app + email; WhatsApp when Meta live)
6. Ask-your-data - partially built (Zuri live data answers); deeper analytics pending
7. Lead scoring + forecasting - BUILT ✓
8. Broadcast with templates - BUILT ✓ (delivery arms with WhatsApp)
9. Mini storefront - BUILT ✓
10. Capacitor app wrappers - scaffolded; store signing external

---

## 7. Money and fees (platform revenue rules)
- FX conversion processing fee: 1.5% at payment time (never on invoice totals)
- Ads Studio fee: 10% of ad spend
- Production add-on: extra fee, granted manually per org after payment
- Paystack per-transaction: 1.5% + ₦100 (cap ₦2,000), taken from the payment
- Storefront sales commission, WhatsApp message bundles, partner/agency resale program (roadmap)
- The CRM never holds real customer funds: wallet is virtual balance + ledger only

## 8. Books system (Basic tier, 11 Dec)

- **Books = the Basic tier's bookkeeping spine** (user spec: "one transaction recorded once, reflected everywhere, showing statements and realtime business analysis"; seats = owner + one accountant; simple single-entry; bank sync = manual CSV matching).
- Tables: `transactions` (cash book: date, in/out, amount, category, description, party, account cash/bank/momo) + `bank_imports` (statement lines, status unmatched/matched/ignored, matched_tx_id).
- Endpoints: /books/transactions (GET/POST/DELETE), /books/categories, /books/bank-import (CSV), /books/bank-imports (GET, match, ignore), /books/snapshot, /books/statements?kind=pl|cashflow|receivables|payables|stock, /books/statements/export (CSV), /books/customer-statement/:contactId.
- Statements are live (computed on request, no caching). Revenue semantics: P&L revenue = contact_ledger credits with source='payment'; payables = SUM(expenses) (no paid flag on expenses); cash position = payments in + tx in - expenses - tx out (approximation, Zuri says so).
- Tier matrix: 'books' on Basic ONLY (start/grow/scale untouched per user). Gate mirrors the production add-on (org feature switch; org 1 always on). Accountant/Admin roles see Books.
- UI: sidebar Books (Cash book / Bank sync / Statements tabs), dashboard Business snapshot KPI row for books orgs.
- Commits: 8ed5c179 (db.js), ea74ccc5 (server.js), c92587db (App.jsx), 0621f999 (Icon.jsx), c59803a3 (vite.config.js preview proxy).

- **Basic tier gained Settings (11 Dec)**: the Basic feature list now includes settings so the owner can add their ONE accountant staff login (staff_cap 1 enforced). Reason: the approved Basic spec is owner + one accountant; without Settings the accountant seat was unreachable from the UI.
