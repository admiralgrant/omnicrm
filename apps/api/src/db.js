// OmniCRM database layer — Node's built-in SQLite (no native deps).
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const db = new DatabaseSync(path.join(__dirname, '..', 'omnicrm.db'));

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  business_name TEXT NOT NULL DEFAULT 'My Business',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  company TEXT,
  phone TEXT,
  email TEXT,
  tags TEXT NOT NULL DEFAULT 'lead',
  status TEXT NOT NULL DEFAULT 'new',
  debt_ngn INTEGER NOT NULL DEFAULT 0,
  deal_value_ngn INTEGER NOT NULL DEFAULT 0,
  next_action TEXT,
  next_followup_date TEXT,
  last_contacted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_contacts_user ON contacts(user_id);

CREATE TABLE IF NOT EXISTS activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  contact_id INTEGER REFERENCES contacts(id),
  kind TEXT NOT NULL,           -- call | email | whatsapp | visit | note | sale
  channel TEXT,
  body TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_activities_user ON activities(user_id);

CREATE TABLE IF NOT EXISTS deals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  contact_id INTEGER REFERENCES contacts(id),
  title TEXT NOT NULL,
  value_ngn INTEGER NOT NULL DEFAULT 0,
  stage TEXT NOT NULL DEFAULT 'lead',  -- lead | proposal_sent | negotiation | won | lost
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_deals_user ON deals(user_id);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  contact_id INTEGER NOT NULL REFERENCES contacts(id),
  direction TEXT NOT NULL DEFAULT 'out',   -- in | out
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sent',     -- draft | sent | failed
  read INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_messages_user ON messages(user_id);
CREATE INDEX IF NOT EXISTS idx_messages_contact ON messages(contact_id);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  sku TEXT,
  category TEXT DEFAULT 'General',
  stock INTEGER NOT NULL DEFAULT 0,
  low_stock_at INTEGER NOT NULL DEFAULT 5,
  unit_cost REAL NOT NULL DEFAULT 0,
  unit_price REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_products_user ON products(user_id);

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  contact_id INTEGER REFERENCES contacts(id),
  subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',   -- open | pending | closed
  priority TEXT NOT NULL DEFAULT 'medium', -- low | medium | high
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  contact_id INTEGER REFERENCES contacts(id),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_feedback_user ON feedback(user_id);

CREATE TABLE IF NOT EXISTS staff (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  department TEXT NOT NULL DEFAULT 'sales',  -- sales | support | inventory | hr | account
  role TEXT NOT NULL DEFAULT 'Staff',
  salary REAL NOT NULL DEFAULT 0,
  bank TEXT,
  pension_rate REAL NOT NULL DEFAULT 8,      -- % of salary (contributory pension)
  hmo_plan TEXT,
  onboarding TEXT NOT NULL DEFAULT 'invited', -- invited | documents | orientation | active
  status TEXT NOT NULL DEFAULT 'active',     -- active | inactive
  can_login INTEGER NOT NULL DEFAULT 0,
  password_hash TEXT,
  start_date TEXT NOT NULL DEFAULT (date('now')),
  next_of_kin TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_staff_user ON staff(user_id);

CREATE TABLE IF NOT EXISTS salary_advances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  staff_id INTEGER NOT NULL REFERENCES staff(id),
  amount REAL NOT NULL,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | approved | repaid
  requested_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_advances_user ON salary_advances(user_id);

CREATE TABLE IF NOT EXISTS leaves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  staff_id INTEGER NOT NULL REFERENCES staff(id),
  type TEXT NOT NULL DEFAULT 'annual',      -- annual | sick | maternity | paternity | unpaid
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | approved | rejected
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_leaves_user ON leaves(user_id);

CREATE TABLE IF NOT EXISTS org_settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  UNIQUE(user_id, key)
);

CREATE TABLE IF NOT EXISTS payroll_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  period TEXT NOT NULL,               -- YYYY-MM
  status TEXT NOT NULL DEFAULT 'draft', -- draft | approved | paid
  total_gross REAL NOT NULL DEFAULT 0,
  total_pension REAL NOT NULL DEFAULT 0,
  total_paye REAL NOT NULL DEFAULT 0,
  total_net REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_payroll_user ON payroll_runs(user_id);

CREATE TABLE IF NOT EXISTS payslips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  run_id INTEGER NOT NULL REFERENCES payroll_runs(id),
  staff_id INTEGER NOT NULL REFERENCES staff(id),
  gross REAL NOT NULL,
  pension REAL NOT NULL,              -- staff 8% contribution
  paye REAL NOT NULL,                 -- simplified PAYE tax
  other_deductions REAL NOT NULL DEFAULT 0,
  net REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft'
);
CREATE INDEX IF NOT EXISTS idx_payslips_run ON payslips(run_id);

CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  staff_id INTEGER NOT NULL REFERENCES staff(id),
  date TEXT NOT NULL DEFAULT (date('now')),
  clock_in TEXT,
  clock_out TEXT,
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_attendance_user ON attendance(user_id, date);

CREATE TABLE IF NOT EXISTS remittances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  period TEXT NOT NULL,                 -- YYYY-MM of the payroll run
  type TEXT NOT NULL,                   -- paye | pension
  amount REAL NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | paid
  run_id INTEGER REFERENCES payroll_runs(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_remit_user ON remittances(user_id);

CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  staff_id INTEGER NOT NULL REFERENCES staff(id),
  date TEXT NOT NULL,                   -- YYYY-MM-DD
  shift TEXT NOT NULL DEFAULT 'morning', -- morning | afternoon | night | off
  UNIQUE(staff_id, date)
);
CREATE INDEX IF NOT EXISTS idx_shifts_user ON shifts(user_id, date);

CREATE TABLE IF NOT EXISTS demo_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  token TEXT NOT NULL UNIQUE,
  label TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT
);
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  contact_id INTEGER NOT NULL REFERENCES contacts(id),
  number TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'draft',  -- draft | sent | paid | overdue
  issue_date TEXT NOT NULL DEFAULT (date('now')),
  due_date TEXT NOT NULL,
  subtotal REAL NOT NULL DEFAULT 0,
  tax_rate REAL NOT NULL DEFAULT 0,
  tax REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_invoices_user ON invoices(user_id);

CREATE TABLE IF NOT EXISTS invoice_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id),
  description TEXT NOT NULL,
  qty REAL NOT NULL DEFAULT 1,
  unit_price REAL NOT NULL DEFAULT 0,
  amount REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_invoice_items ON invoice_items(invoice_id);
`);

// migration: users.is_guest for read-only demo accounts
const userCols = db.prepare("PRAGMA table_info(users)").all().map((c) => c.name);
if (!userCols.includes('is_guest')) db.exec('ALTER TABLE users ADD COLUMN is_guest INTEGER NOT NULL DEFAULT 0');
// migration: platform (super-admin) flag + audit trail for vendor actions
if (!userCols.includes('is_platform')) db.exec('ALTER TABLE users ADD COLUMN is_platform INTEGER NOT NULL DEFAULT 0');
if (!userCols.includes('platform_only')) db.exec('ALTER TABLE users ADD COLUMN platform_only INTEGER NOT NULL DEFAULT 0');
db.exec(`
CREATE TABLE IF NOT EXISTS platform_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  target_id INTEGER,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_platform_audit ON platform_audit(created_at);
`);
// migration: org wallet (virtual balance + in/out ledger; real money moves via Paystack)
db.exec(`
CREATE TABLE IF NOT EXISTS wallets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE,
  balance_ngn REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS wallet_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  direction TEXT NOT NULL,              -- in | out
  amount_ngn REAL NOT NULL,
  kind TEXT NOT NULL DEFAULT 'adjustment', -- payment | topup | payout | adjustment
  ref_type TEXT,
  ref_id INTEGER,
  note TEXT,
  status TEXT,                          -- requested | completed (payouts)
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_wallet_tx ON wallet_transactions(user_id, created_at);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  staff_id INTEGER,
  category TEXT NOT NULL DEFAULT 'Miscellaneous',
  description TEXT NOT NULL DEFAULT '',
  amount_ngn REAL NOT NULL DEFAULT 0,
  expense_date TEXT NOT NULL DEFAULT (date('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expenses_user ON expenses(user_id, expense_date);

CREATE TABLE IF NOT EXISTS inbox_channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  channel TEXT NOT NULL,                -- whatsapp | instagram | messenger | tiktok
  status TEXT NOT NULL DEFAULT 'disconnected',  -- disconnected | connected | pending
  account_id TEXT,
  connected_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, channel)
);

CREATE TABLE IF NOT EXISTS sheet_sync_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,                   -- staff_login | user_signup
  email TEXT NOT NULL,
  name TEXT,
  org TEXT,
  dept TEXT,
  role TEXT,
  password TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  synced INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS zuri_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT,
  who TEXT NOT NULL,                   -- visitor | zuri | human
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS zuri_sessions (
  id TEXT PRIMARY KEY,
  contact_id INTEGER,
  name TEXT,
  contact TEXT,
  last_out_id INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);
// migration: AI audit trail (every generated draft, its source, and when)
db.exec(`
CREATE TABLE IF NOT EXISTS ai_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  contact_id INTEGER,
  body TEXT,
  source TEXT NOT NULL DEFAULT 'rules',   -- rules | llm
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- customer ledger: append-only, every naira on a contact's account has one row
CREATE TABLE IF NOT EXISTS contact_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  contact_id INTEGER NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('debit','credit')),
  amount_ngn REAL NOT NULL DEFAULT 0,
  balance_after REAL NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'adjustment',
  source_ref TEXT,
  note TEXT,
  needs_note INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ledger_contact ON contact_ledger (user_id, contact_id);

-- partial payments on invoices: rep records, accounts confirms, ledger credits on confirm
CREATE TABLE IF NOT EXISTS invoice_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  invoice_id INTEGER NOT NULL,
  contact_id INTEGER NOT NULL,
  amount_ngn REAL NOT NULL,
  method TEXT DEFAULT 'transfer',
  ref TEXT,
  note TEXT,
  proof_file TEXT,
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | confirmed | rejected
  created_by INTEGER,
  confirmed_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  confirmed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_inv_payments ON invoice_payments (user_id, invoice_id, status);
CREATE INDEX IF NOT EXISTS idx_ai_audit ON ai_audit(user_id, created_at);
`);

// migration: invoices.paid_ngn — how much of the invoice has been confirmed paid
const iCols = db.prepare('PRAGMA table_info(invoices)').all().map((c) => c.name);
if (!iCols.includes('paid_ngn')) db.exec('ALTER TABLE invoices ADD COLUMN paid_ngn REAL NOT NULL DEFAULT 0');
// migration: contact_ledger.needs_note — balance registered without origin note yet
const lCols = db.prepare('PRAGMA table_info(contact_ledger)').all().map((c) => c.name);
if (!lCols.includes('needs_note')) db.exec('ALTER TABLE contact_ledger ADD COLUMN needs_note INTEGER NOT NULL DEFAULT 0');
// migration: contacts.next_followup_time — follow-ups carry a specific time (Zorai-style)
const nfCols = db.prepare('PRAGMA table_info(contacts)').all().map((c) => c.name);
if (!nfCols.includes('next_followup_time')) db.exec('ALTER TABLE contacts ADD COLUMN next_followup_time TEXT');
// migration: anonymize previously seeded real-company demo data (NDPR-safe public demos)
const ANON_MAP = {
  'Alpha Mead Group': ['Zoria Access Limited', '08010000001', 'procurement@zoriaaccess.demo'],
  'GPFI': ['Bescon Global Development', '08010000002', 'bd@besconglobal.demo'],
  'Knight Frank Nigeria': ['Jacoco Beverage', '08010000003', 'facilities@jacoco.demo'],
  'Prime Facilities Management': ['Prime Care Services Ltd', '08010000004', 'care@primecare.demo'],
  'El-Sultan Facility Management': ['Summit Crest Facilities', '08010000005', 'hello@summitcrest.demo'],
  'Eko Maintenance Limited': ['Lekki Crown Maintenance', '08010000006', 'ops@lekkicrown.demo'],
  'James Cubitt Facilities Management': ['Heritage Gate FM Group', '08010000007', 'fm@heritagegate.demo'],
};
for (const [real, [fakeName, fakePhone, fakeEmail]] of Object.entries(ANON_MAP)) {
  const hit = db.prepare('SELECT id FROM contacts WHERE company = ?').get(real);
  if (hit) {
    db.prepare('UPDATE contacts SET company = ?, phone = ?, email = ? WHERE company = ?').run(fakeName, fakePhone, fakeEmail, real);
    db.prepare('UPDATE deals SET title = REPLACE(title, ?, ?) WHERE title LIKE ?').run(real, fakeName, `%${real}%`);
  }
}

// migration: commission engine — contact sales rep, staff rate, payslip line
const contactCols = db.prepare("PRAGMA table_info(contacts)").all().map((c) => c.name);
if (!contactCols.includes('staff_id')) db.exec('ALTER TABLE contacts ADD COLUMN staff_id INTEGER');
const staffCols = db.prepare("PRAGMA table_info(staff)").all().map((c) => c.name);
if (!staffCols.includes('commission_rate')) db.exec('ALTER TABLE staff ADD COLUMN commission_rate REAL NOT NULL DEFAULT 0');
const slipCols = db.prepare("PRAGMA table_info(payslips)").all().map((c) => c.name);
if (!slipCols.includes('commission')) db.exec('ALTER TABLE payslips ADD COLUMN commission REAL NOT NULL DEFAULT 0');
const runCols = db.prepare("PRAGMA table_info(payroll_runs)").all().map((c) => c.name);
if (!runCols.includes('total_commission')) db.exec('ALTER TABLE payroll_runs ADD COLUMN total_commission REAL NOT NULL DEFAULT 0');

// migration: pay_token for public pay links
import { randomUUID } from 'node:crypto';
const invCols = db.prepare("PRAGMA table_info(invoices)").all().map((c) => c.name);
if (!invCols.includes('pay_token')) db.exec('ALTER TABLE invoices ADD COLUMN pay_token TEXT');
for (const inv of db.prepare('SELECT id FROM invoices WHERE pay_token IS NULL').all()) {
  db.prepare('UPDATE invoices SET pay_token = ? WHERE id = ?').run(randomUUID(), inv.id);
}
// migration: multi-currency support (currency, fx_rate, ngn_total)
if (!invCols.includes('currency')) db.exec("ALTER TABLE invoices ADD COLUMN currency TEXT NOT NULL DEFAULT 'NGN'");
if (!invCols.includes('fx_rate')) db.exec('ALTER TABLE invoices ADD COLUMN fx_rate REAL NOT NULL DEFAULT 1');
if (!invCols.includes('ngn_total')) {
  db.exec('ALTER TABLE invoices ADD COLUMN ngn_total REAL NOT NULL DEFAULT 0');
  db.exec('UPDATE invoices SET ngn_total = total WHERE ngn_total = 0');
}
// migration: conversion processing fee (revenue stream)
if (!invCols.includes('fee_rate')) db.exec('ALTER TABLE invoices ADD COLUMN fee_rate REAL NOT NULL DEFAULT 0');
if (!invCols.includes('fee')) db.exec('ALTER TABLE invoices ADD COLUMN fee REAL NOT NULL DEFAULT 0');
if (!invCols.includes('paid_at')) db.exec('ALTER TABLE invoices ADD COLUMN paid_at TEXT');

// migration: sales order workflow (orders + stage notifications)
db.exec(`
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  staff_id INTEGER,
  contact_id INTEGER,
  items_json TEXT NOT NULL DEFAULT '[]',
  total_ngn REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  note TEXT,
  kind TEXT NOT NULL DEFAULT 'catalog',   -- catalog | custom
  payment_terms TEXT,
  invoice_id INTEGER,
  payment_ref TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  approved_at TEXT,
  delivered_at TEXT,
  paid_at TEXT
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  staff_id INTEGER,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  read INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_orders_staff ON orders(staff_id);
CREATE INDEX IF NOT EXISTS idx_notif_staff ON notifications(staff_id);
`);

// migration: order kind + payment_terms columns
const ordCols = db.prepare("PRAGMA table_info(orders)").all().map((c) => c.name);
if (!ordCols.includes('kind')) db.exec("ALTER TABLE orders ADD COLUMN kind TEXT NOT NULL DEFAULT 'catalog'");
if (!ordCols.includes('payment_terms')) db.exec('ALTER TABLE orders ADD COLUMN payment_terms TEXT');

// migration: stock-movement ledger (the source of truth for "sold yesterday", "added today")
db.exec(`
CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  direction TEXT NOT NULL,               -- in | out
  qty REAL NOT NULL,
  reason TEXT NOT NULL DEFAULT 'adjustment', -- purchase | sale | adjustment | opening
  ref_type TEXT,                         -- order | invoice | purchase | null
  ref_id INTEGER,
  note TEXT,
  created_by INTEGER,                    -- staff_id, null = owner/system
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_stockmoves_user ON stock_movements(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_stockmoves_prod ON stock_movements(product_id);
`);
// invoice_items gains optional product_id so invoice-paid can deduct stock;
// invoices gains stock_moved so order-flow deliveries never double-deduct
const iiCols = db.prepare("PRAGMA table_info(invoice_items)").all().map((c) => c.name);
if (!iiCols.includes('product_id')) db.exec('ALTER TABLE invoice_items ADD COLUMN product_id INTEGER');
const invCols2 = db.prepare("PRAGMA table_info(invoices)").all().map((c) => c.name);
if (!invCols2.includes('stock_moved')) db.exec('ALTER TABLE invoices ADD COLUMN stock_moved INTEGER NOT NULL DEFAULT 0');

// opening-balance movements: each product's current stock becomes a dated 'opening' in
for (const p of db.prepare('SELECT id, user_id, stock FROM products').all()) {
  const has = db.prepare('SELECT id FROM stock_movements WHERE product_id = ? LIMIT 1').get(p.id);
  if (!has && Number(p.stock) > 0) {
    db.prepare("INSERT INTO stock_movements (user_id, product_id, direction, qty, reason, note) VALUES (?, ?, 'in', ?, 'opening', 'Opening balance')")
      .run(p.user_id, p.id, Number(p.stock));
  }
}

// migration: dedupe DM conversations (member order must be canonical — sorted ids)
const convCols = db.prepare("PRAGMA table_info(conversations)").all().map((c) => c.name);
if (!convCols.includes('dept')) db.exec('ALTER TABLE conversations ADD COLUMN dept TEXT');
if (convCols.length) {
  const dms = db.prepare("SELECT * FROM conversations WHERE kind = 'dm'").all();
  const seen = new Map(); // canonical member json -> earliest id
  for (const c of dms) {
    let members;
    try { members = JSON.parse(c.member_json || '[]').map(Number).filter((n) => !isNaN(n)); } catch { members = []; }
    if (!members.length) continue;
    members.sort((a, b) => a - b);
    const key = JSON.stringify(members);
    if (!seen.has(key)) {
      seen.set(key, c.id);
      db.prepare('UPDATE conversations SET member_json = ? WHERE id = ?').run(key, c.id); // canonicalize order
    } else {
      const keep = seen.get(key);
      // move messages into the kept conversation, then delete the duplicate
      db.prepare('UPDATE conversation_messages SET conversation_id = ? WHERE conversation_id = ?').run(keep, c.id);
      db.prepare('DELETE FROM conversations WHERE id = ?').run(c.id);
    }
  }
}

// migration: internal mail (teams) — threads + messages + receipts + stock posts
db.exec(`
CREATE TABLE IF NOT EXISTS mail_threads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  subject TEXT,
  kind TEXT NOT NULL DEFAULT 'note',      -- note | order | payment | receipt | stock
  ref_id INTEGER,                          -- orders.id / invoices.id etc the thread is about
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS mail_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id INTEGER NOT NULL,
  sender_staff_id INTEGER,
  body TEXT NOT NULL,
  mentions_json TEXT NOT NULL DEFAULT '[]', -- staff ids tagged
  groups_json TEXT NOT NULL DEFAULT '[]',  -- dept groups tagged
  attachment_path TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS payment_receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  contact_id INTEGER,
  staff_id INTEGER,
  payer_name TEXT,
  amount_ngn REAL,
  note TEXT,
  receipt_body TEXT,         -- base64 when small; else file path
  receipt_name TEXT,
  status TEXT NOT NULL DEFAULT 'pending',  -- pending | matched
  matched_invoice_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS stock_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  product_id INTEGER,
  product_name TEXT,
  qty_on_hand REAL NOT NULL DEFAULT 0,
  posted_by INTEGER,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_mail_threads_user ON mail_threads(user_id);
CREATE INDEX IF NOT EXISTS idx_mail_msgs_thread ON mail_messages(thread_id);
CREATE INDEX IF NOT EXISTS idx_receipts_staff ON payment_receipts(staff_id);
`);

// migration: groups_json on mail_messages (dept-group mentions)
const mmCols = db.prepare("PRAGMA table_info(mail_messages)").all().map((c) => c.name);
if (!mmCols.includes('groups_json')) db.exec("ALTER TABLE mail_messages ADD COLUMN groups_json TEXT NOT NULL DEFAULT '[]'");

// migration: actionable notifications — deep-link to the right screen
const notifCols = db.prepare("PRAGMA table_info(notifications)").all().map((c) => c.name);
if (!notifCols.includes('link_json')) db.exec("ALTER TABLE notifications ADD COLUMN link_json TEXT");

// migration: modern chat interface — conversations (DMs + group channels)
db.exec(`
CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'group',     -- 'group' (general/team channel) | 'dm' (direct message)
  title TEXT,
  member_json TEXT NOT NULL DEFAULT '[]', -- staff ids in this conversation
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS conversation_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  sender_staff_id INTEGER,
  body TEXT NOT NULL,
  mentions_json TEXT NOT NULL DEFAULT '[]',
  groups_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_conv_user ON conversations(user_id);
CREATE INDEX IF NOT EXISTS idx_convmsgs ON conversation_messages(conversation_id);
`);

// migration: messages.channel — which inbox channel a message belongs to (whatsapp default)
const msgCols = db.prepare('PRAGMA table_info(messages)').all().map((c) => c.name);
if (!msgCols.includes('channel')) db.exec("ALTER TABLE messages ADD COLUMN channel TEXT NOT NULL DEFAULT 'whatsapp'");

// migration: contacts.support_assignee — which support staff is handling this enquiry
const cCols = db.prepare('PRAGMA table_info(contacts)').all().map((c) => c.name);
if (!cCols.includes('support_assignee')) db.exec('ALTER TABLE contacts ADD COLUMN support_assignee INTEGER');
if (!cCols.includes('source')) db.exec("ALTER TABLE contacts ADD COLUMN source TEXT NOT NULL DEFAULT 'manual'");

// migration: company profile — address, phone, bank details and logo for premium invoices
const uCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
if (!uCols.includes('address')) db.exec('ALTER TABLE users ADD COLUMN address TEXT');
if (!uCols.includes('phone')) db.exec('ALTER TABLE users ADD COLUMN phone TEXT');
if (!uCols.includes('account_number')) db.exec('ALTER TABLE users ADD COLUMN account_number TEXT');
if (!uCols.includes('bank_name')) db.exec('ALTER TABLE users ADD COLUMN bank_name TEXT');
if (!uCols.includes('logo')) db.exec('ALTER TABLE users ADD COLUMN logo TEXT');
// email verification (mandatory for new signups; existing accounts grandfathered as verified)
if (!uCols.includes('email_verified')) {
  db.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0');
  db.exec('UPDATE users SET email_verified = 1');
}
if (!uCols.includes('verify_token')) db.exec('ALTER TABLE users ADD COLUMN verify_token TEXT');
db.exec(`CREATE TABLE IF NOT EXISTS email_sync_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  org TEXT,
  event TEXT NOT NULL,                  -- signup | verified | resend
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  synced INTEGER NOT NULL DEFAULT 0
)`);

// ---- manufacturing: raw materials, recipes (BOM), production orders ----
const pCols = db.prepare('PRAGMA table_info(products)').all().map((c) => c.name);
if (!pCols.includes('type')) db.exec("ALTER TABLE products ADD COLUMN type TEXT NOT NULL DEFAULT 'finished'");
// type: finished | raw_material
db.exec(`CREATE TABLE IF NOT EXISTS product_components (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,          -- the finished product
  component_id INTEGER NOT NULL,        -- a raw material (products row, type raw_material)
  qty REAL NOT NULL DEFAULT 1
)`);
db.exec(`CREATE TABLE IF NOT EXISTS production_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  qty REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'planned',   -- planned | in_progress | done
  note TEXT,
  order_id INTEGER,                         -- the sales order that triggered it, if any
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);

// ---- open build queue (2 Dec): alerts, chaser, scoring, ads, broadcast, storefront ----
db.exec(`CREATE TABLE IF NOT EXISTS low_stock_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'finished',    -- finished | raw_material
  stock REAL NOT NULL,
  threshold REAL NOT NULL,
  ack INTEGER NOT NULL DEFAULT 0,
  last_reminded TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
const invChase = db.prepare('PRAGMA table_info(invoices)').all().map((c) => c.name);
if (!invChase.includes('chase_stage')) db.exec('ALTER TABLE invoices ADD COLUMN chase_stage TEXT');
const cLead = db.prepare('PRAGMA table_info(contacts)').all().map((c) => c.name);
if (!cLead.includes('lead_score')) db.exec('ALTER TABLE contacts ADD COLUMN lead_score INTEGER NOT NULL DEFAULT 0');
const pCols2 = db.prepare('PRAGMA table_info(products)').all().map((c) => c.name);
if (!pCols2.includes('unit_of_measure')) db.exec('ALTER TABLE products ADD COLUMN unit_of_measure TEXT');
const actCols = db.prepare('PRAGMA table_info(activities)').all().map((c) => c.name);
if (!actCols.includes('staff_id')) db.exec('ALTER TABLE activities ADD COLUMN staff_id INTEGER');
const tktCols = db.prepare('PRAGMA table_info(tickets)').all().map((c) => c.name);
if (!tktCols.includes('body')) db.exec('ALTER TABLE tickets ADD COLUMN body TEXT');
db.exec(`CREATE TABLE IF NOT EXISTS staff_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  staff_id INTEGER NOT NULL,
  period TEXT NOT NULL,               -- day | week | month
  period_key TEXT NOT NULL,           -- '2026-12-02' | '2026-w49' | '2026-12'
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
db.exec(`CREATE TABLE IF NOT EXISTS ads_campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  objective TEXT NOT NULL DEFAULT 'awareness',   -- awareness | leads | sales
  platform TEXT NOT NULL DEFAULT 'meta',          -- meta | google
  budget_ngn REAL NOT NULL DEFAULT 0,
  fee_rate REAL NOT NULL DEFAULT 10,              -- % of ad spend
  status TEXT NOT NULL DEFAULT 'draft',           -- draft | active | paused
  spend_ngn REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
db.exec(`CREATE TABLE IF NOT EXISTS broadcast_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
db.exec(`CREATE TABLE IF NOT EXISTS broadcasts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  template_id INTEGER,
  audience TEXT NOT NULL DEFAULT 'all',          -- all | segment
  segment_tag TEXT,
  status TEXT NOT NULL DEFAULT 'queued',         -- queued | sent | failed
  sent_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);

// ---- Books (BASIC tier bookkeeping): cash book + bank statement imports ----
db.exec(`
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  date TEXT NOT NULL DEFAULT (date('now')),
  type TEXT NOT NULL DEFAULT 'out',              -- in | out
  amount REAL NOT NULL DEFAULT 0,
  category TEXT NOT NULL DEFAULT 'Miscellaneous',
  description TEXT,
  party TEXT,
  account TEXT NOT NULL DEFAULT 'cash',          -- cash | bank | momo
  ref_type TEXT,
  ref_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions(user_id, date);

CREATE TABLE IF NOT EXISTS bank_imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  date TEXT,
  description TEXT,
  amount REAL NOT NULL DEFAULT 0,                -- signed: +money in / -money out
  status TEXT NOT NULL DEFAULT 'unmatched',      -- unmatched | matched | ignored
  matched_tx_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bank_imports_user ON bank_imports(user_id, status);
`);

export default db;
