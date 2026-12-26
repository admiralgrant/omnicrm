# Zoria Access CRM - The All-in-One Smart CRM for Every Business

**Product Blueprint v0.5** · AI-powered, affordable digitalization for nano, micro, small, medium and enterprise businesses · Prepared for Grant Ojijieme (Zoria Access Limited) · Updated 2 Dec 2026 (v0.4 → v0.5: activity reporting engine with one-click AI day/week/month reports, pipeline conversation history, profile checklist with ticking items, owner-account rule set, billing visibility scope, open-queue wave delivered)

---

## 1. The One-Liner

One affordable platform that gives every Nigerian business - from a one-person shop to a multi-branch enterprise - the same customer intelligence, sales power and operational automation that only large organizations can afford today, with AI doing the heavy lifting and WhatsApp as the front door.

## 2. The Problem (and Why Now)

Nigeria has ~39 million MSMEs (the engine of the economy), yet most run on paper, spreadsheets and WhatsApp chats. Customer data dies in phone memories; follow-ups are forgotten; nobody can say exactly what they sold last month.

Global CRMs are built for the top of the market: HubSpot starts at $15/seat/month and climbs to $75+; Salesforce is priced and configured for enterprises with admin teams. In naira terms, and in complexity terms, these are out of reach of a Lagos retailer or a Kano wholesaler.

Spreadsheets cannot keep up: Zapier's research found 68% of sales teams spend 3-10 hours every week on CRM administration, and 92% drop at least one qualified lead per month. Small businesses feel this pain most because they have no team to absorb it.

AI has changed the economics: tasks that used to need analysts - lead scoring, follow-up drafting, sales forecasting, report writing - can now be automated at near-zero marginal cost. Whoever brings that power down-market first wins the MSME segment.

## 3. Target Segments

| Segment | Who they are | Core need | Plan |
|---|---|---|---|
| Nano (1 person) | Side hustles, artisans, POS agents, freelancers | Track customers and debts; look professional | Basic |
| Micro (2-5 staff) | Shops, salons, bakeries, small service firms | Invoicing, inventory, follow-ups | Start |
| Small (6-50 staff) | Retailers, clinics, schools, agencies, FM firms | Pipeline, team targets, AI copilot, reports | Grow |
| Medium (50-200) | Manufacturers, distributors, property firms | Multi-branch, integrations, permissions | Scale |
| Enterprise | Corporates, franchises, institutions | Custom objects, SSO, SLA | Enterprise (roadmap) |

## 4. The Product - What Is LIVE Today (Built & Verified)

Every module is optional and tier-gated - a nano business uses 10% of the product and an enterprise uses 100%. Same codebase, same beautiful interface.

### 1. CRM Core
Contacts (Customer Book), deals in their own Pipeline section (stage board: lead → engaged → proposal → negotiation → won, with advance/move-back and open-value header), follow-ups with due dates AND times (overdue shown red), per-dept access control - staff only see what concerns them. CSV import of contacts (with opening-balance notes) and CSV export of contacts, invoices and the ledger.

### 2. Customer Ledger (traceability protocol)
Every naira on a customer's account has an append-only origin: `contact_ledger` rows (direction, amount, balance_after, source, source_ref, note, created_by). The balance is ALWAYS derived from the ledger through a single write path - invoices and orders auto-debit, every payment path auto-credits, manual balances require an origin note (missing notes are flagged with an inline fix). Partial payments: reps record, accounts verifies (confirm/reject), progress bar per invoice.

### 3. Sales & Outreach
Follow-up engine with Zuri-drafted nudges (human approves before send), order flow with pricing authority (rep proposes → leadership approves → accounts raises the invoice at the approved number), commission tracking, sales-rep invoice visibility rules (own customers, after delivery; leads see all).

### 4. Unified Multi-Channel Inbox + Support Desk (flagship)
WhatsApp, Instagram DMs, Facebook Messenger, TikTok DMs and Email in ONE inbox. One thread per customer, unread badges per channel, per-channel connect screens, inbound webhooks staged for Meta/TikTok (live once business verification lands). Multi-agent support: claim/release with collision protection, assignee visibility ("with Funmi"), auto-claim on reply, bulk read, 6-second polling.

### 5. Ops / Digitalization
- **Invoicing**: catalog-driven items with live line totals, optional VAT (7.5%), premium PDF invoices (brand header, logo, BILL TO card, banded items, HOW TO PAY bank block, "Powered by Zoria Access CRM"), payment links, receivables, payment receipts with images, idempotent mark-paid and webhook guards.
- **Multi-currency**: USD/EUR/GBP invoices convert at live FX at creation; books stay naira; the 1.5% FX processing fee applies ONLY at payment time, never on the document.
- **Orders**: sales orders with delivery confirmation and auto-invoice on approval.
- **Inventory**: stock in/out ledger as single source of truth, auto-deduction at delivery or payment (double-fire guarded), daily AI digest at 8am Lagos under a dedicated "Inventory Updates" icon visible company-wide. **Raw materials (v0.4):** every item is typed Finished or Raw Material (filter tabs in Inventory, "raw" chips), each with its own minimum level; **active low-stock alerts** fire the moment stock crosses below the minimum (bell notification, LOW chips on rows and in the order form); **order-time stock guard** blocks raising an order above what's on hand ("Only X in stock"), unless Production is active, in which case the shortage auto-plans a production run.
- **Production module (v0.4, paid add-on):** recipes (bill of materials per finished product), production runs (planned → in progress → done), auto-planning from orders that exceed stock, completing a run deducts raw materials and adds finished goods. The module is VISIBLE to all tiers but BLOCKED by default; the super admin grants it per org in the platform console after the org pays the add-on fee.
- **AI Activity Reporting (v0.5)**: staff-attributed interaction logs; one-click "My Day Report" per staff (conversations with customer names, orders raised, payments received; commission appears only in the owner account); week/month AI compilations; team activity table + AI team summary for supervisors, owners and HR; clickable customer names in the Pipeline open the full conversation history.
- **Business profile checklist (v0.5)**: at first signup every org sees logo, company name, email, phone, address, bank name, account number with items ticking off as they save; profile saves refresh the ticks instantly.
- **Owner and billing rules (v0.5)**: the owner account (Grant) has every feature unlocked including Production; conversion fees earned are visible only to the owner account and the super admin platform console; dashboard shortcuts removed (no section access outside the paid sidebar).
- **Expenses**: categorized, date-range reports (12-month cap), role-scoped visibility.
- **Wallet**: virtual balance + full transaction ledger (licensing-safe: real money moves via Paystack/Flutterwave).

### 6. HR Suite
Staff onboarding (role explainers on first login), payroll runs, salary advances, pension (8% staff / 10% employer), HMO plans, leave, attendance clock-in/out, payslips, department assignment.

### 7. Team Chat (internal Slack-style)
# General + one private channel per department, direct messages, @mentions with department tags; server-enforced access (403 on read and post); CEO as pseudo-contact for DMs; Basic tier does NOT see Team Chat.

### 8. Zuri AI (the CRM's assistant)
- **Hero-page chat widget**: instant pricing/feature/demo answers, quick chips, lead capture, human handoff bridge (visitor becomes a real inbox thread; staff replies flow back into the visitor's chat).
- **In-app agent (v3, rules-first + LLM)**: every logged-in user can ask Zuri about their data (who owes, unpaid invoices, low stock, follow-ups, wallet), how-to questions, and plan limits; escalation routes to the owner's inbound desk; every Q&A is audit-logged; the owner gets a live Zuri activity feed.
- **Drafts & digests**: follow-up drafts, WhatsApp reply drafts, AI activity reports, inventory digests.
- LLM live via DeepSeek (server-only key) with rules-first fast path (7-16ms on matched intents) and per-session rate guard.

### 9. Email Verification & Inbound Desk (live)
- **Mandatory email verification** for every signup (hero or registration): verification link emailed via Resend (SMTP fallback wired), verified-branded page, resend flow, unverified logins blocked; existing accounts grandfathered.
- **Inbound desk**: the owner sees every signup instantly with verified/pending status, the accounts sheet syncs in real time, and a separate "Signup Emails" live sheet records every signup/verified/resend event.
- **Super admin** gets a Signup emails card (counters, per-email events, sheet-sync status). Owner sees the feed; orgs see neither.

### 10. Onboarding & Guided Experience
Owner workspace checklist (tier-aware, deep-links into forms), staff role explainers, and section-by-section onboarding guides for EVERY account and EVERY section (16 sections, each stating what the section does and the required info/data/uploads), per-user dismissal. PWA "add to home screen" nudge. Coached empty states and status-filter tabs on every list.

### 11. Insights
Dashboards with KPIs (auto-refresh on landing), sales/cash/conversion reports, per-department AI activity reports, notification bell with deep links.

### 12. Platform Console (super admin)
Dedicated super-admin login: all organizations, one-click impersonation with "Return to Platform" banner, password resets, per-org granular feature toggles, demo-link management (platform-only, zero traces in org apps), full audit trail, platform KPIs, signup-emails ledger. Super admin is superior to everything; the owner runs the inbound desk; orgs see only themselves.

### 13. Experience & Brand
"Zoria Access CRM" brand (evergreen + gold mark, two-tone wordmark), dark mode (semantic tokens), mobile hamburger-drawer navigation, time-aware greeting, premium landing page with tiered pricing (users per tier stated), guest demo mode (read-only), live accounts sheet + signup-emails sheet in Drive, PWA installable.

## 5. Pricing (Final Tier Ladder - Live)

Monthly + yearly (billed yearly = monthly × 12 × 0.91, 9% discount). From ₦13,999/month; Basic first month ₦5,999.

| Tier | Monthly | Yearly | Users | Contacts | Inbox channels | Includes |
|---|---|---|---|---|---|---|
| Basic | ₦13,999 | ₦152,869/yr | 1 | 100 | none | Customers, products & stock, invoicing, expenses, profile |
| Start | ₦24,999 | ₦272,989/yr | 3 | 500 | WhatsApp | Everything in Basic + full CRM & pipeline, WhatsApp inbox, follow-ups, team chat, community support |
| Grow | ₦39,999 | ₦436,789/yr | 10 | 5,000 | all 5 | Everything in Start + Instagram/Messenger/TikTok/Email inbox, Zuri AI, inventory, wallet, reports |
| Scale | ₦59,999 | ₦655,189/yr | unlimited | unlimited | all 5 | Everything in Grow + HR & payroll suite, Ads Studio, priority support |

Enforced in-app: tier limits block contacts/staff beyond the cap with an upgrade message; non-included channels return 403 with the upgrade path; tier demo orgs (basic/start/grow/scale) are permanent test fixtures.

*Superseded: v0.1 pricing (₦0/₦2,500/₦7,500/₦25,000) and v0.2's 3-tier ladder are retired.*

Monetization extras: 1.5% FX processing fee at payment time, storefront sales commission, WhatsApp API message bundles, Ads Studio fee (% of ad spend, default 10%), **Production module add-on (extra fee, granted per org by the super admin)**, partner/agency resale program.

## 6. The AI Layer - Where "Smart" Lives

Live today: rules-first + LLM (DeepSeek) follow-up engine, WhatsApp reply drafts, activity reports, inventory digests, Zuri hero bot + handoff, Zuri in-app agent with data lookups, tier diagnostics and escalation.

Roadmap: Speak-to-CRM (voice/typed sale entry), lead scoring, forecasting, ask-your-data in plain language, invoice chaser (escalating reminders), Monday 8am WhatsApp owner's digest.

## 7. Positioning vs the Giants

We do not fight on features with the giants - we fight on access. The 39m MSMEs that can't afford or understand them are the market.

- WhatsApp-native: yes (giants: partial or no)
- AI for nano-users: Basic tier gets the copilot too (giants: enterprise only)
- Naira-native pricing: yes (giants: dollar)
- Zero-training: chat-first, 3 clicks to anything, guided onboarding in every section

## 8. UX Principles - "Super Intuitive" Is a Feature

- Chat-first: the core interface looks like WhatsApp - the only interface the market already knows.
- Three-click rule: any task reachable in ≤3 taps.
- Mobile-first PWA: works on a budget Android phone on 3G.
- Zero jargon: "Customer Book", "Money In/Out", "Who to Call Today".
- One beautiful design system; dark mode for low-light shops.
- Guided first run: every account gets onboarding direction for every section, with the required info stated up front.

## 9. Technology & Build Approach

- **Live implementation:** React (Vite PWA) frontend · Node.js (Fastify) API · SQLite (single-file, per-tenant data) · JWT auth with department claims · bcrypt passwords · Cloudflare tunnel for public demo · Resend email API (SMTP fallback) for verification and sends · DeepSeek LLM (server-only key) · Google Sheets live sync (accounts + signup emails) · Git-tracked monorepo, every milestone committed.
- **Production target:** PostgreSQL with multi-tenant isolation + per-tenant encryption keys; Capacitor wrappers for app stores; permanent domain (zoriaaccess.ng / .com).
- **AI:** LLM APIs (DeepSeek/Groq cost floor, GPT-4o-mini balance, Gemini Flash multilingual) via a server-only key - never in the browser; strict guardrails; AI never sends without human approval; per-org daily caps and full AI audit trail.
- **Payments:** Paystack/Flutterwave for in-app invoice collection (demo-pay fallback live today).
- **WhatsApp:** Cloud API endpoints staged; BSP (360dialog-style) for broadcast at launch.

## 10. Go-to-Market & Roadmap

- **DONE:** CRM core, pipeline, customer ledger + partial payments, multi-channel inbox, support desk, invoicing (premium PDF, VAT, multi-currency), orders, inventory + raw materials + active low-stock alerts + order-time stock guard, production module (paid add-on, super-admin gated), wallet, expenses, HR, team chat, Zuri hero bot + handoff + in-app agent, email verification (Resend) + inbound desk + signup emails sheet, onboarding guides, CSV import/export, platform console + demo links, tier system (final ladder), dark mode, rebrand to Zoria Access CRM, accounts sheet real-time sync.
- **M4 (Ads Studio Phase A):** campaign wizard, budget + % fee engine, Meta Ads connect, basic analytics, Paystack billing.
- **M5 (Phase B-C):** Google Ads, ROI matching to CRM sales, WhatsApp ad reports, AI optimisation, iOS/Android wrappers.
- **Also ahead:** Speak-to-CRM, broadcast with templates, mini storefront, lead scoring, forecasting, ask-your-data, permanent domain + Resend domain verification, business verification for live Meta/TikTok channels, Paystack live keys.

## 11. Risks & Mitigations

- Adoption fear → free trial, WhatsApp-native UX, agent-assisted onboarding in local languages.
- WhatsApp API cost per message → bundle pricing; SMS/USSD fallback for critical alerts.
- Data/privacy → local hosting option, transparent data policy, no data selling.
- Competition (Zoho, Bitrix, local startups) → out-price, out-UX, out-distribute through agent/reseller networks and business communities.
- AI hallucination in customer-facing messages → human-approval gate on ALL outgoing messages; no exceptions.
- Email deliverability → Resend domain verification (zoriaaccess domain) before mass sends; verification links already use the public base URL.
- Real PII in demo seed → anonymized; further PII-gating before LLM goes live on real data.

## 12. Immediate Next Steps

- Verify zoriaaccess.ng / .com in Resend so verification emails reach ALL signups (today: account-owner email only).
- Business verification for Meta + TikTok so live messages flow into the unified inbox.
- Paystack secret key for real in-app payments (demo-pay live today).
- Permanent domain + Capacitor app wrappers.
- Sign the first 20 design-partner businesses from Bescon and church networks.
- Record 3-5 minute demo videos of each flagship workflow (the productized-agent playbook).

*Sources informing the blueprint: sage.com CRM (Nigeria), zoho.com/crm, hubspot.com/products/crm, zapier.com CRM research, salesforce.com/crm, respond.io (inbox + pricing benchmark).*

## Books on Basic (v0.6 direction, built 11 Dec)

- Basic tier = the record-keeping spine of a Nigerian small business: cash book, expense ledger, inventory, debtors/payables, bank and mobile-money statement sync (CSV import + matching), live statements (P&L, cash flow, receivables aging, payables, stock value, customer statements) and a realtime Business snapshot on the dashboard.
- Access: owner + one accountant login (accountant/admin staff roles see Books). Simple single-entry, accountant-ready records (not a tax-filing engine).
- Start/Grow/Scale unchanged (user order). Pricing ladder unchanged.
