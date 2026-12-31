// Zoria Access CRM API, auth, contacts, deals, dashboard, AI follow-up engine (v0.1)
import { loadEnvFile } from 'node:process';
try { loadEnvFile('.env'); } catch { /* no .env file, defaults apply */ }
import Fastify from 'fastify';
import cors from '@fastify/cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createHmac, randomUUID, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import db from './db.js';

const UPLOAD_DIR = path.join(process.cwd(), 'uploads', 'receipts');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const LOGO_DIR = path.join(process.cwd(), 'uploads', 'logos');
if (!fs.existsSync(LOGO_DIR)) fs.mkdirSync(LOGO_DIR, { recursive: true });
const PAY_DIR = path.join(process.cwd(), 'uploads', 'payments');
if (!fs.existsSync(PAY_DIR)) fs.mkdirSync(PAY_DIR, { recursive: true });

// inbound admin: the owner account that receives new-signup alerts and runs the inbound desk.
// super admin stays the overhead controller in the platform console.
const INBOUND_ADMIN_ID = Number(process.env.INBOUND_ADMIN_USER_ID || 1);

// fire the accounts-sheet sync immediately (idempotent queue; 15-min cron remains the backstop)
function triggerSheetSync() {
  try {
    const child = spawn('/root/omnicrm/scripts/sync-accounts-sheet.sh', [], { detached: true, stdio: 'ignore' });
    child.unref();
  } catch { /* best-effort */ }
}

// data URL -> logo file, returns filename or null
function saveLogo(dataUrl, userId) {
  try {
    const m = String(dataUrl).match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
    if (!m) return null;
    const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
    const file = `logo-${userId}-${Date.now()}.${ext}`;
    fs.writeFileSync(path.join(LOGO_DIR, file), Buffer.from(m[2], 'base64'));
    // remove any older logo for this user
    const old = db.prepare('SELECT logo FROM users WHERE id = ?').get(userId)?.logo;
    if (old && fs.existsSync(path.join(LOGO_DIR, old))) fs.unlinkSync(path.join(LOGO_DIR, old));
    return file;
  } catch { return null; }
}

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

const app = Fastify({ logger: false });
await app.register(cors, { origin: true });

// ---- auth guard ----
function requireAuth(req, reply, done) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return reply.code(401).send({ error: 'Missing token' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    done();
  } catch {
    reply.code(401).send({ error: 'Invalid or expired token' });
  }
}

// ---- role-based access: staff see only their department's sections ----
const SECTION_ACCESS = {
  sales: ['dashboard', 'sales', 'customers', 'inbox', 'invoices', 'followups', 'feedback', 'reports', 'pipeline'],
  support: ['dashboard', 'support', 'inbox', 'feedback', 'reports'],
  inventory: ['dashboard', 'inventory', 'product', 'reports'],
  hr: ['dashboard', 'hr', 'reports', 'books'],
  account: ['dashboard', 'invoices', 'reports', 'books'],
};
const gate = (section) => (req, reply, done) => {
  const dept = req.user.dept;
  if (!dept) return done(); // owner sees everything
  const allowed = SECTION_ACCESS[dept] || [];
  if (section === 'dashboard' || allowed.includes(section)) return done();
  return reply.code(403).send({ error: `Your department (${dept}) does not have access to this section.` });
};
const orgFeatures = (userId) => {
  const row = db.prepare("SELECT value FROM org_settings WHERE user_id = ? AND key = 'features'").get(userId);
  if (!row) return null;
  try { return JSON.parse(row.value); } catch { return null; }
};

// ---- auth routes ----
app.post('/auth/register', async (req, reply) => {
  const { email, password, name, business_name, address, phone, account_number, bank_name, logo_data_url } = req.body || {};
  if (!email || !password || !name) return reply.code(400).send({ error: 'email, password and name are required' });
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (exists) return reply.code(409).send({ error: 'Email already registered' });
  const hash = bcrypt.hashSync(password, 10);
  const verifyToken = randomBytes(24).toString('hex');
  const info = db.prepare('INSERT INTO users (email, name, password_hash, business_name, address, phone, account_number, bank_name, verify_token) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(email, name, hash, business_name || 'My Business', address || null, phone || null, account_number || null, bank_name || null, verifyToken);
  if (logo_data_url) {
    const file = saveLogo(logo_data_url, info.lastInsertRowid);
    if (file) db.prepare('UPDATE users SET logo = ? WHERE id = ?').run(file, info.lastInsertRowid);
  }
  db.prepare("INSERT INTO sheet_sync_queue (kind, email, name, org, password) VALUES ('user_signup', ?, ?, ?, ?)")
    .run(email, name, business_name || 'My Business', password);
  // signup emails ledger (separate live sheet) + inbound desk feed
  db.prepare("INSERT INTO email_sync_queue (email, org, event) VALUES (?, ?, 'signup')")
    .run(email, business_name || 'My Business');
  // inbound admin (owner) gets an instant notification + the sheets sync right away
  try {
    db.prepare('INSERT INTO notifications (user_id, staff_id, kind, message) VALUES (?, NULL, ?, ?)')
      .run(INBOUND_ADMIN_ID, 'new_signup', `New organization registered: ${business_name || 'My Business'} (${email})`);
  } catch { /* notification is best-effort */ }
  triggerSheetSync();
  // email verification is mandatory: send the link (or hand it back until SMTP is live)
  const base = process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.hostname}`;
  const link = `${base}/api/auth/verify-email?token=${verifyToken}`;
  const sent = await sendEmail(email, 'Verify your email · Zoria Access CRM',
    `Hi ${name},\n\nWelcome to Zoria Access CRM. Please verify your email address to activate your account:\n\n${link}\n\nIf you did not create this account, you can ignore this message.\n\nZoria Access CRM`);
  return { user: { id: info.lastInsertRowid, email, name, business_name: business_name || 'My Business' }, verification_url: sent.sent ? null : link, email_sent: !!sent.sent, message: 'Account created. Verify your email to log in.' };
});

app.post('/auth/resend-verification', async (req, reply) => {
  const { email } = req.body || {};
  if (!email) return reply.code(400).send({ error: 'email is required' });
  const user = db.prepare('SELECT id, email, name, email_verified, verify_token FROM users WHERE email = ?').get(email);
  if (!user) return reply.code(404).send({ error: 'No account found with that email' });
  if (user.email_verified) return reply.code(400).send({ error: 'Email is already verified. Just log in.' });
  const verifyToken = randomBytes(24).toString('hex');
  db.prepare('UPDATE users SET verify_token = ? WHERE id = ?').run(verifyToken, user.id);
  db.prepare("INSERT INTO email_sync_queue (email, org, event) VALUES (?, (SELECT business_name FROM users WHERE id = ?), 'resend')").run(email, user.id);
  triggerSheetSync();
  const base = process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.hostname}`;
  const link = `${base}/api/auth/verify-email?token=${verifyToken}`;
  const sent = await sendEmail(email, 'Verify your email · Zoria Access CRM',
    `Hi ${user.name},\n\nHere is a fresh verification link for your Zoria Access CRM account:\n\n${link}\n\nZoria Access CRM`);
  return { verification_url: sent.sent ? null : link, email_sent: !!sent.sent };
});

app.get('/auth/verify-email', async (req, reply) => {
  const { token } = req.query || {};
  const user = token ? db.prepare('SELECT id, email, email_verified, verify_token FROM users WHERE verify_token = ?').get(token) : null;
  if (!user) return reply.type('text/html').send('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Email verification · Zoria Access CRM</title></head><body style="font-family:Segoe UI,Arial,sans-serif;background:#f4f7f4;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0"><div style="background:#fff;border-radius:16px;padding:40px;max-width:420px;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.08)"><h2 style="color:#0b8f5c;margin-top:0">Link invalid or expired</h2><p style="color:#444">Ask for a fresh link from the login screen (Resend verification), or contact support.</p></div></body></html>');
  db.prepare('UPDATE users SET email_verified = 1, verify_token = NULL WHERE id = ?').run(user.id);
  db.prepare("INSERT INTO email_sync_queue (email, org, event) VALUES (?, (SELECT business_name FROM users WHERE id = ?), 'verified')").run(user.email, user.id);
  triggerSheetSync();
  return reply.type('text/html').send('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Email verified · Zoria Access CRM</title></head><body style="font-family:Segoe UI,Arial,sans-serif;background:#f4f7f4;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0"><div style="background:#fff;border-radius:16px;padding:40px;max-width:420px;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.08)"><div style="width:56px;height:56px;border-radius:50%;background:#0b8f5c;color:#fff;font-size:30px;line-height:56px;margin:0 auto 14px">✓</div><h2 style="color:#0a261c;margin-top:0">Email verified</h2><p style="color:#444">Welcome to Zoria Access CRM. Your account is active, you can log in now.</p><a href="/" style="display:inline-block;margin-top:8px;background:#0b8f5c;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:600">Open Zoria Access CRM</a></div></body></html>');
});

app.post('/auth/login', async (req, reply) => {
  const { email, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email || '');
  if (!user || !bcrypt.compareSync(password || '', user.password_hash)) {
    // staff login: department-scoped access
    const staff = db.prepare('SELECT * FROM staff WHERE email = ? AND can_login = 1').get(email);
    if (!staff || !bcrypt.compareSync(password || '', staff.password_hash || '')) {
      return reply.code(401).send({ error: 'Invalid email or password' });
    }
    const token = jwt.sign({ id: staff.user_id, email: staff.email, dept: staff.department, staff_id: staff.id, name: staff.name }, JWT_SECRET, { expiresIn: '7d' });
    return { token, user: { id: staff.user_id, email: staff.email, name: staff.name, dept: staff.department, staff: true, business_name: null } };
  }
  const token = jwt.sign({ id: user.id, email: user.email, name: user.name, guest: !!user.is_guest, platform: !!user.is_platform, platform_only: !!user.platform_only }, JWT_SECRET, { expiresIn: '7d' });
  if (!user.email_verified && !user.platform_only) {
    return reply.code(403).send({ error: 'Please verify your email before logging in. Check your inbox for the verification link, or use Resend verification.', needs_verification: true });
  }
  return { token, user: { id: user.id, email: user.email, name: user.name, business_name: user.business_name, guest: !!user.is_guest, platform: !!user.is_platform, platform_only: !!user.platform_only } };
});

// ---- read-only guard for guest sessions: browse anything, mutate nothing ----
app.addHook('onRequest', async (req, reply) => {
  if (req.method === 'GET' || req.method === 'OPTIONS' || req.method === 'HEAD') return;
  const allowlist = ['/auth/login', '/auth/register'];
  if (allowlist.includes(req.url.split('?')[0])) return;
  if (req.url.split('?')[0].startsWith('/pay/')) return;
  if (req.url.split('?')[0].startsWith('/webhooks/')) return;
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return;
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    if (payload.guest) {
      return reply.code(403).send({ error: 'Read-only guest session, changes are disabled in this demo.' });
    }
  } catch { /* unauthenticated mutations are handled by route guards */ }
});

// ---- contacts ----
app.get('/contacts', { preHandler: requireAuth }, async (req) => {
  const { q, tag } = req.query || {};
  let rows;
  if (q) {
    rows = db.prepare(`SELECT * FROM contacts WHERE user_id = ? AND (name LIKE ? OR company LIKE ? OR phone LIKE ?) ORDER BY created_at DESC`)
      .all(req.user.id, `%${q}%`, `%${q}%`, `%${q}%`);
  } else if (tag && tag !== 'all') {
    rows = db.prepare('SELECT * FROM contacts WHERE user_id = ? AND tags LIKE ? ORDER BY created_at DESC').all(req.user.id, `%${tag}%`);
  } else {
    rows = db.prepare('SELECT * FROM contacts WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id);
  }
  return { contacts: rows };
});

app.post('/contacts', { preHandler: requireAuth }, async (req, reply) => {
  const c = req.body || {};
  if (!c.name && !c.company) return reply.code(400).send({ error: 'name or company is required' });
  const opening = Number(c.debt_ngn || 0);
  const hasNote = String(c.debt_note || '').trim().length > 0;
  const { cfg } = tierOf(req.user.id);
  const usage = tierUsage(req.user.id);
  if (cfg.contact_cap > 0 && usage.contacts >= cfg.contact_cap) {
    return reply.code(403).send({ error: `Your ${cfg.label} plan includes up to ${cfg.contact_cap.toLocaleString()} contacts. Upgrade to Grow or Scale for more.` });
  }
  const info = db.prepare(`INSERT INTO contacts (user_id, name, company, phone, email, tags, status, debt_ngn, deal_value_ngn, next_action, next_followup_date, staff_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`)
    .run(req.user.id, c.name || null, c.company || null, c.phone || null, c.email || null, c.tags || 'lead', c.status || 'new',
      c.deal_value_ngn || 0, c.next_action || null, c.next_followup_date || null, c.staff_id || null);
  if (opening !== 0) {
    // the customer saves even without the origin note; the entry is flagged until the note is filled
    postLedger(req.user.id, info.lastInsertRowid, opening > 0 ? 'debit' : 'credit', Math.abs(opening), 'opening_balance', null, hasNote ? String(c.debt_note).trim() : null, req.user.name || req.user.email, hasNote ? 0 : 1);
  }
  return { contact: db.prepare('SELECT * FROM contacts WHERE id = ?').get(info.lastInsertRowid) };
});

app.put('/contacts/:id', { preHandler: requireAuth }, async (req, reply) => {
  const existing = db.prepare('SELECT * FROM contacts WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!existing) return reply.code(404).send({ error: 'Contact not found' });
  const c = req.body || {};
  const newDebt = Number(c.debt_ngn ?? existing.debt_ngn);
  const diff = newDebt - Number(existing.debt_ngn);
  if (diff !== 0) {
    const hasNote = String(c.debt_note || '').trim().length > 0;
    postLedger(req.user.id, existing.id, diff > 0 ? 'debit' : 'credit', Math.abs(diff), 'adjustment', null, hasNote ? String(c.debt_note).trim() : null, req.user.name || req.user.email, hasNote ? 0 : 1);
  }
  db.prepare('UPDATE contacts SET name = ?, company = ?, phone = ?, email = ?, tags = ?, status = ?, deal_value_ngn = ?, staff_id = ? WHERE id = ? AND user_id = ?')
    .run(c.name ?? existing.name, c.company ?? existing.company, c.phone ?? existing.phone, c.email ?? existing.email, c.tags ?? existing.tags, c.status ?? existing.status,
      Number(c.deal_value_ngn ?? existing.deal_value_ngn), c.staff_id ?? existing.staff_id, req.params.id, req.user.id);
  return { contact: db.prepare('SELECT * FROM contacts WHERE id = ?').get(req.params.id) };
});

app.delete('/contacts/:id', { preHandler: requireAuth }, async (req, reply) => {
  const existing = db.prepare('SELECT id FROM contacts WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!existing) return reply.code(404).send({ error: 'Contact not found' });
  db.prepare('DELETE FROM contacts WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  return { ok: true };
});

app.patch('/contacts/:id', { preHandler: requireAuth }, async (req, reply) => {
  const c = db.prepare('SELECT * FROM contacts WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!c) return reply.code(404).send({ error: 'Contact not found' });
  const b = req.body || {};
  const newDebt = Number(b.debt_ngn ?? c.debt_ngn);
  const diff = newDebt - Number(c.debt_ngn);
  if (diff !== 0) {
    const hasNote = String(b.debt_note || '').trim().length > 0;
    postLedger(req.user.id, c.id, diff > 0 ? 'debit' : 'credit', Math.abs(diff), 'adjustment', null, hasNote ? String(b.debt_note).trim() : null, req.user.name || req.user.email, hasNote ? 0 : 1);
  }
  const next = {
    name: b.name ?? c.name,
    company: b.company ?? c.company,
    phone: b.phone ?? c.phone,
    email: b.email ?? c.email,
    tags: b.tags ?? c.tags,
    status: b.status ?? c.status,
    deal_value_ngn: b.deal_value_ngn ?? c.deal_value_ngn,
    next_action: b.next_action ?? c.next_action,
    next_followup_date: b.next_followup_date ?? c.next_followup_date,
  };
  db.prepare(`UPDATE contacts SET name=?, company=?, phone=?, email=?, tags=?, status=?, deal_value_ngn=?, next_action=?, next_followup_date=? WHERE id=?`)
    .run(next.name, next.company, next.phone, next.email, next.tags, next.status, next.deal_value_ngn, next.next_action, next.next_followup_date, c.id);
  return { contact: db.prepare('SELECT * FROM contacts WHERE id = ?').get(c.id) };
});

// customer ledger: the full audit trail of every naira on this contact's account
app.get('/contacts/:id/ledger', { preHandler: requireAuth }, async (req, reply) => {
  const c = db.prepare('SELECT id, debt_ngn FROM contacts WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!c) return reply.code(404).send({ error: 'Contact not found' });
  const rows = db.prepare('SELECT * FROM contact_ledger WHERE user_id = ? AND contact_id = ? ORDER BY id DESC LIMIT 200').all(req.user.id, c.id);
  const sum = db.prepare("SELECT COALESCE(SUM(CASE WHEN direction = 'debit' THEN amount_ngn ELSE -amount_ngn END), 0) AS total FROM contact_ledger WHERE user_id = ? AND contact_id = ?").get(req.user.id, c.id);
  return { balance: c.debt_ngn, ledger_total: sum.total, entries: rows };
});

// fill in the origin note for a flagged ledger entry (the customer was saved first, note comes after)
app.put('/contacts/:id/ledger/:entryId', { preHandler: requireAuth }, async (req, reply) => {
  const c = db.prepare('SELECT id FROM contacts WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!c) return reply.code(404).send({ error: 'Contact not found' });
  const e = db.prepare('SELECT * FROM contact_ledger WHERE id = ? AND contact_id = ? AND user_id = ?').get(req.params.entryId, c.id, req.user.id);
  if (!e) return reply.code(404).send({ error: 'Ledger entry not found' });
  const note = String(req.body?.note || '').trim();
  if (!note) return reply.code(400).send({ error: 'A note explaining the origin of this amount is required.' });
  db.prepare('UPDATE contact_ledger SET note = ?, needs_note = 0 WHERE id = ?').run(note, e.id);
  return { ok: true };
});

// quick interaction log (Zorai-style): type + note + follow-up date & time, one tap from a contact
app.post('/contacts/:id/interactions', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  const c = db.prepare('SELECT id, next_followup_date FROM contacts WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!c) return reply.code(404).send({ error: 'Contact not found' });
  const { type, note, followup_date, followup_time } = req.body || {};
  const kind = ['call', 'whatsapp', 'email', 'meeting'].includes(type) ? type : 'note';
  const body = `[${kind}]${note ? ` ${String(note).slice(0, 400)}` : ''}`;
  db.prepare("INSERT INTO activities (user_id, contact_id, kind, channel, body, staff_id) VALUES (?, ?, 'interaction', ?, ?, ?)")
    .run(req.user.id, c.id, kind, body, req.user.staff_id || 0);
  if (followup_date) {
    db.prepare('UPDATE contacts SET next_followup_date = ?, next_followup_time = ? WHERE id = ? AND user_id = ?')
      .run(followup_date, followup_time || null, c.id, req.user.id);
  }
  return { ok: true };
});

// a contact's interaction history (newest first)
app.get('/contacts/:id/interactions', { preHandler: requireAuth }, async (req, reply) => {
  const c = db.prepare('SELECT id, next_followup_date, next_followup_time FROM contacts WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!c) return reply.code(404).send({ error: 'Contact not found' });
  const rows = db.prepare("SELECT id, kind, channel, body, created_at FROM activities WHERE contact_id = ? AND user_id = ? AND kind = 'interaction' ORDER BY id DESC LIMIT 50").all(c.id, req.user.id);
  return { next_followup_date: c.next_followup_date, next_followup_time: c.next_followup_time, interactions: rows };
});

// ---- CSV import & export (your data is yours) ----
const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

app.post('/contacts/import', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  const { csv_text } = req.body || {};
  if (!csv_text || !String(csv_text).trim()) return reply.code(400).send({ error: 'Paste CSV rows to import.' });
  const lines = String(csv_text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return reply.code(400).send({ error: 'No rows found.' });
  const { cfg } = tierOf(req.user.id);
  let imported = 0, skipped = 0, capHit = 0;
  for (let i = 0; i < lines.length; i++) {
    const cells = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    if (i === 0 && /name/i.test(cells[0] || '')) continue; // header row
    const [name, company, phone, email, tags, debtRaw, debtNote] = cells;
    if (!name && !company) { skipped++; continue; }
    const usage = tierUsage(req.user.id);
    if (cfg.contact_cap > 0 && usage.contacts >= cfg.contact_cap) { capHit++; continue; }
    const debt = Number(debtRaw || 0) || 0;
    const hasNote = String(debtNote || '').trim().length > 0;
    const info = db.prepare(`INSERT INTO contacts (user_id, name, company, phone, email, tags, status, debt_ngn) VALUES (?, ?, ?, ?, ?, ?, 'new', 0)`)
      .run(req.user.id, name || null, company || null, phone || null, email || null, tags || 'lead');
    if (debt !== 0) {
      postLedger(req.user.id, info.lastInsertRowid, debt > 0 ? 'debit' : 'credit', Math.abs(debt), 'opening_balance', null, hasNote ? debtNote.trim() : null, req.user.name || req.user.email, hasNote ? 0 : 1);
    }
    imported++;
  }
  return { imported, skipped, cap_hit: capHit };
});

app.get('/export/contacts.csv', { preHandler: requireAuth }, async (req, reply) => {
  const rows = db.prepare('SELECT name, company, phone, email, tags, status, deal_value_ngn, debt_ngn, next_followup_date, next_followup_time FROM contacts WHERE user_id = ? ORDER BY id').all(req.user.id);
  const out = ['name,company,phone,email,tags,status,deal_value_ngn,debt_ngn,next_followup_date,next_followup_time'];
  for (const r of rows) out.push([r.name, r.company, r.phone, r.email, r.tags, r.status, r.deal_value_ngn, r.debt_ngn, r.next_followup_date, r.next_followup_time].map(csvCell).join(','));
  return reply.header('Content-Type', 'text/csv').header('Content-Disposition', 'attachment; filename="omnicrm-contacts.csv"').send(out.join('\n'));
});

app.get('/export/invoices.csv', { preHandler: requireAuth }, async (req, reply) => {
  const rows = db.prepare(`SELECT i.number, c.company, c.name AS contact, i.status, i.issue_date, i.due_date, i.currency, i.subtotal, i.tax, i.total, i.paid_ngn, i.ngn_total
    FROM invoices i LEFT JOIN contacts c ON c.id = i.contact_id WHERE i.user_id = ? ORDER BY i.id`).all(req.user.id);
  const out = ['number,customer,status,issue_date,due_date,currency,subtotal,tax,total,paid_ngn,ngn_total'];
  for (const r of rows) out.push([r.number, r.company || r.contact, r.status, r.issue_date, r.due_date, r.currency, r.subtotal, r.tax, r.total, r.paid_ngn || 0, r.ngn_total].map(csvCell).join(','));
  return reply.header('Content-Type', 'text/csv').header('Content-Disposition', 'attachment; filename="omnicrm-invoices.csv"').send(out.join('\n'));
});

app.get('/export/ledger.csv', { preHandler: requireAuth }, async (req, reply) => {
  const rows = db.prepare(`SELECT l.direction, l.amount_ngn, l.balance_after, l.source, l.source_ref, l.note, l.created_by, l.created_at, c.company, c.name AS contact
    FROM contact_ledger l LEFT JOIN contacts c ON c.id = l.contact_id WHERE l.user_id = ? ORDER BY l.id`).all(req.user.id);
  const out = ['contact,company,direction,amount_ngn,balance_after,source,source_ref,note,created_by,created_at'];
  for (const r of rows) out.push([r.contact, r.company, r.direction, r.amount_ngn, r.balance_after, r.source, r.source_ref, r.note, r.created_by, r.created_at].map(csvCell).join(','));
  return reply.header('Content-Type', 'text/csv').header('Content-Disposition', 'attachment; filename="omnicrm-ledger.csv"').send(out.join('\n'));
});

// ---- deals ----
app.get('/deals', { preHandler: requireAuth }, async (req) => {
  const rows = db.prepare(`SELECT d.*, c.name AS contact_name FROM deals d LEFT JOIN contacts c ON c.id = d.contact_id WHERE d.user_id = ? ORDER BY d.created_at DESC`)
    .all(req.user.id);
  return { deals: rows };
});

app.post('/deals', { preHandler: requireAuth }, async (req, reply) => {
  const d = req.body || {};
  if (!d.title) return reply.code(400).send({ error: 'title is required' });
  const info = db.prepare('INSERT INTO deals (user_id, contact_id, title, value_ngn, stage) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, d.contact_id || null, d.title, d.value_ngn || 0, d.stage || 'lead');
  return { deal: db.prepare('SELECT * FROM deals WHERE id = ?').get(info.lastInsertRowid) };
});

app.patch('/deals/:id', { preHandler: requireAuth }, async (req, reply) => {
  const d = db.prepare('SELECT * FROM deals WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!d) return reply.code(404).send({ error: 'Deal not found' });
  const b = req.body || {};
  db.prepare('UPDATE deals SET title=?, value_ngn=?, stage=? WHERE id=?')
    .run(b.title ?? d.title, b.value_ngn ?? d.value_ngn, b.stage ?? d.stage, d.id);
  return { deal: db.prepare('SELECT * FROM deals WHERE id = ?').get(d.id) };
});

// ---- activities ----
app.post('/activities', { preHandler: requireAuth }, async (req, reply) => {
  const a = req.body || {};
  if (!a.kind) return reply.code(400).send({ error: 'kind is required' });
  const info = db.prepare('INSERT INTO activities (user_id, contact_id, kind, channel, body) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, a.contact_id || null, a.kind, a.channel || null, a.body || null);
  const contactId = a.contact_id;
  if (contactId) {
    db.prepare("UPDATE contacts SET last_contacted_at = datetime('now') WHERE id = ? AND user_id = ?").run(contactId, req.user.id);
  }
  return { activity: db.prepare('SELECT * FROM activities WHERE id = ?').get(info.lastInsertRowid) };
});

// ---- dashboard KPIs ----
app.get('/dashboard', { preHandler: requireAuth }, async (req) => {
  const userId = req.user.id;
  const contacts = db.prepare('SELECT COUNT(*) AS n FROM contacts WHERE user_id = ?').get(userId).n;
  const debtors = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(debt_ngn),0) AS total FROM contacts WHERE user_id = ? AND debt_ngn > 0').get(userId);
  const pipeline = db.prepare("SELECT COALESCE(SUM(value_ngn),0) AS total FROM deals WHERE user_id = ? AND stage NOT IN ('won','lost')").get(userId);
  const dueToday = db.prepare("SELECT COUNT(*) AS n FROM contacts WHERE user_id = ? AND next_followup_date IS NOT NULL AND next_followup_date <= date('now')").get(userId);
  return {
    kpis: {
      contacts,
      debtors: debtors.total,
      debtor_count: debtors.n,
      pipeline_value_ngn: pipeline.total,
      followups_due_today: dueToday.n,
    }
  };
});

// ---- AI follow-up engine (v0: rule-based; LLM hook comes next) ----
app.get('/ai/followups', { preHandler: requireAuth }, async (req) => {
  const userId = req.user.id;
  const due = db.prepare(`SELECT id, name, company, phone, next_action, next_followup_date, next_followup_time, debt_ngn FROM contacts
    WHERE user_id = ? AND next_followup_date IS NOT NULL AND next_followup_date <= date('now')`).all(userId);
  const followups = due.map((c) => {
    let draft;
    if (c.debt_ngn > 0) {
      draft = `Hello ${c.company ? c.company.split(' ')[0] : c.name}, this is a gentle reminder from your records: a balance of ₦${Number(c.debt_ngn).toLocaleString()} is still outstanding. Kindly confirm when payment can be made. Thank you!`;
    } else {
      draft = `Hi ${c.name}, just following up on the proposal I sent. Happy to walk you through the tier that suits your needs, 15 minutes is all I would need. Would this week work for a call?`;
    }
    return { contact_id: c.id, name: c.name, company: c.company, draft, reason: c.next_action || 'follow-up due', followup_date: c.next_followup_date, followup_time: c.next_followup_time || null };
  });
  return { followups };
});

// ---- WhatsApp inbox ----
app.get('/inbox', { preHandler: requireAuth }, async (req) => {
  const rows = db.prepare(`
    SELECT c.id AS contact_id, c.name, c.company, c.status, c.tags, c.support_assignee, c.source,
           s.name AS assignee_name,
           m.body AS last_message, m.direction AS last_direction, m.created_at AS last_at,
           (SELECT COUNT(*) FROM messages WHERE contact_id = c.id AND direction = 'in' AND read = 0) AS unread
    FROM contacts c
    JOIN messages m ON m.id = (SELECT id FROM messages WHERE contact_id = c.id AND user_id = ? ORDER BY id DESC LIMIT 1)
    LEFT JOIN staff s ON s.id = c.support_assignee
    WHERE c.user_id = ?
    ORDER BY m.id DESC`).all(req.user.id, req.user.id);
  return { threads: rows };
});

app.get('/messages', { preHandler: requireAuth }, async (req, reply) => {
  const { contact_id, channel } = req.query || {};
  if (!contact_id) return reply.code(400).send({ error: 'contact_id is required' });
  const contact = db.prepare('SELECT * FROM contacts WHERE id = ? AND user_id = ?').get(contact_id, req.user.id);
  if (!contact) return reply.code(404).send({ error: 'Contact not found' });
  const messages = channel
    ? db.prepare('SELECT * FROM messages WHERE contact_id = ? AND user_id = ? AND channel = ? ORDER BY id ASC').all(contact_id, req.user.id, channel)
    : db.prepare('SELECT * FROM messages WHERE contact_id = ? AND user_id = ? ORDER BY id ASC').all(contact_id, req.user.id);
  return { contact, messages };
});

app.post('/messages', { preHandler: requireAuth }, async (req, reply) => {
  const { contact_id, body, channel } = req.body || {};
  if (!contact_id || !body) return reply.code(400).send({ error: 'contact_id and body are required' });
  const chKey = ['whatsapp', 'instagram', 'messenger', 'tiktok', 'email', 'web'].includes(channel) ? channel : 'whatsapp';
  const contact = db.prepare('SELECT id, phone FROM contacts WHERE id = ? AND user_id = ?').get(contact_id, req.user.id);
  if (!contact) return reply.code(404).send({ error: 'Contact not found' });
  let status = 'sent';
  // Real WhatsApp delivery when the Cloud API is configured; otherwise stored as sent (simulation).
  if (chKey === 'whatsapp' && waEnabled() && contact.phone) {
    const to = '234' + String(contact.phone).replace(/^0/, '').replace(/\D/g, '');
    try {
      const res = await fetch(`https://graph.facebook.com/v21.0/${WA_PHONE_ID}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${WA_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body } }),
      });
      const data = await res.json();
      status = data.messages?.length ? 'sent' : 'failed';
    } catch { status = 'failed'; }
  }
  const info = db.prepare('INSERT INTO messages (user_id, contact_id, direction, body, status, channel) VALUES (?, ?, ?, ?, ?, ?)')
    .run(req.user.id, contact_id, 'out', body, status, chKey);
  db.prepare('INSERT INTO activities (user_id, contact_id, kind, channel, body) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, contact_id, chKey, chKey, body);
  db.prepare("UPDATE contacts SET last_contacted_at = datetime('now') WHERE id = ? AND user_id = ?").run(contact_id, req.user.id);
  if (req.user.staff_id) {
    db.prepare('UPDATE contacts SET support_assignee = ? WHERE id = ? AND user_id = ? AND support_assignee IS NULL').run(req.user.staff_id, contact_id, req.user.id);
  }
  return { message: db.prepare('SELECT * FROM messages WHERE id = ?').get(info.lastInsertRowid) };
});

// bulk-mark a contact's incoming messages as read (support opens the thread)
app.post('/messages/contact/:id/read', { preHandler: requireAuth }, async (req, reply) => {
  const contact = db.prepare('SELECT id FROM contacts WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!contact) return reply.code(404).send({ error: 'Contact not found' });
  db.prepare("UPDATE messages SET read = 1 WHERE contact_id = ? AND user_id = ? AND direction = 'in'").run(req.params.id, req.user.id);
  return { ok: true };
});

// ---- support desk: multiple staff handle enquiries in real time ----
// each enquiry (contact) can be claimed by one support staff; anyone else still sees the thread
app.get('/support/queue', { preHandler: requireAuth }, async (req) => {
  const rows = db.prepare(`SELECT c.id, c.name, c.company, c.phone, c.support_assignee,
      s.name AS assignee_name,
      (SELECT body FROM messages m WHERE m.contact_id = c.id AND m.user_id = c.user_id ORDER BY m.id DESC LIMIT 1) AS last_message,
      (SELECT COUNT(*) FROM messages m WHERE m.contact_id = c.id AND m.user_id = c.user_id AND m.direction = 'in' AND m.read = 0) AS unread,
      (SELECT MAX(created_at) FROM messages m WHERE m.contact_id = c.id AND m.user_id = c.user_id) AS last_at
    FROM contacts c LEFT JOIN staff s ON s.id = c.support_assignee
    WHERE c.user_id = ? AND c.last_contacted_at IS NOT NULL
    ORDER BY c.support_assignee IS NULL DESC, last_at DESC LIMIT 60`).all(req.user.id);
  return { enquiries: rows };
});

app.post('/support/claim', { preHandler: requireAuth }, async (req, reply) => {
  if (!req.user.staff_id) return reply.code(403).send({ error: 'Only staff members claim enquiries.' });
  const { contact_id } = req.body || {};
  const c = db.prepare('SELECT id, support_assignee FROM contacts WHERE id = ? AND user_id = ?').get(contact_id, req.user.id);
  if (!c) return reply.code(404).send({ error: 'Enquiry not found' });
  if (c.support_assignee && c.support_assignee !== req.user.staff_id) return reply.code(409).send({ error: 'Another support staff is already handling this enquiry.' });
  db.prepare('UPDATE contacts SET support_assignee = ? WHERE id = ? AND user_id = ?').run(req.user.staff_id, contact_id, req.user.id);
  db.prepare("UPDATE messages SET read = 1 WHERE contact_id = ? AND user_id = ? AND direction = 'in'").run(contact_id, req.user.id);
  return { ok: true, assignee: req.user.staff_id };
});

app.post('/support/release', { preHandler: requireAuth }, async (req, reply) => {
  const { contact_id } = req.body || {};
  const c = db.prepare('SELECT id, support_assignee FROM contacts WHERE id = ? AND user_id = ?').get(contact_id, req.user.id);
  if (!c) return reply.code(404).send({ error: 'Enquiry not found' });
  if (c.support_assignee && c.support_assignee !== req.user.staff_id) return reply.code(403).send({ error: 'Only the assigned staff can release this enquiry.' });
  db.prepare('UPDATE contacts SET support_assignee = NULL WHERE id = ? AND user_id = ?').run(contact_id, req.user.id);
  return { ok: true };
});

// ---- Zuri: the CRM's public AI assistant (rules today, LLM-upgradeable, fully logged) ----
function zuriReply(message) {
  const m = String(message || '').toLowerCase();
  const has = (...words) => words.some((w) => m.includes(w));
  if (has('price', 'pricing', 'cost', 'how much', 'fee', 'naira', '₦', '13,999', '13999', 'plan', 'plans', 'subscription', 'pay monthly', 'monthly')) {
    return "Zoria Access CRM pricing: Basic starts at ₦5,999 for your first month, then ₦13,999 a month. Start is ₦24,999, Grow ₦39,999, Scale ₦59,999 monthly. Paying yearly saves you 9%. Every plan begins with a free trial. Shall I arrange a demo for your business?";
  }
  if (has('demo', 'book', 'trial', 'try it', 'schedule', 'see it', 'walk me', 'show me')) {
    return "A demo takes about 20 minutes and we'll walk through YOUR business workflow. Leave your name and phone number here and the team will call you, or tap Start free on this page to explore a read-only demo right now.";
  }
  if (has('only', 'just', 'custom', 'mix', 'match', 'combine', '2 features', 'two features', 'few features', 'some features', 'pick', 'choose features', 'need only', 'all i need')) {
    if (has('inventory', 'stock') || has('instagram', 'inbox', 'whatsapp', 'channel')) {
      return "Good news: our plans are packaged so you are not paying for what you do not need. Basic covers products, inventory, invoices and expenses at ₦13,999 a month. If you also want the Instagram inbox, Grow (₦39,999) adds all five channels. If you want a custom mix, say Talk to a human and we will tailor a plan for your business.";
    }
    return "You can start small. Basic is ₦13,999 a month for products, inventory, invoicing and expenses, and every higher plan adds more. If the ready plans do not fit exactly, say Talk to a human and we will tailor one for you.";
  }
  if (has('verify', 'verification', 'didn\'t get', 'did not get', 'not received', 'resend', 'cant log in', "can't log in", 'cannot log in', 'login issue', 'activate')) {
    return "No stress. When you registered, we sent a verification link to your email from onboarding@resend.dev. Check your inbox AND spam folder. If you cannot find it, open the login screen, enter your email, and tap Resend verification, a fresh link arrives in seconds. Verified already? Then just log in and I will be waiting inside the app.";
  }
  if (has('what does zoria', 'who is zoria', 'meaning of zoria', 'zoria means', 'pronounce', 'pronunciation', 'zoh')) {
    return "Zoria means dawn, from the Hebrew and Slavic word for the morning light. It is pronounced Zoh-ree-ah, with the stress on the first syllable. Fitting, because Zoria Access CRM is about bringing businesses into the light of organized systems.";
  }
  if (has('whatsapp', 'instagram', 'tiktok', 'messenger', 'email', 'social', 'channel', 'inbox', 'chat with customer', 'customer chat')) {
    return "Zoria Access CRM brings WhatsApp, Instagram DMs, Facebook Messenger, TikTok DMs and email into ONE inbox. Each customer gets one thread, your team claims enquiries in real time, and unread counts sit on every channel tab.";
  }
  if (has('inventory', 'stock', 'warehouse', 'goods')) {
    return "Inventory runs itself: record stock in, watch movements, and the system deducts automatically when an order is delivered or an invoice is paid. Daily digests tell your team what arrived and what left.";
  }
  if (has('invoice', 'payment', 'receipt', 'pay', 'billing', 'collect money', 'debtor', 'owed')) {
    return "Raise branded invoices, share payment links, track who owes you, and watch payments land in your in-app wallet. Reps propose prices, leadership approves, accounts raises the invoice, no leaks.";
  }
  if (has('ai', 'zuri', 'bot', 'automate', 'automation', 'intelligence')) {
    return "That's me, Zuri. On the website I answer your questions instantly, and inside the app I draft follow-ups, WhatsApp replies and daily reports so your team moves faster. What would you like to know?";
  }
  if (has('feature', 'what can', 'what does', 'module', 'hr', 'payroll', 'ads', 'report', 'reports')) {
    return "Zoria Access CRM covers: sales CRM, multi-channel inbox, invoicing, orders, inventory, expenses, wallet, HR & payroll, Ads Studio, and reports, with departments so staff only see their own work. Which area should I open up?";
  }
  if (has('understand', 'confused', 'not answering', 'wrong', 'listen', 'what do you mean')) {
    return "I am sorry, let me get this right. Ask me about pricing, a specific feature, or a demo. Or say Talk to a human and a real person will take over this chat immediately.";
  }
  if (has('human', 'agent', 'real person', 'speak to', 'talk to', 'someone', 'call me', 'contact', 'phone', 'number', 'reach')) {
    return "Of course, I'll hand you to a real person. Drop your name and phone number here and it goes straight to the Zoria Access CRM team's inbox in the CRM; they'll reply to you right here in this chat, usually within one business day.";
  }
  if (has('sign up', 'signup', 'register', 'start', 'get started', 'account', 'create')) {
    return "Tap Start free on this page to create your business account in under a minute. No card needed. You can also just ask me anything else first.";
  }
  if (has('hello', 'hi', 'hey', 'good morning', 'good afternoon', 'good evening', 'how are you')) {
    return "Hello! I'm Zuri, Zoria Access's assistant, I answer instantly, 24/7. Ask me about pricing, features, the inbox, inventory, or say Talk to a human.";
  }
  return "Let me make sure I help with the right thing. I can cover: pricing (from ₦13,999/month), the multi-channel inbox, invoicing, inventory, HR, or booking a demo. Ask one of those, or say Talk to a human and a real person will pick this up.";
}

function zuriLog(sessionId, who, body) {
  db.prepare('INSERT INTO zuri_logs (session_id, who, body) VALUES (?, ?, ?)').run(sessionId || null, who, body);
}

async function zuriBrain(message, history) {
  // rules answer first, instantly: the LLM is only consulted when no rule matches.
  // keeps greetings, pricing, features, handoff etc. at ~0ms instead of a network round trip
  const rule = zuriReply(message);
  const ruleMatched = !String(rule).startsWith('Let me make sure');
  if (ruleMatched) return rule;
  // LLM when a key is configured, rules as the always-on fallback
  if (process.env.LLM_API_KEY) {
    const context = history?.length
      ? `Conversation so far (keep continuity, never greet like a new visitor, and apologize if you made a mistake earlier):\n${history}`
      : 'This is the first message of the conversation.';
    const llm = await askLLM(
      `You are Zuri, the friendly AI assistant for Zoria Access CRM, a Nigerian business CRM. Keep answers under 90 words, warm, clear and honest. Never invent features. Never use emojis. Whenever you ask the visitor to provide something or take an action, ALWAYS include a short concrete example of the expected format, for example "Chidi 0803 123 4567". Pricing: Basic N13,999/month (first month N5,999) for products, inventory, invoices, expenses; Start N24,999 adds the full customer CRM and WhatsApp inbox; Grow N39,999 adds Instagram, Messenger, TikTok and Email inbox plus wallet; Scale N59,999 adds HR, payroll and everything unlimited. Paying yearly saves 9 percent. You cannot book real appointments, collect a name and phone number for handoff. If a visitor is unhappy or confused, apologize briefly and suggest talking to a human.\n\n${context}\n\nVisitor: ${message}`,
      'You are Zuri, Zoria Access CRM\'s assistant. Reply to the visitor message.',
    );
    if (llm) return llm.trim();
  }
  return rule;
}

const zuriHandoffKeywords = ['human', 'agent', 'real person', 'speak to', 'talk to', 'someone', 'call me', 'contact'];

app.post('/zuri/chat', async (req, reply) => {
  const { message, session_id } = req.body || {};
  if (!message) return reply.code(400).send({ error: 'message is required' });
  const sid = session_id || `${randomUUID().slice(0, 8)}`;
  zuriLog(sid, 'visitor', message);
  // rate guard: max 25 messages per session per hour, LLM switches to rules past that
  const recent = db.prepare("SELECT COUNT(*) AS n FROM zuri_logs WHERE session_id = ? AND who = 'visitor' AND created_at > datetime('now', '-1 hour')").get(sid).n;

  // handoff: create/refresh the session and push the enquiry into the CRM inbox
  const wantsHuman = zuriHandoffKeywords.some((w) => String(message).toLowerCase().includes(w));
  const digits = (String(message).match(/\d/g) || []).length >= 7;
  if (wantsHuman || digits) {
    let sess = db.prepare('SELECT * FROM zuri_sessions WHERE id = ?').get(sid);
    let contactId = sess?.contact_id;
    if (!contactId) {
      const info = db.prepare("INSERT INTO contacts (user_id, name, phone, email, tags, source) VALUES (1, ?, ?, ?, 'zuri-lead', 'zuri')")
        .run('New visitor', null, null);
      contactId = info.lastInsertRowid;
      db.prepare('INSERT INTO zuri_sessions (id, contact_id) VALUES (?, ?)').run(sid, contactId);
    }
    if (digits) {
      const phone = (String(message).match(/[\d+\s-]{7,}/) || [''])[0];
      const before = String(message).split(phone)[0];
      const name = before.replace(/[^a-zA-Z ,.'-]/g, '').trim().slice(0, 60) || 'New visitor';
      db.prepare('UPDATE contacts SET phone = ?, name = ? WHERE id = ?').run(phone, name, contactId);
      db.prepare('UPDATE zuri_sessions SET contact = ? WHERE id = ?').run(phone, sid);
      db.prepare("INSERT INTO messages (user_id, contact_id, direction, body, status, read, channel) VALUES (1, ?, 'in', ?, 'received', 0, 'web')")
        .run(contactId, `[Zuri handoff] ${name} (${phone}) asks: ${String(message).slice(0, 300)}`);
      db.prepare("INSERT INTO notifications (user_id, staff_id, kind, message) VALUES (1, NULL, 'zuri_handoff', ?)")
        .run(`Human handoff requested: ${name} (${phone})`);
      db.prepare('INSERT INTO tickets (user_id, contact_id, subject, status, priority, body) VALUES (1, ?, ?, ?, ?, ?)')
        .run(contactId, `Zuri handoff: ${name}`, 'open', 'high', `${name} (${phone}) asked for a human on the website: "${String(message).slice(0, 300)}"`);
      zuriLog(sid, 'zuri', 'handoff captured');
      return { reply: `Thank you ${name.split(' ')[0]}! Your details are with the Zoria Access CRM team now, a real person will reply to you right here in this chat. You can keep asking me questions in the meantime.`, session_id: sid };
    }
    return { reply: "Of course, I'll connect you. Drop your name and phone number here (for example: Chidi 0803 123 4567) and it goes straight to the team's inbox.", session_id: sid };
  }

  const answer = recent > 25 ? zuriReply(message) : await zuriBrain(message, recent > 25 ? null : (() => {
    const hist = db.prepare("SELECT who, body FROM zuri_logs WHERE session_id = ? AND who IN ('visitor', 'zuri') AND body != 'handoff captured' ORDER BY id DESC LIMIT 8").all(sid);
    return hist.reverse().map((h) => `${h.who === 'visitor' ? 'Visitor' : 'Zuri'}: ${h.body}`).join('\n');
  })());
  zuriLog(sid, 'zuri', answer);
  return { reply: answer, session_id: sid };
});

// visitor polls for human replies made from the CRM
app.get('/zuri/session/:id', async (req, reply) => {
  const sess = db.prepare('SELECT * FROM zuri_sessions WHERE id = ?').get(req.params.id);
  if (!sess || !sess.contact_id) return reply.code(404).send({ error: 'Session not found' });
  const rows = db.prepare("SELECT id, body FROM messages WHERE user_id = 1 AND contact_id = ? AND direction = 'out' AND channel = 'web' AND id > ? ORDER BY id ASC LIMIT 20")
    .all(sess.contact_id, sess.last_out_id || 0);
  if (rows.length) db.prepare('UPDATE zuri_sessions SET last_out_id = ? WHERE id = ?').run(rows[rows.length - 1].id, sess.id);
  return { messages: rows.map((r) => ({ id: r.id, text: r.body })) };
});

app.post('/zuri/lead', async (req, reply) => {
  const { name, contact, note } = req.body || {};
  if (!name || !contact) return reply.code(400).send({ error: 'name and contact are required' });
  const info = db.prepare("INSERT INTO contacts (user_id, name, phone, email, tags, source) VALUES (1, ?, ?, ?, 'zuri-lead', 'zuri')")
    .run(name, contact.includes('@') ? null : contact, contact.includes('@') ? contact : null);
  db.prepare("INSERT INTO notifications (user_id, staff_id, kind, message) VALUES (1, NULL, 'zuri_lead', ?)")
    .run(`New Zuri lead: ${name} (${contact})${note ? ', ' + note : ''}`);
  return { ok: true, lead_id: info.lastInsertRowid };
});

// ---- Zuri admin log view (platform + org owner) ----
app.get('/zuri/logs', { preHandler: [requireAuth, (req, reply, done) => (req.user.platform || req.user.platform_only ? done() : reply.code(403).send({ error: 'Platform admins only' }))] }, async (req) => {
  const rows = db.prepare('SELECT * FROM zuri_logs ORDER BY id DESC LIMIT 100').all();
  return { logs: rows };
});

// ---- email channel inbound (placeholder webhook until SMTP/IMAP creds land) ----
app.post('/webhooks/email', async (req, reply) => {
  const { from_email, to_email, subject, text } = req.body || {};
  if (!from_email || !text) return { ok: true };
  const conn = db.prepare(`SELECT user_id FROM inbox_channels WHERE channel = 'email' AND status != 'disconnected' LIMIT 1`).get();
  if (!conn) return { ok: true };
  let contact = db.prepare('SELECT id FROM contacts WHERE user_id = ? AND email = ? LIMIT 1').get(conn.user_id, from_email);
  if (!contact) {
    const info = db.prepare("INSERT INTO contacts (user_id, name, email, tags, source) VALUES (?, ?, ?, 'lead', 'email')")
      .run(conn.user_id, from_email, from_email);
    contact = { id: info.lastInsertRowid };
  }
  db.prepare("INSERT INTO messages (user_id, contact_id, direction, body, status, read, channel) VALUES (?, ?, 'in', ?, 'received', 0, 'email')")
    .run(conn.user_id, contact.id, subject ? `${subject}. ${text}` : text);
  return { ok: true };
});

app.post('/messages/:id/read', { preHandler: requireAuth }, async (req, reply) => {
  db.prepare('UPDATE messages SET read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  return { ok: true };
});

// ---- LLM brain: optional provider key upgrades the rule-based AI; no key = deterministic fallback ----
const LLM_KEY = process.env.LLM_API_KEY || '';
const LLM_URL = process.env.LLM_API_URL || 'https://api.deepseek.com/chat/completions';
const LLM_MODEL = process.env.LLM_MODEL || 'deepseek-chat';
const LLM_DAILY_CAP = 100; // per org per day
async function askLLM(system, prompt) {
  if (!LLM_KEY) return null;
  try {
    const r = await fetch(LLM_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + LLM_KEY },
      body: JSON.stringify({ model: LLM_MODEL, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }], temperature: 0.6, max_tokens: 600 }),
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) return null;
    const j = await r.json();
    return (j.choices?.[0]?.message?.content || '').trim() || null;
  } catch { return null; }
}
const aiBudgetOk = (userId) => {
  if (!LLM_KEY) return false;
  const day = new Date().toISOString().slice(0, 10);
  const key = `ai_calls_${day}`;
  const row = db.prepare('SELECT value FROM org_settings WHERE user_id = ? AND key = ?').get(userId, key);
  const used = row ? Number(row.value) || 0 : 0;
  return used < LLM_DAILY_CAP;
};
const aiSpend = (userId) => {
  const day = new Date().toISOString().slice(0, 10);
  const key = `ai_calls_${day}`;
  db.prepare("INSERT INTO org_settings (user_id, key, value) VALUES (?, ?, '1') ON CONFLICT(user_id, key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)")
    .run(userId, key);
};

// ---- customer ledger: the single door through which any contact balance changes ----
// every naira on a customer's account must have a row here (origin, note, who, running balance)
const postLedger = (userId, contactId, direction, amount, source, sourceRef, note, createdBy, needsNote = 0) => {
  const cur = db.prepare('SELECT debt_ngn FROM contacts WHERE id = ? AND user_id = ?').get(contactId, userId);
  const prev = Number(cur?.debt_ngn || 0);
  const bal = direction === 'debit' ? prev + amount : prev - amount;
  db.prepare('INSERT INTO contact_ledger (user_id, contact_id, direction, amount_ngn, balance_after, source, source_ref, note, needs_note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(userId, contactId, direction, amount, bal, source, sourceRef || null, note || null, needsNote ? 1 : 0, createdBy || null);
  db.prepare('UPDATE contacts SET debt_ngn = ? WHERE id = ? AND user_id = ?').run(bal, contactId, userId);
  return bal;
};

// one-time, idempotent: existing contacts with a balance but no ledger rows get an opening entry
const ledgerBackfill = () => {
  const rows = db.prepare(`SELECT c.id, c.user_id, c.debt_ngn FROM contacts c WHERE c.debt_ngn != 0 AND NOT EXISTS (SELECT 1 FROM contact_ledger l WHERE l.contact_id = c.id)`).all();
  for (const r of rows) {
    db.prepare('INSERT INTO contact_ledger (user_id, contact_id, direction, amount_ngn, balance_after, source, source_ref, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(r.user_id, r.id, r.debt_ngn > 0 ? 'debit' : 'credit', Math.abs(r.debt_ngn), r.debt_ngn, 'opening_balance', null, 'Balance brought forward from previous records', 'system');
  }
  return rows.length;
};
const aiAuditLog = (userId, kind, contactId, body, source) => {
  db.prepare('INSERT INTO ai_audit (user_id, kind, contact_id, body, source) VALUES (?, ?, ?, ?, ?)')
    .run(userId, kind, contactId || null, String(body || '').slice(0, 500), source);
};

// AI draft: next best message for a contact from its state (LLM when key present, rules otherwise)
app.get('/ai/draft', { preHandler: requireAuth }, async (req, reply) => {
  const { contact_id } = req.query || {};
  if (!contact_id) return reply.code(400).send({ error: 'contact_id is required' });
  const c = db.prepare('SELECT * FROM contacts WHERE id = ? AND user_id = ?').get(contact_id, req.user.id);
  if (!c) return reply.code(404).send({ error: 'Contact not found' });
  let draft, source = 'rules';
  const first = c.company ? c.company.split(' ')[0] : c.name;
  if (aiBudgetOk(req.user.id)) {
    const sys = 'You are a polite Nigerian B2B sales assistant drafting WhatsApp follow-ups. Keep it short, warm, professional, no emojis, no em dashes. Never invent prices, dates or facts not given.';
    const prompt = `Contact: ${c.company || c.name} (status: ${c.status}). Outstanding debt: ₦${Number(c.debt_ngn || 0).toLocaleString()}. Deal value: ₦${Number(c.deal_value_ngn || 0).toLocaleString()}. Next action: ${c.next_action || 'none'}. Write the next best follow-up message.`;
    const llm = await askLLM(sys, prompt);
    if (llm) { draft = llm; source = 'llm'; aiSpend(req.user.id); }
  }
  if (!draft) {
    if (c.debt_ngn > 0) {
      draft = `Hello ${first}, this is a gentle reminder from your records: a balance of ₦${Number(c.debt_ngn).toLocaleString()} is still outstanding. Kindly confirm when payment can be made. Thank you!`;
    } else if (c.status === 'proposal_sent') {
      draft = `Hi ${first}, just following up on the proposal I sent. Happy to walk you through the tier that suits your needs, 15 minutes is all I would need. Would this week work for a call?`;
    } else if (c.status === 'won') {
      draft = `Hello ${first}, thank you for partnering with us! Your order is confirmed, delivery details are on the way.`;
    } else {
      draft = `Hello ${first}, hope business is going well. Just checking in, is there anything we can support you with this week?`;
    }
  }
  aiAuditLog(req.user.id, 'draft', c.id, draft, source);
  return { contact_id: c.id, draft, source };
});

app.get('/ai/audit', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.dept) return reply.code(403).send({ error: 'Owner only' });
  const rows = db.prepare(`SELECT a.*, c.company, c.name AS contact_name FROM ai_audit a LEFT JOIN contacts c ON c.id = a.contact_id
    WHERE a.user_id = ? ORDER BY a.id DESC LIMIT 60`).all(req.user.id);
  return { rows };
});

app.get('/products', { preHandler: requireAuth }, async (req) => {
  const rows = db.prepare('SELECT * FROM products WHERE user_id = ? ORDER BY category, name').all(req.user.id);
  const products = rows.map((p) => ({ ...p, low: p.stock <= p.low_stock_at, margin: p.unit_price > 0 ? Math.round(((p.unit_price - p.unit_cost) / p.unit_price) * 100) : 0 }));
  const stock_value = products.reduce((s, p) => s + p.stock * p.unit_cost, 0);
  const raw_value = products.filter((p) => (p.type || 'finished') === 'raw_material').reduce((s, p) => s + p.stock * p.unit_cost, 0);
  const sell_value = products.filter((p) => (p.type || 'finished') === 'finished').reduce((s, p) => s + p.stock * p.unit_price, 0);
  const low_count = products.filter((p) => p.low).length;
  return { products, stock_value, raw_value, sell_value, low_count, total: products.length };
});

app.post('/products', { preHandler: requireAuth }, async (req, reply) => {
  const { name, sku, category, stock, low_stock_at, unit_cost, unit_price, type, unit_of_measure } = req.body || {};
  if (!name) return reply.code(400).send({ error: 'Product name is required' });
  const info = db.prepare('INSERT INTO products (user_id, name, sku, category, stock, low_stock_at, unit_cost, unit_price, type, unit_of_measure) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(req.user.id, name, sku || null, category || 'General', Number(stock) || 0, Number(low_stock_at) || 5, Number(unit_cost) || 0, Number(unit_price) || 0, type === 'raw_material' ? 'raw_material' : 'finished', unit_of_measure || null);
  checkLowStock(req.user.id, db.prepare('SELECT * FROM products WHERE id = ?').get(info.lastInsertRowid));
  return { product: db.prepare('SELECT * FROM products WHERE id = ?').get(info.lastInsertRowid) };
});

app.put('/products/:id', { preHandler: requireAuth }, async (req, reply) => {
  const existing = db.prepare('SELECT * FROM products WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!existing) return reply.code(404).send({ error: 'Product not found' });
  const { name, sku, category, stock, low_stock_at, unit_cost, unit_price, type, unit_of_measure } = req.body || {};
  // ledger consistency: any manual stock change on the product form becomes an adjustment movement
  if (stock !== undefined && Number(stock) !== Number(existing.stock)) {
    const delta = Number(stock) - Number(existing.stock);
    stockMove(req.user.id, existing.id, delta > 0 ? 'in' : 'out', Math.abs(delta), 'adjustment', null, null,
      `Manual stock correction ${delta > 0 ? '+' : ''}${delta} (edited on product form)`, req.user.staff_id);
  }
  db.prepare('UPDATE products SET name = ?, sku = ?, category = ?, stock = ?, low_stock_at = ?, unit_cost = ?, unit_price = ?, type = ?, unit_of_measure = ? WHERE id = ? AND user_id = ?')
    .run(name ?? existing.name, sku ?? existing.sku, category ?? existing.category, Number(stock ?? existing.stock), Number(low_stock_at ?? existing.low_stock_at), Number(unit_cost ?? existing.unit_cost), Number(unit_price ?? existing.unit_price), type ?? existing.type, unit_of_measure ?? existing.unit_of_measure, req.params.id, req.user.id);
  checkLowStock(req.user.id, db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id));
  return { product: db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id) };
});

app.delete('/products/:id', { preHandler: requireAuth }, async (req, reply) => {
  const existing = db.prepare('SELECT id FROM products WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!existing) return reply.code(404).send({ error: 'Product not found' });
  db.prepare('DELETE FROM products WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  return { ok: true };
});

app.get('/tickets', { preHandler: requireAuth }, async (req) => {
  const rows = db.prepare(`
    SELECT t.*, c.company, c.name FROM tickets t
    LEFT JOIN contacts c ON c.id = t.contact_id
    WHERE t.user_id = ? ORDER BY CASE t.priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, t.id DESC`).all(req.user.id);
  const counts = { open: 0, pending: 0, closed: 0 };
  for (const t of rows) counts[t.status] = (counts[t.status] || 0) + 1;
  return { tickets: rows, counts };
});

app.post('/tickets', { preHandler: requireAuth }, async (req, reply) => {
  const { subject, status, priority, contact_id } = req.body || {};
  if (!subject) return reply.code(400).send({ error: 'Ticket subject is required' });
  const info = db.prepare('INSERT INTO tickets (user_id, contact_id, subject, status, priority) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, contact_id || null, subject, status || 'open', priority || 'medium');
  return { ticket: db.prepare('SELECT * FROM tickets WHERE id = ?').get(info.lastInsertRowid) };
});

app.put('/tickets/:id', { preHandler: requireAuth }, async (req, reply) => {
  const existing = db.prepare('SELECT * FROM tickets WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!existing) return reply.code(404).send({ error: 'Ticket not found' });
  const { subject, status, priority, contact_id } = req.body || {};
  db.prepare('UPDATE tickets SET subject = ?, status = ?, priority = ?, contact_id = ? WHERE id = ? AND user_id = ?')
    .run(subject ?? existing.subject, status ?? existing.status, priority ?? existing.priority, contact_id ?? existing.contact_id, req.params.id, req.user.id);
  return { ticket: db.prepare('SELECT * FROM tickets WHERE id = ?').get(req.params.id) };
});

app.post('/tickets/:id/reply', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  const t = db.prepare('SELECT * FROM tickets WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!t) return reply.code(404).send({ error: 'Ticket not found' });
  const body = String(req.body?.body || '').trim().slice(0, 500);
  if (!body) return reply.code(400).send({ error: 'Reply text is required' });
  const who = req.user.staff_name || req.user.name || 'Support';
  const next = `${t.body || ''}\n[Reply · ${who}] ${body}`;
  db.prepare('UPDATE tickets SET body = ?, status = ? WHERE id = ?').run(next, t.status === 'open' ? 'pending' : t.status, t.id);
  return { ticket: db.prepare('SELECT * FROM tickets WHERE id = ?').get(t.id) };
});

app.delete('/tickets/:id', { preHandler: requireAuth }, async (req, reply) => {
  const existing = db.prepare('SELECT id FROM tickets WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!existing) return reply.code(404).send({ error: 'Ticket not found' });
  db.prepare('DELETE FROM tickets WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  return { ok: true };
});

// ---- FX: live naira rates with fallback (never blocks invoicing) ----
const FX_CURRENCIES = ['NGN', 'USD', 'EUR', 'GBP'];
const FX_FALLBACK = { USD: 1350, EUR: 1486, GBP: 1780 };
// Revenue stream: processing fee on foreign-currency conversion (of invoice total)
const FX_FEE_RATE = Number(process.env.FX_FEE_RATE || 0.015);
let FX_CACHE = { rates: null, at: 0, source: 'fallback' };
async function fxRates() {
  if (FX_CACHE.rates && Date.now() - FX_CACHE.at < 10 * 60 * 1000) return FX_CACHE;
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(8000) });
    const d = await res.json();
    if (d.result === 'success' && d.rates?.NGN) {
      const ngnPerUsd = d.rates.NGN;
      FX_CACHE = {
        rates: { USD: ngnPerUsd, EUR: ngnPerUsd / d.rates.EUR, GBP: ngnPerUsd / d.rates.GBP },
        at: Date.now(),
        source: 'live',
      };
      return FX_CACHE;
    }
  } catch { /* fall back silently */ }
  return { rates: FX_FALLBACK, at: FX_CACHE.at, source: 'fallback' };
}

app.get('/fx', async () => {
  const { rates, source, at } = await fxRates();
  return { base: 'NGN', rates, source, fetched_at: new Date(at).toISOString() };
});

// ---- invoicing ----
const invStatus = (inv) => (inv.status === 'sent' && inv.due_date < new Date().toISOString().slice(0, 10) ? 'overdue' : inv.status);

// invoice visibility: dept leads + admin + HR + CEO see everything; sales reps see only
// their own customers' invoices once delivery has happened (status sent/paid/overdue)
const invoiceAdmin = (u) => {
  if (!u.dept) return true; // owner / CEO
  if (u.dept === 'hr' || u.dept === 'account') return true;
  if (u.staff_id) {
    const s = db.prepare('SELECT role FROM staff WHERE id = ?').get(u.staff_id);
    if (s && /lead|head|manager/i.test(s.role || '')) return true; // department lead
  }
  return false;
};
const visibleInvoices = (req) => {
  const rows = db.prepare(`
    SELECT i.*, c.company, c.name, c.staff_id AS contact_staff FROM invoices i
    JOIN contacts c ON c.id = i.contact_id
    WHERE i.user_id = ? ORDER BY i.id DESC`).all(req.user.id)
    .map((i) => ({ ...i, status: invStatus(i) }));
  if (invoiceAdmin(req.user)) return rows;
  if (req.user.dept === 'sales') {
    return rows.filter((i) => i.contact_staff === req.user.staff_id && ['sent', 'paid', 'overdue'].includes(i.status));
  }
  return [];
};

app.get('/invoices', { preHandler: requireAuth }, async (req) => {
  const invoices = visibleInvoices(req);
  const counts = { draft: 0, sent: 0, paid: 0, overdue: 0 };
  let receivables = 0;
  for (const i of invoices) {
    counts[i.status] = (counts[i.status] || 0) + 1;
    if (i.status === 'sent' || i.status === 'overdue') receivables += i.ngn_total || i.total;
  }
  return { invoices, counts, receivables };
});

app.get('/invoices/:id', { preHandler: requireAuth }, async (req, reply) => {
  const inv = db.prepare('SELECT i.*, c.company, c.name, c.phone, c.email, c.staff_id AS contact_staff FROM invoices i JOIN contacts c ON c.id = i.contact_id WHERE i.id = ? AND i.user_id = ?').get(req.params.id, req.user.id);
  if (!inv) return reply.code(404).send({ error: 'Invoice not found' });
  // enforce the same visibility rule as the list
  const vis = invoiceAdmin(req.user)
    || (req.user.dept === 'sales' && inv.contact_staff === req.user.staff_id && ['sent', 'paid', 'overdue'].includes(invStatus(inv)));
  if (!vis) return reply.code(403).send({ error: 'You can only see your own delivered invoices' });
  const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(inv.id);
  return { invoice: { ...inv, status: invStatus(inv) }, items, pay_link: `/pay.html?token=${inv.pay_token}` };
});

// edit a draft invoice: due date, currency, or full line-item replacement (totals recomputed)
app.put('/invoices/:id', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.dept && !['account', 'hr'].includes(req.user.dept)) {
    return reply.code(403).send({ error: 'Only admin or accounts can edit invoices.' });
  }
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!inv) return reply.code(404).send({ error: 'Invoice not found' });
  if (inv.status !== 'draft') return reply.code(400).send({ error: 'Only draft invoices can be edited. Void/re-issue after sending.' });
  const { due_date, items, currency } = req.body || {};
  const cur = (currency || inv.currency || 'NGN').toUpperCase();
  if (!FX_CURRENCIES.includes(cur)) return reply.code(400).send({ error: `Unsupported currency: ${cur}` });
  const r2 = (n) => Math.round(n * 100) / 100;
  const fxNow = await fxRates();
  const rate = cur === 'NGN' ? 1 : (inv.currency === cur && inv.fx_rate ? inv.fx_rate : (fxNow.rates[cur] || FX_FALLBACK[cur]));
  // currency switching: stored amounts convert between naira and the chosen currency
  const switchFactor = cur === inv.currency ? 1 : (cur === 'NGN' ? inv.fx_rate : 1 / rate);
  let newItems = inv.items;
  if (Array.isArray(items) && items.length > 0) {
    db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(inv.id);
    for (const it of items) {
      const qty = Number(it.qty) || 0; const up = r2((Number(it.unit_price) || 0) * switchFactor);
      db.prepare('INSERT INTO invoice_items (invoice_id, description, qty, unit_price, amount, product_id) VALUES (?, ?, ?, ?, ?, ?)')
        .run(inv.id, it.description || 'Item', qty, up, r2(qty * up), it.product_id || null);
    }
  }
  const currentItems = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(inv.id);
  const subtotal = currentItems.reduce((s, it) => s + it.amount, 0);
  const tax = r2(subtotal * 0.075);
  const total = r2(subtotal + tax);
  // Conversion fee is NOT charged on the invoice; it applies only when payment is processed via the CRM.
  const feeRate = 0;
  const fee = 0;
  db.prepare('UPDATE invoices SET due_date = ?, currency = ?, fx_rate = ?, fee_rate = ?, fee = ?, subtotal = ?, tax = ?, total = ?, ngn_total = ? WHERE id = ? AND user_id = ?')
    .run(due_date || inv.due_date, cur, rate, feeRate, fee, subtotal, tax, total, Math.round(total * rate), inv.id, req.user.id);
  return { invoice: db.prepare('SELECT * FROM invoices WHERE id = ?').get(inv.id) };
});

app.post('/invoices', { preHandler: requireAuth }, async (req, reply) => {
  // sales reps raise orders, not invoices, only admin/accountant/HR create invoices
  if (req.user.dept && !['account', 'hr'].includes(req.user.dept)) {
    return reply.code(403).send({ error: 'Only admin or accounts can create invoices, sales reps raise orders instead.' });
  }
  const { contact_id, due_date, items, currency, apply_vat } = req.body || {};
  if (!contact_id || !Array.isArray(items) || items.length === 0) return reply.code(400).send({ error: 'contact_id, due_date and items are required' });
  const contact = db.prepare('SELECT id FROM contacts WHERE id = ? AND user_id = ?').get(contact_id, req.user.id);
  if (!contact) return reply.code(404).send({ error: 'Contact not found' });
  const cur = (currency || 'NGN').toUpperCase();
  if (!FX_CURRENCIES.includes(cur)) return reply.code(400).send({ error: `Unsupported currency: ${cur}. Use NGN, USD, EUR or GBP.` });
  const fx = await fxRates();
  const rate = cur === 'NGN' ? 1 : (fx.rates[cur] || FX_FALLBACK[cur]);
  const r2 = (n) => Math.round(n * 100) / 100;
  // foreign-currency invoices: naira prices convert into the chosen currency; books stay in naira
  const subtotal = cur === 'NGN' ? items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unit_price) || 0), 0) : items.reduce((s, it) => s + r2((Number(it.qty) || 0) * r2((Number(it.unit_price) || 0) / rate)), 0);
  const vatOn = apply_vat !== false;
  const taxRate = vatOn ? 7.5 : 0; // Nigerian VAT, optional per invoice
  const tax = vatOn ? r2(subtotal * (taxRate / 100)) : 0;
  const total = r2(subtotal + tax);
  // Conversion fee is NOT charged on the invoice; it applies only when payment is processed via the CRM.
  const feeRate = 0;
  const fee = 0;
  const grandTotal = total;
  const ngnTotal = Math.round(grandTotal * rate);
  const year = new Date().getFullYear();
  const maxRow = db.prepare("SELECT number FROM invoices WHERE number LIKE ? ORDER BY number DESC LIMIT 1").get(`INV-${year}-%`);
  const lastNum = maxRow ? (parseInt(String(maxRow.number).split('-').pop(), 10) || 0) : 0;
  const number = `INV-${year}-${String(lastNum + 1).padStart(3, '0')}`;
  const info = db.prepare('INSERT INTO invoices (user_id, contact_id, number, due_date, subtotal, tax_rate, tax, total, pay_token, currency, fx_rate, ngn_total, fee_rate, fee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(req.user.id, contact_id, number, due_date || new Date().toISOString().slice(0, 10), subtotal, taxRate, tax, total, randomUUID(), cur, rate, ngnTotal, feeRate, fee);
  for (const it of items) {
    const qty = Number(it.qty) || 0; const upRaw = Number(it.unit_price) || 0;
    const up = cur === 'NGN' ? upRaw : r2(upRaw / rate);
    db.prepare('INSERT INTO invoice_items (invoice_id, description, qty, unit_price, amount, product_id) VALUES (?, ?, ?, ?, ?, ?)')
      .run(info.lastInsertRowid, it.description || 'Item', qty, up, r2(qty * up), it.product_id || null);
  }
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(info.lastInsertRowid);
  // the invoice amount is now owed: ledger debit so the balance stays traceable
  postLedger(req.user.id, contact_id, 'debit', ngnTotal, 'invoice', number, null, req.user.name || req.user.email);
  return { invoice: inv };
});

// ---- email: Resend API first, then SMTP (configured via env; silently falls back to manual mailto) ----
const SMTP_HOST = process.env.SMTP_HOST || '';
const RESEND_KEY = process.env.RESEND_API_KEY || '';
let nodemailerMod = null;
async function sendEmail(to, subject, text) {
  if (RESEND_KEY) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: process.env.EMAIL_FROM || 'Zoria Access CRM <onboarding@resend.dev>', to: [to], subject, text }),
        signal: AbortSignal.timeout(8000),
      });
      return res.ok ? { sent: true, via: 'resend' } : { sent: false, reason: `resend ${res.status}` };
    } catch (e) {
      return { sent: false, reason: String(e.message).slice(0, 200) };
    }
  }
  if (!SMTP_HOST) return { sent: false, reason: 'smtp-not-configured' };
  try {
    if (!nodemailerMod) nodemailerMod = (await import('nodemailer')).default || (await import('nodemailer'));
    const transporter = nodemailerMod.createTransport({
      host: SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === '1',
      auth: { user: process.env.SMTP_USER || '', pass: process.env.SMTP_PASS || '' },
    });
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER || 'no-reply@zoriaaccess.ng',
      to, subject, text,
    });
    return { sent: true, via: 'smtp' };
  } catch (e) {
    return { sent: false, reason: String(e.message).slice(0, 200) };
  }
}

app.post('/invoices/:id/send', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.dept && !['account', 'hr'].includes(req.user.dept)) {
    return reply.code(403).send({ error: 'Only admin or accounts can send invoices.' });
  }
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!inv) return reply.code(404).send({ error: 'Invoice not found' });
  db.prepare("UPDATE invoices SET status = 'sent' WHERE id = ?").run(inv.id);
  db.prepare("INSERT INTO activities (user_id, contact_id, kind, channel, body) VALUES (?, ?, 'invoice', 'system', ?)")
    .run(req.user.id, inv.contact_id, `Invoice ${inv.number} (₦${Number(inv.total).toLocaleString()}) sent to customer`);
  db.prepare("UPDATE contacts SET last_contacted_at = datetime('now') WHERE id = ? AND user_id = ?").run(inv.contact_id, req.user.id);
  // auto-email the invoice when SMTP is configured
  const contact = db.prepare('SELECT * FROM contacts WHERE id = ?').get(inv.contact_id);
  const biz = db.prepare('SELECT business_name FROM users WHERE id = ?').get(req.user.id);
  const payLink = `${req.protocol}://${req.headers.host}/pay.html?token=${inv.pay_token}`;
  const email = contact?.email ? await sendEmail(contact.email,
    `Invoice ${inv.number} from ${biz?.business_name || 'Zoria Access CRM'}`,
    `Dear ${contact.name || 'Customer'},\n\nPlease find your invoice ${inv.number} (${inv.currency} ${Number(inv.total).toLocaleString()}) from ${biz?.business_name || 'us'}.\n\nPay online: ${payLink}\n\nThank you for your business.`) : { sent: false, reason: 'no-contact-email' };
  return { invoice: db.prepare('SELECT * FROM invoices WHERE id = ?').get(inv.id), pay_link: `/pay.html?token=${inv.pay_token}`, email };
});

app.post('/invoices/:id/paid', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.dept && !['account', 'hr'].includes(req.user.dept)) {
    return reply.code(403).send({ error: 'Only admin or accounts can mark invoices paid.' });
  }
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!inv) return reply.code(404).send({ error: 'Invoice not found' });
  if (inv.status === 'paid') return reply.code(400).send({ error: 'This invoice is already paid. Nothing to do.' });
  // stock deduction for standalone invoices: goods certainly left once payment lands (order-flow invoices deducted at delivery)
  if (!inv.stock_moved) {
    const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? AND product_id IS NOT NULL').all(inv.id);
    for (const it of items) {
      if (!(Number(it.qty) > 0)) continue;
      const onHand = db.prepare('SELECT stock FROM products WHERE id = ?').get(it.product_id)?.stock ?? 0;
      const note = Number(it.qty) > onHand ? `Insufficient stock at payment (had ${onHand}), investigate` : null;
      stockMove(inv.user_id, it.product_id, 'out', Number(it.qty), 'sale', 'invoice', inv.id, note, req.user.staff_id);
    }
    db.prepare('UPDATE invoices SET stock_moved = 1 WHERE id = ?').run(inv.id);
  }
  db.prepare("UPDATE invoices SET status = 'paid' WHERE id = ?").run(inv.id);
  walletMove(inv.user_id, 'in', inv.ngn_total || inv.total, 'payment', 'invoice', inv.id, `Invoice ${inv.number} payment`, req.user.staff_id, 'completed');
  db.prepare("INSERT INTO activities (user_id, contact_id, kind, channel, body) VALUES (?, ?, 'invoice', 'system', ?)")
    .run(req.user.id, inv.contact_id, `Invoice ${inv.number} (${inv.currency} ${Number(inv.total).toLocaleString()} ≈ ₦${Number(inv.ngn_total || inv.total).toLocaleString()}) paid ✅`);
  postLedger(inv.user_id, inv.contact_id, 'credit', inv.ngn_total || inv.total, 'payment', inv.number, 'Payment recorded', req.user.name || req.user.email);
  return { invoice: db.prepare('SELECT * FROM invoices WHERE id = ?').get(inv.id) };
});

// ---- public pay page (no auth; token is unguessable) ----
const PAYSTACK_KEY = process.env.PAYSTACK_SECRET_KEY || '';
const paystackEnabled = () => !!PAYSTACK_KEY;

app.get('/pay/:token', async (req, reply) => {
  const inv = db.prepare(`
    SELECT i.*, c.company, c.name, u.email AS biz_email FROM invoices i
    JOIN contacts c ON c.id = i.contact_id
    JOIN users u ON u.id = i.user_id
    WHERE i.pay_token = ?`).get(req.params.token);
  if (!inv) return reply.code(404).send({ error: 'Invoice link not found' });
  const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(inv.id);
  // Conversion fee applies only when payment is processed through the CRM (foreign-currency invoices).
  const fee = inv.currency !== 'NGN' ? Math.round(inv.total * FX_FEE_RATE * 100) / 100 : 0;
  return {
    invoice: { id: inv.id, number: inv.number, company: inv.company || inv.name, status: inv.status, issue_date: inv.issue_date, due_date: inv.due_date, subtotal: inv.subtotal, tax: inv.tax, total: inv.total, fee, fee_rate: fee > 0 ? FX_FEE_RATE : 0, currency: inv.currency, fx_rate: inv.fx_rate, ngn_total: inv.ngn_total || inv.total },
    items,
    demo: !paystackEnabled(),
  };
});

app.post('/pay/:token/initialize', async (req, reply) => {
  if (!paystackEnabled()) return reply.code(503).send({ error: 'Paystack is not configured. Use demo-pay.' });
  const inv = db.prepare('SELECT i.*, u.email AS biz_email FROM invoices i JOIN users u ON u.id = i.user_id WHERE i.pay_token = ?').get(req.params.token);
  if (!inv) return reply.code(404).send({ error: 'Invoice link not found' });
  if (inv.status === 'paid') return reply.code(400).send({ error: 'Invoice already paid' });
  // Naira invoices settle in NGN; foreign-currency invoices settle in USD on Paystack's rails.
  // The FX conversion fee is applied here, at payment time, never on the invoice itself.
  const fxFee = inv.currency !== 'NGN' ? Math.round(inv.total * FX_FEE_RATE * 100) / 100 : 0;
  const grand = inv.total + fxFee;
  let payCurrency = 'NGN';
  let amount = Math.round(grand * 100); // kobo
  if (inv.currency !== 'NGN') {
    payCurrency = 'USD';
    const { rates } = await fxRates();
    const usdRate = rates.USD || FX_FALLBACK.USD;
    amount = Math.round((grand * (inv.fx_rate || 1) / usdRate) * 100); // cents
  }
  const body = JSON.stringify({
    email: inv.biz_email,
    amount,
    currency: payCurrency,
    metadata: { invoice_id: inv.id, pay_token: inv.pay_token, invoice_currency: inv.currency },
    callback_url: `${req.headers.origin || ''}/pay.html?token=${inv.pay_token}`,
  });
  const res = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: { Authorization: `Bearer ${PAYSTACK_KEY}`, 'Content-Type': 'application/json' },
    body,
  });
  const data = await res.json();
  if (!data.status) return reply.code(502).send({ error: data.message || 'Paystack error' });
  return { authorization_url: data.data.authorization_url, reference: data.data.reference };
});

// DEMO ONLY: auto-marks the invoice paid. Refuses to run when Paystack is configured.
app.post('/pay/:token/demo-pay', async (req, reply) => {
  if (paystackEnabled()) return reply.code(403).send({ error: 'Demo pay disabled, Paystack is live.' });
  const inv = db.prepare('SELECT * FROM invoices WHERE pay_token = ?').get(req.params.token);
  if (!inv) return reply.code(404).send({ error: 'Invoice link not found' });
  if (inv.status === 'paid') return reply.code(400).send({ error: 'Invoice already paid' });
  db.prepare("UPDATE invoices SET status = 'paid' WHERE id = ?").run(inv.id);
  db.prepare("INSERT INTO activities (user_id, contact_id, kind, channel, body) VALUES (?, ?, 'invoice', 'system', ?)")
    .run(inv.user_id, inv.contact_id, `Invoice ${inv.number} (${inv.currency} ${Number(inv.total).toLocaleString()} ≈ ₦${Number(inv.ngn_total || inv.total).toLocaleString()}) paid via pay link (demo)`);
  postLedger(inv.user_id, inv.contact_id, 'credit', inv.ngn_total || inv.total, 'pay_link', inv.number, 'Paid via pay link (demo)', 'system');
  return { ok: true, status: 'paid', demo: true };
});

// Paystack webhook (HMAC-SHA512 of raw body with the secret key)
app.post('/webhooks/paystack', async (req, reply) => {
  if (!paystackEnabled()) return reply.code(503).send({ error: 'Paystack not configured' });
  const sig = req.headers['x-paystack-signature'];
  const expected = createHmac('sha512', PAYSTACK_KEY).update(req.rawBody || '').digest('hex');
  if (!sig || sig !== expected) return reply.code(401).send({ error: 'Invalid signature' });
  const evt = req.body;
  if (evt.event === 'charge.success') {
    const meta = evt.data?.metadata || {};
    if (meta.invoice_id) {
      const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(meta.invoice_id);
      if (inv && inv.status !== 'paid') {
        db.prepare("UPDATE invoices SET status = 'paid' WHERE id = ? AND status != 'paid'").run(meta.invoice_id);
        postLedger(inv.user_id, inv.contact_id, 'credit', inv.ngn_total || inv.total, 'pay_link', inv.number, 'Paid via Paystack', 'system');
      }
    }
  }
  return { ok: true };
});

// ---- invoice PDF download ----
const CUR_SYMBOL = { NGN: '₦', USD: '$', EUR: '€', GBP: '£' };
const BRAND_DARK = '#0F2319';
const BRAND_ACCENT = '#E86425';
app.get('/invoices/:id/pdf', { preHandler: requireAuth }, async (req, reply) => {
  const inv = db.prepare('SELECT i.*, c.company, c.name, c.phone, c.email, u.name AS biz_name, u.business_name, u.address, u.phone AS biz_phone, u.account_number, u.bank_name, u.logo FROM invoices i JOIN contacts c ON c.id = i.contact_id JOIN users u ON u.id = i.user_id WHERE i.id = ? AND i.user_id = ?').get(req.params.id, req.user.id);
  if (!inv) return reply.code(404).send({ error: 'Invoice not found' });
  const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(inv.id);
  const cur = inv.currency;
  const sym = CUR_SYMBOL[cur] || '₦';
  const money = (n) => `${sym}${Number(n).toLocaleString()}`;
  const biz = inv.business_name || inv.biz_name || 'Zoria Access CRM Business';
  const grand = inv.total + (inv.fee || 0);

  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `Invoice ${inv.number}` } });
  // DejaVu Sans carries the ₦ (U+20A6) and other currency glyphs that Helvetica lacks
  doc.registerFont('Body', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf');
  doc.registerFont('BodyBold', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf');
  reply.header('Content-Type', 'application/pdf');
  reply.header('Content-Disposition', `attachment; filename="${inv.number}.pdf"`);
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  // ---- header band ----
  doc.rect(0, 0, 595.28, 118).fill(BRAND_DARK);
  // logo on the band (white backing pill so any logo reads; original aspect ratio, never distorted)
  let logoX = 0;
  if (inv.logo) {
    const lp = path.join(LOGO_DIR, inv.logo);
    if (fs.existsSync(lp)) {
      try {
        doc.rect(40, 24, 66, 66).fill('#FFFFFF');
        const dims = doc.openImage(lp);
        const scale = Math.min(54 / dims.width, 54 / dims.height);
        const w = dims.width * scale; const h = dims.height * scale;
        doc.image(lp, 46 + (54 - w) / 2, 30 + (54 - h) / 2, { width: w, height: h });
        logoX = 118;
      } catch { /* logo unreadable, continue without it */ }
    }
  }
  doc.fillColor('#FFFFFF');
  doc.fontSize(15).font('BodyBold').text(biz.toUpperCase(), 40 + logoX, 30, { width: 300, characterSpacing: 1 });
  doc.fontSize(8.5).font('Body').fillColor('#BFE3EA');
  const headerLines = [inv.address, inv.biz_phone, 'Lagos, Nigeria'].filter(Boolean).join('  ·  ');
  doc.text(headerLines, 40 + logoX, 52, { width: 340 });
  doc.fontSize(26).font('BodyBold').fillColor(BRAND_ACCENT).text('INVOICE', 355, 26, { width: 200, align: 'right', characterSpacing: 2 });
  doc.fontSize(9).font('Body').fillColor('#FFFFFF');
  doc.text(inv.number, 355, 62, { width: 200, align: 'right' });
  doc.text(`Issued ${inv.issue_date}   ·   Due ${inv.due_date}`, 355, 76, { width: 200, align: 'right' });
  const statusLabel = invStatus(inv).toUpperCase();
  doc.font('BodyBold').fillColor(invStatus(inv) === 'paid' ? '#7BE0A8' : BRAND_ACCENT).text(statusLabel, 355, 92, { width: 200, align: 'right' });

  // ---- bill to ----
  doc.rect(40, 138, 250, 64).fill('#F4F1EA');
  doc.fillColor(BRAND_DARK).fontSize(8).font('BodyBold').text('BILL TO', 52, 148);
  doc.font('Body').fontSize(11);
  doc.text(inv.company || inv.name, 52, 164);
  doc.fontSize(8.5).fillColor('#555');
  doc.text([inv.phone, inv.email].filter(Boolean).join('  ·  '), 52, 181);

  // ---- items table ----
  const top = 226;
  doc.rect(40, top, 515.28, 20).fill(BRAND_DARK);
  doc.fontSize(8.5).font('BodyBold').fillColor('#FFFFFF');
  doc.text('DESCRIPTION', 52, top + 6, { width: 260 });
  doc.text('QTY', 320, top + 6, { width: 34, align: 'right' });
  doc.text('UNIT PRICE', 360, top + 6, { width: 80, align: 'right' });
  doc.text('AMOUNT', 450, top + 6, { width: 93, align: 'right' });
  let y = top + 20;
  doc.font('Body').fillColor('#222').fontSize(9.5);
  for (const it of items) {
    if (y > 620) { doc.addPage(); y = 40; }
    doc.rect(40, y, 515.28, 24).fill('#FAF8F3');
    doc.fillColor('#222').text(it.description, 52, y + 7, { width: 260 });
    doc.text(String(it.qty), 320, y + 7, { width: 34, align: 'right' });
    doc.text(money(it.unit_price), 360, y + 7, { width: 80, align: 'right' });
    doc.text(money(it.amount), 450, y + 7, { width: 93, align: 'right' });
    y += 24;
  }
  y += 10;

  // ---- totals ----
  const t = (label, val, opts = {}) => {
    doc.font(opts.bold ? 'BodyBold' : 'Body').fontSize(opts.bold ? 12 : 9.5).fillColor(opts.color || '#222');
    doc.text(label, 300, y, { width: 140, align: 'right' });
    doc.text(val, 450, y, { width: 93, align: 'right' });
    y += opts.bold ? 24 : 18;
  };
  t('Subtotal', money(inv.subtotal));
  if (inv.tax > 0) t('VAT (7.5%)', money(inv.tax));
  else t('VAT', 'Not applicable');
  doc.rect(300, y - 4, 243, 26).fill(BRAND_DARK);
  doc.fillColor('#FFFFFF').font('BodyBold').fontSize(12).text('TOTAL', 310, y + 4, { width: 130, align: 'right' });
  doc.text(money(grand), 450, y + 4, { width: 80, align: 'right' });
  y += 34;
  if (cur !== 'NGN') {
    doc.font('Body').fontSize(8.5).fillColor('#555')
      .text(`Naira equivalent @ ${Number(inv.fx_rate).toLocaleString()} ≈ ₦${Number(inv.ngn_total).toLocaleString()}`, 300, y, { width: 243, align: 'right' });
    y += 16;
  }

  // ---- payment details ----
  doc.rect(40, y + 6, 515.28, 74).fill('#F4F1EA');
  doc.fillColor(BRAND_DARK).fontSize(8).font('BodyBold').text('HOW TO PAY', 52, y + 14);
  doc.font('Body').fontSize(9.5).fillColor('#333');
  if (inv.account_number) {
    doc.text(`Bank transfer: ${inv.bank_name || 'Bank'}  ·  ${inv.account_number}  ·  ${biz}`, 52, y + 30);
  } else {
    doc.text(`Bank transfer to ${biz} (account details on request).`, 52, y + 30);
  }
  doc.fontSize(8.5).fillColor('#555').text('Or pay online using the secure payment link sent with this invoice.', 52, y + 46);
  y += 94;

  doc.fillColor(BRAND_ACCENT).rect(0, 800, 595.28, 3).fill(BRAND_ACCENT);
  doc.fontSize(8).fillColor('#888').font('Body')
    .text('Powered by Zoria Access CRM', 40, 808, { width: 515, align: 'center' });

  doc.end();
  return reply.send(await done);
});

// ---- feedback (conversation/call notes) ----
app.get('/feedback', { preHandler: requireAuth }, async (req) => {
  const rows = db.prepare(`
    SELECT f.*, c.company, c.name FROM feedback f
    LEFT JOIN contacts c ON c.id = f.contact_id
    WHERE f.user_id = ? ORDER BY f.id DESC LIMIT 100`).all(req.user.id);
  return { feedback: rows };
});

app.post('/feedback', { preHandler: requireAuth }, async (req, reply) => {
  const { contact_id, body } = req.body || {};
  if (!body) return reply.code(400).send({ error: 'Feedback text is required' });
  const info = db.prepare('INSERT INTO feedback (user_id, contact_id, body) VALUES (?, ?, ?)')
    .run(req.user.id, contact_id || null, body);
  db.prepare('INSERT INTO activities (user_id, contact_id, kind, channel, body) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, contact_id || null, 'feedback', 'manual', body);
  return { feedback: db.prepare('SELECT * FROM feedback WHERE id = ?').get(info.lastInsertRowid) };
});

app.delete('/feedback/:id', { preHandler: requireAuth }, async (req, reply) => {
  const existing = db.prepare('SELECT id FROM feedback WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!existing) return reply.code(404).send({ error: 'Feedback not found' });
  db.prepare('DELETE FROM feedback WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  return { ok: true };
});

// ---- sales pipeline stages ----
app.get('/pipeline', { preHandler: requireAuth }, async (req) => {
  const stages = ['lead', 'contacted', 'qualified', 'proposal_sent', 'negotiation', 'won', 'lost'];
  const rows = db.prepare('SELECT * FROM contacts WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  const out = stages.map((s) => ({
    stage: s,
    contacts: rows.filter((c) => c.status === s),
    count: rows.filter((c) => c.status === s).length,
    value: rows.filter((c) => c.status === s).reduce((sum, c) => sum + (c.deal_value_ngn || 0), 0),
  }));
  return { stages: out, total: rows.length, pipeline_value: rows.reduce((s, c) => s + (c.deal_value_ngn || 0), 0) };
});

// ---- AI reporting engine (rule-based; compiled on prompt) ----
app.get('/ai/report', { preHandler: requireAuth }, async (req, reply) => {
  const { period, scope } = req.query || {};
  const days = { daily: 1, weekly: 7, monthly: 30, quarterly: 90, biannual: 182, year: 365 }[period] || 1;
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const uid = req.user.id;
  const q = (sql, ...p) => db.prepare(sql).all(...p);
  const scopes = scope ? [scope] : ['sales', 'support', 'account'];
  const sections = [];
  for (const s of scopes) {
    if (s === 'sales') {
      const activities = q('SELECT * FROM activities WHERE user_id = ? AND created_at >= ? ORDER BY id DESC', uid, since);
      const invs = q('SELECT * FROM invoices WHERE user_id = ? AND created_at >= ?', uid, since);
      const fbs = q('SELECT * FROM feedback WHERE user_id = ? AND created_at >= ?', uid, since);
      const pipe = q('SELECT status, COUNT(*) AS c, SUM(deal_value_ngn) AS v FROM contacts WHERE user_id = ? GROUP BY status', uid);
      const followups = q('SELECT COUNT(*) AS c FROM contacts WHERE user_id = ? AND next_followup_date IS NOT NULL AND next_followup_date <= ?', uid, new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)).map(r => r.c)[0] || 0;
      sections.push({
        scope: 'sales',
        title: '📈 Sales',
        summary: [
          `${activities.length} activities logged`,
          `${invs.length} invoices (${invs.filter((i) => i.status === 'paid').length} paid, ${invs.filter((i) => i.status === 'sent' || i.status === 'overdue').length} outstanding)`,
          `${fbs.length} conversation feedback notes`,
          `Pipeline: ${pipe.map((p) => `${p.status.replace('_', ' ')} ${p.c}`).join(' · ')}`,
          `${followups} follow-ups due in the next 7 days`,
        ],
        rows: activities.map((a) => ({ body: a.body, at: a.created_at })).slice(0, 10),
      });
    } else if (s === 'support') {
      const tkts = q('SELECT * FROM tickets WHERE user_id = ? AND created_at >= ?', uid, since);
      const msgs = q('SELECT * FROM messages WHERE user_id = ? AND created_at >= ?', uid, since);
      const counts = { open: tkts.filter((t) => t.status === 'open').length, pending: tkts.filter((t) => t.status === 'pending').length, closed: tkts.filter((t) => t.status === 'closed').length };
      sections.push({
        scope: 'support',
        title: '🛟 Support',
        summary: [
          `${tkts.length} tickets (${counts.open} open, ${counts.pending} pending, ${counts.closed} closed)`,
          `${msgs.length} WhatsApp messages (${msgs.filter((m) => m.direction === 'in').length} in, ${msgs.filter((m) => m.direction === 'out').length} out)`,
        ],
        rows: tkts.map((t) => ({ body: `${t.priority}: ${t.subject}`, status: t.status })).slice(0, 10),
      });
    } else if (s === 'inventory') {
      const prods = q('SELECT * FROM products WHERE user_id = ?', uid);
      const low = prods.filter((p) => p.stock <= p.low_stock_at);
      const stockValue = prods.reduce((sum, p) => sum + p.stock * p.unit_cost, 0);
      sections.push({
        scope: 'inventory',
        title: '📦 Inventory',
        summary: [
          `${prods.length} SKUs tracked · stock value ₦${Number(stockValue).toLocaleString()} (cost)`,
          `${low.length} low-stock items needing reorder`,
        ],
        rows: low.map((p) => ({ body: `${p.name}, ${p.stock} left (alert at ${p.low_stock_at})`, status: 'low' })).slice(0, 10),
      });
    } else if (s === 'account') {
      const invsAll = q('SELECT * FROM invoices WHERE user_id = ?', uid);
      const fees = invsAll.filter((i) => i.status === 'paid' && i.fee > 0).reduce((sum, i) => sum + i.fee, 0);
      const feesNgn = invsAll.filter((i) => i.status === 'paid' && i.fee > 0).reduce((sum, i) => sum + (i.fee > 0 ? (i.ngn_total || i.total) * (i.fee / (i.total + i.fee)) : 0), 0);
      const receivables = invsAll.filter((i) => i.status === 'sent' || i.status === 'overdue').reduce((s, i) => s + (i.ngn_total || i.total), 0);
      sections.push({
        scope: 'account',
        title: '👤 Account & Billing',
        summary: [
          `Conversion fees earned (paid invoices): ₦${Number(feesNgn).toLocaleString()}`,
          `Receivables outstanding: ₦${Number(receivables).toLocaleString()}`,
          `Paystack: ${paystackEnabled() ? 'live' : 'demo mode'} · WhatsApp Cloud API: ${waEnabled() ? 'connected' : 'not connected'} · FX: ${FX_CACHE.source === 'live' ? 'live rates' : 'fallback rates'}`,
        ],
        rows: invsAll.filter((i) => i.status === 'paid').slice(0, 10).map((i) => ({ body: `${i.number} paid, ${i.currency} ${Number(i.total).toLocaleString()}`, status: i.currency })),
      });
    }
  }
  return { period, scope: scope || 'all', generated_at: new Date().toISOString(), since, sections };
});

// ---- account section ----
app.get('/account', { preHandler: requireAuth }, async (req) => {
  const u = db.prepare('SELECT id, name, email, business_name, address, phone, account_number, bank_name, logo, created_at FROM users WHERE id = ?').get(req.user.id);
  const invs = db.prepare('SELECT * FROM invoices WHERE user_id = ?').all(req.user.id);
  const feesEarned = invs.filter((i) => i.status === 'paid' && i.fee > 0)
    .reduce((s, i) => s + (i.ngn_total || i.total) * (i.fee / (i.total + i.fee)), 0);
  const receivables = invs.filter((i) => i.status === 'sent' || i.status === 'overdue').reduce((s, i) => s + (i.ngn_total || i.total), 0);
  const paidTotal = invs.filter((i) => i.status === 'paid').reduce((s, i) => s + (i.ngn_total || i.total), 0);
  const checklist = [
    { key: 'logo', label: 'Upload your logo', hint: 'Shows on every invoice', done: !!u.logo },
    { key: 'business_name', label: 'Company name', hint: 'Printed on invoices', done: !!u.business_name },
    { key: 'email', label: 'Email address', hint: 'Where receipts and reminders go', done: !!u.email },
    { key: 'phone', label: 'Phone number', hint: 'Customers can reach you', done: !!u.phone },
    { key: 'address', label: 'Business address', hint: 'Printed on invoices', done: !!u.address },
    { key: 'bank_name', label: 'Bank name', hint: 'Where customers pay into', done: !!u.bank_name },
    { key: 'account_number', label: 'Account number', hint: 'Printed on your invoices', done: !!u.account_number },
  ];
  return {
    user: { name: u.name, email: u.email, business_name: u.business_name, member_since: u.created_at },
    plan: 'Starter (free)',
    profile_checklist: checklist,
    profile_complete: checklist.every((i) => i.done),
    billing: {
      fees_earned_ngn: Math.round(feesEarned),
      receivables_ngn: Math.round(receivables),
      paid_total_ngn: Math.round(paidTotal),
      invoices_count: invs.length,
      foreign_invoices: invs.filter((i) => i.currency !== 'NGN').length,
    },
    integrations: {
      paystack: paystackEnabled(),
      whatsapp_cloud_api: waEnabled(),
      fx_source: FX_CACHE.source === 'live' ? 'live' : 'fallback',
      currency_fee_rate: FX_FEE_RATE,
      inbox_channels: db.prepare('SELECT channel, status FROM inbox_channels WHERE user_id = ?').all(req.user.id),
    },
  };
});

// ---- WhatsApp Cloud API (inbound webhook + real outbound send when configured) ----
const WA_TOKEN = process.env.WHATSAPP_TOKEN || '';
const WA_PHONE_ID = process.env.WHATSAPP_PHONE_NUMBER_ID || '';
const WA_VERIFY = process.env.WHATSAPP_VERIFY_TOKEN || '';
const waEnabled = () => !!(WA_TOKEN && WA_PHONE_ID && WA_VERIFY);

app.get('/webhooks/whatsapp', async (req, reply) => {
  const { 'hub.mode': mode, 'hub.verify_token': token, 'hub.challenge': challenge } = req.query || {};
  if (WA_VERIFY && mode === 'subscribe' && token === WA_VERIFY) return reply.type('text/plain').send(String(challenge));
  return reply.code(403).send('Verification failed');
});

app.post('/webhooks/whatsapp', async (req, reply) => {
  if (!waEnabled()) return reply.code(503).send({ error: 'WhatsApp Cloud API not configured' });
  for (const e of req.body?.entry || []) {
    for (const ch of e.changes || []) {
      const msg = ch.value?.messages?.[0];
      const from = ch.value?.contacts?.[0];
      if (!msg || msg.type !== 'text') continue;
      const sender = String(from?.wa_id || '');
      const contact = db.prepare("SELECT id FROM contacts WHERE REPLACE(REPLACE(REPLACE(phone, ' ', ''), '+', ''), '-', '') LIKE ? ORDER BY id LIMIT 1")
        .get(`%${sender}%`);
      if (contact) {
        db.prepare("INSERT INTO messages (user_id, contact_id, direction, body, status, read) VALUES (1, ?, 'in', ?, 'received', 0)")
          .run(contact.id, msg.text?.body || '');
      }
    }
  }
  return { ok: true };
});

// ---- company profile: address, phone, bank details, logo (owner only) ----
app.get('/org/profile', { preHandler: [requireAuth, gate('dashboard')] }, async (req) => {
  const u = db.prepare('SELECT business_name, address, phone, account_number, bank_name, logo FROM users WHERE id = ?').get(req.user.id);
  return {
    profile: {
      business_name: u?.business_name,
      address: u?.address || '',
      phone: u?.phone || '',
      account_number: u?.account_number || '',
      bank_name: u?.bank_name || '',
      logo_url: u?.logo ? `/org/logo?v=${encodeURIComponent(u.logo)}` : null,
    },
  };
});

app.put('/org/profile', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.dept) return reply.code(403).send({ error: 'Only the organization owner can edit the company profile.' });
  const { address, phone, account_number, bank_name } = req.body || {};
  db.prepare('UPDATE users SET address = ?, phone = ?, account_number = ?, bank_name = ? WHERE id = ?')
    .run(address ?? null, phone ?? null, account_number ?? null, bank_name ?? null, req.user.id);
  return { ok: true };
});

app.post('/org/logo', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.dept) return reply.code(403).send({ error: 'Only the organization owner can upload the logo.' });
  const { logo_data_url } = req.body || {};
  const file = saveLogo(logo_data_url, req.user.id);
  if (!file) return reply.code(400).send({ error: 'A valid PNG or JPG image is required.' });
  db.prepare('UPDATE users SET logo = ? WHERE id = ?').run(file, req.user.id);
  return { ok: true, logo_url: `/org/logo?v=${encodeURIComponent(file)}` };
});

// public logo route: readable by <img> tags (no auth header needed)
app.get('/org-logo/:file', async (req, reply) => {
  const f = path.basename(req.params.file);
  const p = path.join(LOGO_DIR, f);
  if (!fs.existsSync(p)) return reply.code(404).send({ error: 'Logo not found' });
  const ext = path.extname(p).slice(1);
  const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  return reply.header('Content-Type', mime).header('Cache-Control', 'public, max-age=31536000, immutable').send(fs.readFileSync(p));
});

app.get('/org/logo', async (req, reply) => {
  const token = (req.headers.authorization || '').replace('Bearer ', '') || req.query.auth || '';
  let uid = null;
  if (token) {
    try { uid = jwt.verify(token, JWT_SECRET).id; } catch { /* fallthrough */ }
  }
  if (!uid) return reply.code(404).send({ error: 'No logo uploaded' });
  const u = db.prepare('SELECT logo FROM users WHERE id = ?').get(uid);
  if (!u?.logo) return reply.code(404).send({ error: 'No logo uploaded' });
  const p = path.join(LOGO_DIR, u.logo);
  if (!fs.existsSync(p)) return reply.code(404).send({ error: 'Logo file missing' });
  const ext = path.extname(p).slice(1);
  const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  return reply.header('Content-Type', mime).header('Cache-Control', 'public, max-age=31536000, immutable').send(fs.readFileSync(p));
});

// ---- inbound desk: the owner's view of new registrations (inbound admin only) ----
app.get('/inbound/signups', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.id !== INBOUND_ADMIN_ID) return reply.code(403).send({ error: 'Inbound desk is only visible to the inbound admin.' });
  const signups = db.prepare("SELECT id, email, name, business_name, created_at, email_verified FROM users WHERE COALESCE(platform_only,0) = 0 AND COALESCE(is_guest,0) = 0 ORDER BY id DESC LIMIT 20").all();
  const pendingSync = db.prepare('SELECT COUNT(*) AS n FROM sheet_sync_queue WHERE synced = 0').get().n;
  const syncedCount = db.prepare('SELECT COUNT(*) AS n FROM sheet_sync_queue WHERE synced = 1').get().n;
  return { signups, pending_sync: pendingSync, synced_count: syncedCount };
});

// super admin sees every signup email and its verification status (platform console)
app.get('/platform/signup-emails', { preHandler: requireAuth }, async (req, reply) => {
  if (!req.user.platform_only) return reply.code(403).send({ error: 'Platform console only.' });
  const rows = db.prepare(`SELECT q.id, q.email, q.org, q.event, q.created_at, q.synced, u.email_verified
    FROM email_sync_queue q LEFT JOIN users u ON u.email = q.email ORDER BY q.id DESC LIMIT 100`).all();
  const verifiedCount = db.prepare('SELECT COUNT(*) AS n FROM users WHERE COALESCE(platform_only,0)=0 AND COALESCE(is_guest,0)=0 AND email_verified = 1').get().n;
  const pendingCount = db.prepare('SELECT COUNT(*) AS n FROM users WHERE COALESCE(platform_only,0)=0 AND COALESCE(is_guest,0)=0 AND email_verified = 0').get().n;
  return { rows, verified_count: verifiedCount, pending_count: pendingCount };
});

// ---- Zuri: the in-app AI agent for registered orgs (rule-first, LLM conversational layer) ----
const HOW_TO_INDEX = {
  'add customer': "Customers → + Add customer. If they owe you money, enter it with a note saying where the debt came from, it becomes a permanent ledger entry.",
  'add product': "Dashboard → Departments → Products → + Add product. Products power your invoices and inventory.",
  'unit of measure': "Every item has a Unit of measure dropdown beside its cost: liter, kg, gram, drum, bag, square meter, meter, cm, feet, piece, pair, set, and more. Pick the unit you buy and count that item in, and it shows on your rows as 'per drum' or 'per liter' so stock numbers always mean something real.",
  'unit measurement': "Every item has a Unit of measure dropdown beside its cost: liter, kg, gram, drum, bag, square meter, meter, cm, feet, piece, pair, set, and more. Pick the unit you buy and count that item in, and it shows on your rows as 'per drum' or 'per liter' so stock numbers always mean something real.",
  'unit cost': "Unit cost is what one unit of an item costs YOU to buy or make. Unit price is what you sell one unit for. Your margin is the difference. Both live on the item's form.",
  'stock value': "Inventory shows three value cards. Stock value (cost): everything you hold valued at what it cost you. Stock value (price): finished goods valued at selling price. Raw material value (cost): only your raw materials at cost. Together they show the worth of what you have at a glance.",
  'stock value and raw material': "The difference: Stock value (cost) prices EVERYTHING you hold at what it cost you. Stock value (price) prices your finished goods at what you sell them for. Raw material value (cost) covers only your raw materials, at cost. Together they show the worth of what you have at a glance.",
  'what is my stock worth': "Open Inventory and look at the three value cards at the top: Stock value (cost), Stock value (price) and Raw material value (cost). They update with every stock movement.",
  'raw material': "Raw materials are the inputs you buy to make your finished products: resin and pigment for paint, fabric and thread for fashion, ingredients for catering, leather and soles for shoes. They live under the Raw materials tab in Inventory, each with its own minimum level and alerts. Finished products are what you actually sell.",
  'recipe': "A recipe is the list of raw materials and quantities that make one unit of a finished product. Set it in Production under Recipes. Production cannot run until a product's recipe is complete.",
  'production': "Production is the paid add-on for makers and manufacturers. It gives you recipes, production runs, and automatic planning when an order needs more than you have in stock. If you can see it but it is locked, your organization has not had it switched on yet, ask the Zoria team.",
  'production blocked': "Production is blocked for a product when its recipe is not complete. Open Production, edit the recipe, add every raw material with its quantity, then plan the run again.",
  'escalation': "When you ask Zuri for a human, your question becomes a high-priority ticket in the support team's inbox immediately. The team will reach you in the app. Keep asking me questions meanwhile.",
  'human': "When you ask Zuri for a human, your question becomes a high-priority ticket in the support team's inbox immediately. The team will reach you in the app. Keep asking me questions meanwhile.",
  'production run': "A production run is one batch of a finished product you plan to make. Plan it in Production, mark it in progress while making, and Complete when done: raw materials are deducted and finished stock is added automatically.",
  'invoice': "Invoicing → + New Invoice. Pick a customer and products, VAT is optional, then share the pay link.",
  'payment': "Open the invoice → Payments → Record a payment. Accounts confirms it and the ledger credits automatically.",
  'import': "Customers → Import. Paste CSV rows (name,company,phone,email,tags,debt_ngn,debt_note).",
  'export': "Settings → Data. Download contacts, invoices or the ledger as CSV anytime.",
  'log': "Open a customer → Ledger → Log interaction. Record calls, WhatsApp chats, emails or meetings with a follow-up date and time.",
  'team': "Settings → Add staff. Give them a department and login; they only see their department's sections.",
  'logo': "Profile → Company logo → Upload. It shows on your invoices and across the app.",
  'pipeline': "The Sales Pipeline lives in the sidebar under Sell. Move deals through lead, engaged, proposal, negotiation, won.",
  'report': "Reports shows your sales, receivables, stock and performance by period, pulled live from your data.",
  'onboarding': "Every section has an onboarding guide at the top explaining what it does and what you need. Dismiss each one when you are comfortable.",
  'signup': "New registrations land on the owner's dashboard Inbound card in real time, with verified or pending status, and sync to the accounts sheet automatically.",
  'books': "Books is your basic bookkeeping on the Basic plan: a cash book for every naira in and out, bank statement import that matches itself against your payments and expenses, financial statements (P&L, cash flow, receivables, payables, stock) and a per-customer statement. It lives in the sidebar under Books.",
  'cash book': "Books → Cash book. Log every naira in and out with a date, type (in/out), amount, category, description, party and account (cash, bank or momo). Filter by month and delete a row if you entered it wrong.",
  'bank sync': "Books → Bank sync. Upload or paste your bank statement CSV (Date, Description, Amount — or Money In / Money Out — or Debit / Credit columns). Each row is matched automatically against your payments, expenses and cash book; match the leftovers by hand or ignore them.",
  'bank statement': "Books → Bank sync accepts your bank statement CSV with Date, Description and Amount columns (Money In / Money Out and Debit / Credit layouts work too). Rows that match your records are marked matched; the rest wait for you to match or ignore them.",
  'reconciliation': "Books → Bank sync is the reconciliation screen. Import the statement, and every row is compared with your payments, expenses and cash book. Auto-matched rows are marked matched; the rest show a suggested match or wait for you to pair or ignore them.",
  'statement': "Books → Statements. P&L shows revenue minus expenses per month, Cash flow shows money in and out, Receivables lists unpaid invoices, Payables lists expenses, Stock values your inventory. Pick a date range and download any of them as CSV.",
  'profit': "Books → Statements → P&L shows your profit per month: revenue (payments received) minus expenses, with totals for the period you pick.",
  'cash position': "Books shows your cash position on the dashboard snapshot and in the Books section: payments received plus cash book money in, minus expenses and money out. It is an estimate from your records, not a bank balance.",
};

// deep troubleshooting knowledge (symptom -> diagnosis + fix), evidence-based where possible
const TROUBLESHOOT_INDEX = [
  ['invoice error', "An error while saving an invoice usually means the page is running an old cached copy. Hard-refresh the browser (or log out and back in) and try again. If it still fails, the error is logged and the team can see it; say talk to a human."],
  ['receipt', "Receipts download from the invoice detail page. If a download fails, refresh the invoice and try again from the same browser session; the download needs your login."],
  ['logo', "To fix a missing or broken logo: go to Profile, upload it again as PNG, JPG or WebP. Any shape or size works, 500x500 or larger looks sharpest, and it is never distorted. It appears in the app and on your invoices."],
  ['dashboard', "The dashboard refreshes automatically every time you land on it. If a number looks stale, switch to another section and come back; if it is still wrong, log out and back in and tell me what you expected to see."],
  ['import', "CSV import lives in Customers, under Import. Columns: name, company, phone, email, tags, debt_ngn, debt_note. Balances without a note are flagged in the ledger until you explain where they came from."],
  ['ledger note', "A customer with an 'origin note missing' chip has a balance that was entered without saying where it came from. Open the customer's Ledger and fill the note; every naira stays traceable."],
  ['origin note', "A customer with an 'origin note missing' chip has a balance that was entered without saying where it came from. Open the customer's Ledger and fill the note; every naira stays traceable."],
  ['team chat', "Team Chat has # General plus one private channel per department. You only see General, your own department's channel and your direct messages. If you need a channel you cannot see, ask the owner."],
  ['wallet', "The wallet is a ledger of money in and out; real money moves through Paystack or Flutterwave. Payouts are processed by accounts. Nothing here holds your actual cash, and that keeps it licensing-safe."],
  ['home screen', "To install the app: use your browser's share menu and tap Add to Home Screen. It opens full screen like a native app. On mobile, the menu button (hamburger) top-left opens every section."],
  ["can't see", "Staff see only their department's sections. If you cannot see something, the owner can change your department in Settings. Nothing is broken, it is access control working."],
  ['currency', "Foreign-currency invoices convert naira prices at the live rate when you create the invoice. The small processing fee applies only when payment is processed through the CRM, never on the invoice itself."],
  ['dollar', "Dollar and other foreign-currency invoices convert naira prices at the live rate when you create the invoice. The small processing fee applies only when payment is processed through the CRM, never on the invoice itself."],
  ['usd', "USD and other foreign-currency invoices convert naira prices at the live rate when you create the invoice. The small processing fee applies only when payment is processed through the CRM, never on the invoice itself."],
  ['fee', "The only processing fee is the small FX fee when a foreign-currency payment is processed through the CRM. It is never charged on the invoice itself."],
  ['sync', "The accounts sheet syncs in real time, with an automatic 15-minute backup sweep. The owner's Inbound card shows the sync status. If a row looks missing, wait a moment and refresh."],
  ['slow', "If the app feels slow, it is usually the connection or an old cached copy. Refresh, and if it continues, say talk to a human with the screen name and the team will look at the server."],
  ['verification', "Email verification is required for new accounts. If the link is missing, check spam, then use Resend verification on the login screen. Verified accounts log in normally."],
  ['demo', "Demo links open a read-only guest view so visitors can browse safely. To use the full app, sign in with your own account from the main page."],
  ['stage', "Set a customer's pipeline stage from the customer form, then move them along in the Pipeline section: lead, engaged, proposal, negotiation, won."],
  ['bank import', "If a bank import row does not match anything, the amount or date differs from your records by more than a tiny rounding or a few days. Open Books → Bank sync, find the unmatched row and pair it by hand with the right cash book entry, or ignore it so it stays out of your statements."],
  ['books', "If Books is missing from your sidebar, it is switched off for your plan or organization. The owner can turn it on in Settings under feature access, or ask the Zoria Access team. Nothing is broken, it is access control working."],
  ['statement wrong', "If a Books statement looks wrong, check the date range first — statements only cover the from/to dates you pick. Revenue counts confirmed payments, expenses count the Expenses module, and the cash book adds to cash flow only. Still off? Say talk to a human."],
];

function zuriOrgReply(message, ctx) {
  const m = String(message || '').toLowerCase();
  const has = (...w) => w.some((x) => m.includes(x));
  // screen awareness: what page am I on / what can I do here
  if (has('what screen', 'where am i', 'which page', 'what is this page', 'what is this screen', 'explain this page', 'what can i do here', 'what does this page')) {
    const guides = {
      dashboard: "You're on the Dashboard: your KPIs, follow-ups due, quick actions and Zuri's reports. Use the Department pills to jump between sections.",
      customers: "You're on the Customer Book: every customer, their lead score (Hot/Warm/Cold), balances and the Ledger behind each one. Add, import or open a customer to log interactions.",
      pipeline: "You're on the Sales Pipeline: every deal by stage (lead to won). Click a customer's name to see the conversation history, use Log to record a call or message, and Advance to move stages.",
      inbox: "You're on the Inbox: all customer conversations from WhatsApp, Instagram, Messenger, TikTok and Email in one place, plus the support desk for your team. The owner also has a Zuri tab where every 'talk to a human' request lands as a ticket.",
      invoices: "You're on Invoicing: create branded invoices, add VAT, record payments and send payment links. Chasers go out automatically as due dates approach.",
      orders: "You're on Orders: sales orders with stock checks, approval chain and auto-invoicing on approval.",
      mail: "You're on Team Chat: # General, your department's channel and direct messages.",
      production: "You're on Production: recipes (what goes into each product), production runs and auto-planning when orders exceed stock. Runs are blocked until a product's recipe is complete.",
      inventory: "You're on Inventory: stock in and out, the Products and Raw materials tabs, low-stock alerts with their acknowledge buttons, and the value cards showing what your stock is worth.",
      followups: "You're on Follow-ups: what's due today, overdue items, broadcast templates and the broadcast queue.",
      reports: "You're on Reports: AI reports per period, plus team activity and the one-click AI day/week/month summaries.",
      ads: "You're on Ads Studio: plan campaigns, set budgets and see our 10% fee up front. Live delivery unlocks once your Meta connection is verified.",
      wallet: "You're on Wallet: your virtual balance and every movement in one ledger.",
      expenses: "You're on Expenses: record spending by category and see reports by period.",
      books: "You're on Books: the cash book, bank sync with automatic matching, financial statements (P&L, cash flow, receivables, payables, stock) and customer statements. Included on the Basic plan.",
      hr: "You're on HR: staff, onboarding, payroll runs, salary advances, pension, HMO and leave.",
      settings: "You're on Settings: data exports, integrations and your store link.",
      profile: "You're on your Profile: business details, logo and the checklist that feeds your invoices.",
    };
    const key = ctx.view;
    if (guides[key]) return guides[key];
    if (ctx.view === 'dashboard' && ctx.dept && ctx.dept !== 'sales') return `You're on the Dashboard, ${ctx.dept} section. The sidebar shows only what your department can access.`;
    return ctx.view ? `You're on the ${ctx.view} page. Tell me what you're trying to do and I'll walk you through it.` : "I can't see which page you're on right now (the app didn't send it). Ask me what you want to do and I'll guide you.";
  }
  // identity + brand
  if (has('who are you', 'who is zuri', 'what does zoria mean', 'meaning of zoria', 'what is zoria')) {
    return "I'm Zuri, your AI assistant inside Zoria Access CRM. And the name Zoria means dawn, pronounced Zoh-ree-ah. Together we bring your business into the light of organized systems. Ask me about your numbers, how to do anything here, or your plan.";
  }
  // general pricing / upgrade
  if (has('price', 'pricing', 'how much', 'upgrade', 'my plan', 'cost', 'subscription', 'tier')) {
    const ladder = "Our plans: Basic ₦13,999/mo (₦5,999 first month), Start ₦24,999, Grow ₦39,999, Scale ₦59,999; yearly saves 9%.";
    const upsell = ctx.tier === 'basic' ? "You are on Basic. Start (₦24,999) adds the full CRM, pipeline and WhatsApp inbox; Grow (₦39,999) adds all five channels; Scale (₦59,999) adds HR and everything unlimited." : ctx.tier === 'start' ? "You are on Start. Grow (₦39,999) adds Instagram, Messenger, TikTok and Email plus wallet; Scale (₦59,999) adds HR and unlimited everything." : ctx.tier === 'grow' ? "You are on Grow. Scale (₦59,999) adds the HR and payroll suite, Ads Studio and unlimited users." : "You are on Scale, the full platform.";
    return `${ladder} ${upsell}`;
  }
  // customer ledger / traceability
  if (has('ledger', 'how is balance', 'partial payment', 'trace', 'tracing', 'where did this amount come')) {
    return "Every naira on a customer's account is traceable in their Ledger: each entry shows where it came from (invoice, order, payment), who recorded it, and the balance after. Partial payments are recorded by reps and confirmed by accounts. Open a customer and tap Ledger to see the full trail.";
  }
  // pipeline location (moved from dashboard)
  if (has('pipeline', 'deal stage', 'kanban')) {
    return "The Sales Pipeline has its own section: look in the sidebar under Sell. Stages run lead, engaged, proposal, negotiation, won, with the total open value at the top.";
  }
  // data lookups
  if (has('owe', 'debt', 'debtor', 'who owes')) {
    const names = ctx.debtors.slice(0, 6).map((d) => `${d.company || d.name} (₦${Number(d.debt_ngn).toLocaleString()})`).join(', ');
    return ctx.debtors.length ? `Here are your customers with outstanding balances: ${names}.` : 'No customer owes you right now. Every balance is traceable in the customer Ledger.';
  }
  if (has('unpaid', 'not paid', 'pending invoice', 'receivable')) {
    return ctx.unpaid.length ? `You have ${ctx.unpaid.length} unpaid invoice(s): ${ctx.unpaid.slice(0, 5).map((i) => `${i.number} (₦${Number(i.ngn_total || i.total).toLocaleString()})`).join(', ')}.` : 'No unpaid invoices.';
  }
  if (has('stock', 'inventory level', 'low stock') && !has('value', 'worth', 'measure')) {
    return ctx.low.length ? `Low stock: ${ctx.low.slice(0, 5).map((p) => `${p.name} (${p.stock} left)`).join(', ')}.` : 'No products are low on stock.';
  }
  if (has('follow', 'due today')) {
    return ctx.followups.length ? `You have ${ctx.followups.length} follow-up(s) due: ${ctx.followups.slice(0, 5).map((f) => f.company || f.name).join(', ')}.` : 'No follow-ups due.';
  }
  if (has('wallet', 'balance', 'my money') && !has('withdraw', 'payout', 'withdrawal', 'move money', 'transfer')) {
    return `Your wallet balance is ₦${Number(ctx.wallet).toLocaleString()}.`;
  }
  // deep troubleshooting knowledge base (all key words must be present, apostrophe-safe)
  for (const [key, answer] of TROUBLESHOOT_INDEX) {
    const words = key.split(' ').filter(Boolean);
    if (words.every((w) => m.includes(w))) return answer;
  }
  // inbox / channel diagnostics
  if (has('inbox', 'whatsapp', 'instagram', 'tiktok', 'messenger', 'channel')) {
    if (ctx.tier === 'basic') return `Your Basic plan doesn't include inbox channels. Upgrade to Start (₦24,999/mo) for WhatsApp, or Grow (₦39,999/mo) for all five channels.`;
    if (ctx.tier === 'start') return `Your Start plan includes WhatsApp only. Instagram, Messenger, TikTok and Email unlock on Grow (₦39,999/mo).`;
    return `Your ${ctx.tier} plan includes: ${ctx.channels.join(', ')}. Connect them from Inbox → the channel tab → Connect.`;
  }
  // live diagnostics: check the org's actual state instead of guessing
  if ((has('diagnose', 'check my account', 'why can', "why can't", 'not working', 'is broken', 'bug', 'error', 'fix this', 'troubleshoot', 'wrong with')) && !has('inbox', 'channel', 'whatsapp', 'instagram', 'tiktok', 'messenger')) {
    const findings = [];
    findings.push(`Plan: ${ctx.tier}.`);
    findings.push(`Contacts: ${ctx.contacts} of ${ctx.contactCap || 'unlimited'} used.`);
    findings.push(`Staff: ${ctx.staff} of ${ctx.staffCap || 'unlimited'} used.`);
    findings.push(`Channels included: ${ctx.channels.length ? ctx.channels.join(', ') : 'none on this tier'}.`);
    const atContactCap = ctx.contactCap > 0 && ctx.contacts >= ctx.contactCap;
    const atStaffCap = ctx.staffCap > 0 && ctx.staff >= ctx.staffCap;
    if (atContactCap) findings.push("That is why adding contacts is blocked: you are AT your plan's contact cap. Upgrade to lift it.");
    if (atStaffCap) findings.push("That is why adding staff is blocked: you are AT your plan's staff cap. Upgrade to lift it.");
    if (!atContactCap && !atStaffCap) findings.push("I found no blocks on your account. Tell me the exact screen and what happened (or the error text) and I will dig deeper; say talk to a human to escalate.");
    return findings.join(' ');
  }
  // tier / access diagnostics
  if (has('why can', 'cannot', "can't", 'not see', 'missing', 'where is', 'upgrade')) {
    return `Your ${ctx.tier} plan includes: ${ctx.sections.join(', ')}. Anything else needs an upgrade. Caps: ${ctx.staff} of ${ctx.staffCap || 'unlimited'} staff, ${ctx.contacts} of ${ctx.contactCap || 'unlimited'} contacts.`;
  }
  // how-do-I (longest/most specific keys first so 'production blocked' beats 'production')
  const howKeys = Object.keys(HOW_TO_INDEX).sort((a, b) => b.length - a.length);
  for (const key of howKeys) {
    if (m.includes(key)) return HOW_TO_INDEX[key];
  }
  return null;
}

app.post('/zuri/org/chat', { preHandler: requireAuth }, async (req, reply) => {
  const { message, view, dept } = req.body || {};
  if (!message) return reply.code(400).send({ error: 'message is required' });
  const uid = req.user.id;
  const m = String(message).toLowerCase();
  // escalation: registered users asking for a human route to the owner's inbound desk AND into the inbox general pool as a high-priority ticket
  if (['human', 'agent', 'real person', 'talk to', 'speak to', 'support team', 'call me'].some((w) => m.includes(w))) {
    db.prepare('INSERT INTO notifications (user_id, staff_id, kind, message) VALUES (?, NULL, ?, ?)')
      .run(INBOUND_ADMIN_ID, 'zuri_escalation', `${req.user.email} (${req.user.business_name || 'org'}) asked Zuri for a human: "${String(message).slice(0, 200)}"`);
    db.prepare('INSERT INTO tickets (user_id, subject, status, priority, body) VALUES (?, ?, ?, ?, ?)')
      .run(INBOUND_ADMIN_ID, `Zuri escalation: ${req.user.business_name || req.user.email}`, 'open', 'high',
        `${req.user.email} (${req.user.business_name || 'org'}) asked Zuri for a human: "${String(message).slice(0, 400)}"`);
    aiAuditLog(uid, 'zuri_escalation', null, message, 'rules');
    return { reply: "I've flagged this to the Zoria Access CRM team. They'll reach you here in the app shortly. In the meantime I can still answer questions about your data, invoices, or how features work.", escalated: true };
  }
  const ctx = {
    tier: (tierOf(uid) || {}).tier || 'scale',
    channels: (tierOf(uid).cfg?.channels || []),
    sections: (tierOf(uid).cfg?.features || []),
    staffCap: (tierOf(uid).cfg?.staff_cap || 0),
    contactCap: (tierOf(uid).cfg?.contact_cap || 0),
    staff: tierUsage(uid).staff,
    contacts: tierUsage(uid).contacts,
    debtors: db.prepare('SELECT name, company, debt_ngn FROM contacts WHERE user_id = ? AND debt_ngn > 0 ORDER BY debt_ngn DESC LIMIT 6').all(uid),
    unpaid: db.prepare("SELECT number, total, ngn_total FROM invoices WHERE user_id = ? AND status IN ('sent','partial','overdue') ORDER BY id DESC LIMIT 5").all(uid),
    low: db.prepare('SELECT name, stock FROM products WHERE user_id = ? AND stock <= low_stock_at ORDER BY stock ASC LIMIT 5').all(uid),
    followups: db.prepare("SELECT company, name FROM contacts WHERE user_id = ? AND next_followup_date IS NOT NULL AND next_followup_date <= date('now') LIMIT 5").all(uid),
    wallet: db.prepare('SELECT balance_ngn FROM wallets WHERE user_id = ?').get(uid)?.balance_ngn || 0,
    view: String(view || '').toLowerCase() || null,
    dept: String(dept || '').toLowerCase() || null,
  };
  const rule = zuriOrgReply(message, ctx);
  if (rule) {
    aiAuditLog(uid, 'zuri_org', null, `Q: ${String(message).slice(0, 160)} → A: ${rule.slice(0, 160)}`, 'rules');
    return { reply: rule, source: 'rules' };
  }
  let llmReply = null;
  if (process.env.LLM_API_KEY) {
    llmReply = await askLLM(
      `You are Zuri inside Zoria Access CRM, helping a registered user of the "${ctx.tier}" plan. ${ctx.view ? `They are currently on the ${ctx.view}${ctx.dept ? ' ' + ctx.dept : ''} screen, so frame answers around what they see there.` : ''} Their sections: ${ctx.sections.join(', ')}. Keep answers under 70 words, honest, no invented features. You can read their org: ${ctx.contacts} contacts, ${ctx.staff} staff, ${ctx.debtors.length} debtors, ${ctx.unpaid.length} unpaid invoices, ${ctx.low.length} low-stock products, wallet ₦${Number(ctx.wallet).toLocaleString()}. Product facts: pricing ladder Basic ₦13,999/mo (₦5,999 first month), Start ₦24,999, Grow ₦39,999, Scale ₦59,999, yearly saves 9%. "Zoria" means dawn, pronounced Zoh-ree-ah. Every customer balance is traceable in the Ledger with origin notes. New signups must verify their email (link from onboarding@resend.dev, resend from the login screen); the owner sees signups on the Inbound card and the super admin sees everything in the platform console. Every section has an onboarding guide explaining what it does and what is needed. The Sales Pipeline is in the sidebar under Sell. CSV import lives in Customers, CSV export in Settings under Data. Books (included on Basic) is the bookkeeping module: cash book, bank statement import with auto-matching, P&L/cash flow/receivables/payables/stock statements and customer statements, all under Books in the sidebar. If they ask for a human or something you cannot do, tell them you are flagging the team.`,
      `User: ${message}`,
    );
  }
  const replyText = llmReply || "I can help with your data (who owes you, unpaid invoices, low stock, follow-ups, wallet), how-to questions (adding customers, invoices, payments, import/export), and plan limits. Ask one of those, or say 'talk to a human'.";
  aiAuditLog(uid, 'zuri_org', null, `Q: ${String(message).slice(0, 160)} → A: ${replyText.slice(0, 160)}`, llmReply ? 'llm' : 'rules');
  return { reply: replyText, source: llmReply ? 'llm' : 'fallback' };
});

// owner's live feed of everything Zuri handles across orgs
app.get('/inbound/zuri-feed', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.id !== INBOUND_ADMIN_ID) return reply.code(403).send({ error: 'Inbound desk is only visible to the inbound admin.' });
  const rows = db.prepare(`SELECT a.*, u.email, u.business_name FROM ai_audit a JOIN users u ON u.id = a.user_id
    WHERE a.kind IN ('zuri_org', 'zuri_escalation') ORDER BY a.id DESC LIMIT 30`).all();
  return { rows };
});

// ---- org feature switches (admin) ----
const ALL_SECTIONS = ['dashboard', 'customers', 'inbox', 'invoices', 'orders', 'mail', 'followups', 'feedback', 'reports', 'pipeline', 'hr', 'ads', 'wallet', 'expenses', 'chat', 'product', 'inventory', 'sales', 'support', 'account', 'profile', 'settings', 'production', 'books'];
const TIERS = {
  basic: {
    label: 'Basic',
    price: '₦13,999/mo',
    trial: '₦5,999 first month',
    staff_cap: 1,
    contact_cap: 100,
    features: ['dashboard', 'customers', 'product', 'inventory', 'invoices', 'expenses', 'books', 'profile', 'settings'],
    channels: [],
  },
  start: {
    label: 'Start',
    price: '₦24,999/mo',
    staff_cap: 3,
    contact_cap: 500,
    features: ['dashboard', 'customers', 'inbox', 'invoices', 'orders', 'followups', 'feedback', 'reports', 'pipeline', 'mail', 'sales', 'profile', 'settings'],
    channels: ['whatsapp'],
  },
  grow: {
    label: 'Grow',
    price: '₦39,999/mo',
    staff_cap: 10,
    contact_cap: 5000,
    features: ['dashboard', 'customers', 'inbox', 'invoices', 'orders', 'followups', 'feedback', 'reports', 'pipeline', 'mail', 'inventory', 'product', 'expenses', 'wallet', 'chat', 'ads', 'sales', 'support', 'profile', 'settings'],
    channels: ['whatsapp', 'instagram', 'messenger', 'tiktok', 'email'],
  },
  scale: {
    label: 'Scale',
    price: '₦59,999/mo',
    staff_cap: 0,
    contact_cap: 0,
    features: ['dashboard', 'customers', 'inbox', 'invoices', 'orders', 'followups', 'feedback', 'reports', 'pipeline', 'mail', 'inventory', 'product', 'expenses', 'wallet', 'chat', 'hr', 'ads', 'sales', 'support', 'account', 'profile', 'settings'],
    channels: ['whatsapp', 'instagram', 'messenger', 'tiktok', 'email'],
  },
};
const tierOf = (userId) => {
  const row = db.prepare("SELECT value FROM org_settings WHERE user_id = ? AND key = 'tier'").get(userId);
  const tier = row?.value || 'scale'; // existing orgs default to Scale (unlimited)
  return { tier, cfg: TIERS[tier] || TIERS.scale };
};
const tierFeatures = (userId) => {
  const { cfg } = tierOf(userId);
  const map = {};
  for (const s of ALL_SECTIONS) map[s] = cfg.features.includes(s);
  // the platform's own admin account (owner org, id 1) always has everything unlocked
  if (userId === 1) for (const s of ALL_SECTIONS) map[s] = true;
  return map;
};
const tierUsage = (userId) => ({
  staff: db.prepare('SELECT COUNT(*) AS n FROM staff WHERE user_id = ?').get(userId).n,
  contacts: db.prepare('SELECT COUNT(*) AS n FROM contacts WHERE user_id = ?').get(userId).n,
});
// production is a PAID ADD-ON: false for every tier by default, granted per org
// by the super admin in the platform console (org custom feature switch)
const productionOn = (userId) => {
  if (userId === 1) return true; // the platform's own admin account has every feature
  const base = tierFeatures(userId);
  const custom = orgFeatures(userId) || {};
  return !!(custom.production ?? base.production ?? false);
};

app.get('/org/tier', { preHandler: [requireAuth, gate('dashboard')] }, async (req) => {
  const { tier, cfg } = tierOf(req.user.id);
  const usage = tierUsage(req.user.id);
  return {
    tier,
    label: cfg.label,
    price: cfg.price,
    trial: cfg.trial || null,
    staff_cap: cfg.staff_cap,
    contact_cap: cfg.contact_cap,
    features: cfg.features,
    channels: cfg.channels,
    usage,
  };
});

app.get('/org/features', { preHandler: [requireAuth, gate('dashboard')] }, async (req) => {
  const base = tierFeatures(req.user.id);
  const custom = orgFeatures(req.user.id) || {};
  return { features: { ...base, ...custom } };
});

app.put('/org/features', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.dept) return reply.code(403).send({ error: 'Only the organization owner can change feature access.' });
  const features = req.body?.features;
  if (!features || typeof features !== 'object') return reply.code(400).send({ error: 'features object is required' });
  db.prepare("INSERT INTO org_settings (user_id, key, value) VALUES (?, 'features', ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value")
    .run(req.user.id, JSON.stringify(features));
  return { features };
});

// ---- HR module ----
app.get('/hr-dashboard', { preHandler: [requireAuth, gate('hr')] }, async (req) => {
  const staff = db.prepare('SELECT * FROM staff WHERE user_id = ?').all(req.user.id);
  const payroll = staff.filter((s) => s.status === 'active').reduce((sum, s) => sum + (s.salary || 0), 0);
  const pension = staff.filter((s) => s.status === 'active').reduce((sum, s) => sum + (s.salary || 0) * (s.pension_rate / 100), 0);
  const advances = db.prepare('SELECT * FROM salary_advances WHERE user_id = ?').all(req.user.id);
  const leaves = db.prepare('SELECT * FROM leaves WHERE user_id = ?').all(req.user.id);
  return {
    stats: {
      headcount: staff.filter((s) => s.status === 'active').length,
      monthly_payroll: Math.round(payroll),
      monthly_pension: Math.round(pension),
      pending_advances: advances.filter((a) => a.status === 'pending').reduce((s, a) => s + a.amount, 0),
      pending_advance_count: advances.filter((a) => a.status === 'pending').length,
      open_leaves: leaves.filter((l) => l.status === 'pending').length,
      onboarding_in_progress: staff.filter((s) => s.onboarding !== 'active' && s.status === 'active').length,
    },
    staff,
    advances: advances.map((a) => ({ ...a, name: staff.find((s) => s.id === a.staff_id)?.name })),
    leaves: leaves.map((l) => ({ ...l, name: staff.find((s) => s.id === l.staff_id)?.name })),
  };
});

app.post('/staff', { preHandler: [requireAuth, gate('hr')] }, async (req, reply) => {
  const { name, email, phone, department, role, salary, bank, pension_rate, hmo_plan, onboarding, next_of_kin, password, commission_rate } = req.body || {};
  if (!name) return reply.code(400).send({ error: 'Staff name is required' });
  const { cfg } = tierOf(req.user.id);
  const usage = tierUsage(req.user.id);
  if (cfg.staff_cap > 0 && usage.staff >= cfg.staff_cap) {
    return reply.code(403).send({ error: `Your ${cfg.label} plan includes up to ${cfg.staff_cap} staff members. Upgrade for more seats.` });
  }
  const password_hash = password ? bcrypt.hashSync(password, 10) : null;
  const info = db.prepare('INSERT INTO staff (user_id, name, email, phone, department, role, salary, bank, pension_rate, hmo_plan, onboarding, next_of_kin, can_login, password_hash, commission_rate) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(req.user.id, name, email || null, phone || null, department || 'sales', role || 'Staff', Number(salary) || 0, bank || null, Number(pension_rate ?? 8), hmo_plan || null, onboarding || 'invited', next_of_kin || null, password ? 1 : 0, password_hash, Number(commission_rate ?? 0));
  if (email && password) {
    const org = db.prepare('SELECT business_name FROM users WHERE id = ?').get(req.user.id);
    db.prepare("INSERT INTO sheet_sync_queue (kind, email, name, org, dept, role, password) VALUES ('staff_login', ?, ?, ?, ?, ?, ?)")
      .run(email, name, org?.business_name || 'Zoria Access CRM', department || 'sales', role || 'Staff', password);
    triggerSheetSync();
  }
  return { staff: db.prepare('SELECT * FROM staff WHERE id = ?').get(info.lastInsertRowid) };
});

app.put('/staff/:id', { preHandler: [requireAuth, gate('hr')] }, async (req, reply) => {
  const existing = db.prepare('SELECT * FROM staff WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!existing) return reply.code(404).send({ error: 'Staff not found' });
  const c = req.body || {};
  db.prepare('UPDATE staff SET name = ?, email = ?, phone = ?, department = ?, role = ?, salary = ?, bank = ?, pension_rate = ?, hmo_plan = ?, onboarding = ?, status = ?, next_of_kin = ?, commission_rate = ? WHERE id = ? AND user_id = ?')
    .run(c.name ?? existing.name, c.email ?? existing.email, c.phone ?? existing.phone, c.department ?? existing.department, c.role ?? existing.role,
      Number(c.salary ?? existing.salary), c.bank ?? existing.bank, Number(c.pension_rate ?? existing.pension_rate), c.hmo_plan ?? existing.hmo_plan,
      c.onboarding ?? existing.onboarding, c.status ?? existing.status, c.next_of_kin ?? existing.next_of_kin,
      Number(c.commission_rate ?? existing.commission_rate), req.params.id, req.user.id);
  return { staff: db.prepare('SELECT * FROM staff WHERE id = ?').get(req.params.id) };
});

app.delete('/staff/:id', { preHandler: [requireAuth, gate('hr')] }, async (req, reply) => {
  const existing = db.prepare('SELECT id FROM staff WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!existing) return reply.code(404).send({ error: 'Staff not found' });
  db.prepare('DELETE FROM staff WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  return { ok: true };
});

app.post('/salary-advances', { preHandler: [requireAuth, gate('hr')] }, async (req, reply) => {
  const { staff_id, amount, reason } = req.body || {};
  if (!staff_id || !amount) return reply.code(400).send({ error: 'staff_id and amount are required' });
  const info = db.prepare('INSERT INTO salary_advances (user_id, staff_id, amount, reason) VALUES (?, ?, ?, ?)')
    .run(req.user.id, staff_id, Number(amount), reason || null);
  return { advance: db.prepare('SELECT * FROM salary_advances WHERE id = ?').get(info.lastInsertRowid) };
});

app.put('/salary-advances/:id', { preHandler: [requireAuth, gate('hr')] }, async (req, reply) => {
  const existing = db.prepare('SELECT * FROM salary_advances WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!existing) return reply.code(404).send({ error: 'Advance not found' });
  const { status } = req.body || {};
  if (!['pending', 'approved', 'repaid'].includes(status)) return reply.code(400).send({ error: 'status must be pending, approved or repaid' });
  db.prepare('UPDATE salary_advances SET status = ? WHERE id = ? AND user_id = ?').run(status, req.params.id, req.user.id);
  return { advance: db.prepare('SELECT * FROM salary_advances WHERE id = ?').get(req.params.id) };
});

app.post('/leaves', { preHandler: [requireAuth, gate('hr')] }, async (req, reply) => {
  const { staff_id, type, start_date, end_date } = req.body || {};
  if (!staff_id || !start_date || !end_date) return reply.code(400).send({ error: 'staff_id, start_date and end_date are required' });
  const info = db.prepare('INSERT INTO leaves (user_id, staff_id, type, start_date, end_date) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, staff_id, type || 'annual', start_date, end_date);
  return { leave: db.prepare('SELECT * FROM leaves WHERE id = ?').get(info.lastInsertRowid) };
});

app.put('/leaves/:id', { preHandler: [requireAuth, gate('hr')] }, async (req, reply) => {
  const existing = db.prepare('SELECT * FROM leaves WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!existing) return reply.code(404).send({ error: 'Leave not found' });
  const { status } = req.body || {};
  if (!['pending', 'approved', 'rejected'].includes(status)) return reply.code(400).send({ error: 'status must be pending, approved or rejected' });
  db.prepare('UPDATE leaves SET status = ? WHERE id = ? AND user_id = ?').run(status, req.params.id, req.user.id);
  return { leave: db.prepare('SELECT * FROM leaves WHERE id = ?').get(req.params.id) };
});

// ---- payroll runs + payslips ----
const payeMonthly = (gross) => {
  // Simplified Nigerian PAYE: annualize, reliefs (CRA = 200k + 20% of gross, pension 8%), band tax
  const annual = gross * 12;
  const pensionAnnual = annual * 0.08;
  const cra = 200000 + annual * 0.20;
  const taxable = Math.max(0, annual - pensionAnnual - cra);
  const bands = [[300000, 0.07], [300000, 0.11], [500000, 0.15], [500000, 0.19], [1600000, 0.21], [Infinity, 0.24]];
  let tax = 0, rest = taxable;
  for (const [cap, rate] of bands) {
    if (rest <= 0) break;
    const slice = Math.min(rest, cap);
    tax += slice * rate;
    rest -= slice;
  }
  return Math.round(tax / 12);
};

app.post('/payroll/runs', { preHandler: [requireAuth, gate('hr')] }, async (req, reply) => {
  const period = req.body?.period || new Date().toISOString().slice(0, 7);
  const existing = db.prepare('SELECT id FROM payroll_runs WHERE user_id = ? AND period = ?').get(req.user.id, period);
  if (existing) return reply.code(400).send({ error: `A payroll run for ${period} already exists.` });
  const staff = db.prepare("SELECT * FROM staff WHERE user_id = ? AND status = 'active'").all(req.user.id);
  // commissions: paid invoices in the period attributed to each sales rep's customers
  const commAgg = db.prepare(`
    SELECT c.staff_id AS sid, COALESCE(SUM(i.ngn_total), 0) AS value
    FROM invoices i JOIN contacts c ON c.id = i.contact_id
    WHERE i.user_id = ? AND i.status = 'paid' AND i.issue_date LIKE ? AND c.staff_id IS NOT NULL
    GROUP BY c.staff_id`).all(req.user.id, `${period}%`);
  const commByStaff = Object.fromEntries(commAgg.map((r) => [r.sid, r.value]));
  let totalGross = 0, totalPension = 0, totalPaye = 0, totalNet = 0, totalComm = 0;
  const info = db.prepare('INSERT INTO payroll_runs (user_id, period) VALUES (?, ?)').run(req.user.id, period);
  const runId = info.lastInsertRowid;
  for (const s of staff) {
    const gross = s.salary;
    const commission = Math.round((commByStaff[s.id] || 0) * ((s.commission_rate || 0) / 100));
    const pension = Math.round(gross * 0.08);
    const paye = payeMonthly(gross);
    const net = gross + commission - pension - paye;
    db.prepare('INSERT INTO payslips (user_id, run_id, staff_id, gross, commission, pension, paye, net) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(req.user.id, runId, s.id, gross, commission, pension, paye, net);
    totalGross += gross; totalPension += pension; totalPaye += paye; totalNet += net; totalComm += commission;
  }
  db.prepare('UPDATE payroll_runs SET total_gross = ?, total_pension = ?, total_paye = ?, total_net = ?, total_commission = ? WHERE id = ?')
    .run(totalGross, totalPension, totalPaye, totalNet, totalComm, runId);
  return { run: db.prepare('SELECT * FROM payroll_runs WHERE id = ?').get(runId), payslips: staff.length };
});

app.get('/payroll/runs', { preHandler: [requireAuth, gate('hr')] }, async (req) => {
  return { runs: db.prepare('SELECT * FROM payroll_runs WHERE user_id = ? ORDER BY id DESC').all(req.user.id) };
});

app.get('/payroll/runs/:id', { preHandler: [requireAuth, gate('hr')] }, async (req, reply) => {
  const run = db.prepare('SELECT * FROM payroll_runs WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!run) return reply.code(404).send({ error: 'Run not found' });
  const slips = db.prepare('SELECT p.*, s.name, s.department, s.role FROM payslips p JOIN staff s ON s.id = p.staff_id WHERE p.run_id = ?').all(run.id);
  return { run, payslips: slips };
});

app.put('/payroll/runs/:id', { preHandler: [requireAuth, gate('hr')] }, async (req, reply) => {
  const run = db.prepare('SELECT * FROM payroll_runs WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!run) return reply.code(404).send({ error: 'Run not found' });
  const { status } = req.body || {};
  if (!['draft', 'approved', 'paid'].includes(status)) return reply.code(400).send({ error: 'status must be draft, approved or paid' });
  db.prepare('UPDATE payroll_runs SET status = ? WHERE id = ?').run(status, run.id);
  if (status === 'paid') {
    db.prepare('UPDATE payslips SET status = ? WHERE run_id = ?').run('paid', run.id);
    // create statutory obligations: PAYE due 10th of next month; pension (staff 8% + employer 10%) due ~7 days after salary payment
    const [y, m] = run.period.split('-').map(Number);
    const nextMonth = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    const payeDue = `${nextMonth}-10`;
    const pensionDue = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
    const employerPension = Math.round(run.total_gross * 0.10);
    const insert = db.prepare('INSERT INTO remittances (user_id, period, type, amount, due_date, run_id) VALUES (?, ?, ?, ?, ?, ?)');
    insert.run(req.user.id, run.period, 'paye', run.total_paye, payeDue, run.id);
    insert.run(req.user.id, run.period, 'pension', run.total_pension + employerPension, pensionDue, run.id);
  }
  return { run: db.prepare('SELECT * FROM payroll_runs WHERE id = ?').get(run.id) };
});

// ---- statutory remittance schedule ----
app.get('/remittances', { preHandler: requireAuth }, async (req) => {
  const rows = db.prepare('SELECT * FROM remittances WHERE user_id = ? ORDER BY due_date ASC').all(req.user.id);
  const pending = rows.filter((r) => r.status === 'pending');
  return {
    remittances: rows,
    next_due: pending[0] || null,
    pending_total: pending.reduce((s, r) => s + r.amount, 0),
    pending_count: pending.length,
  };
});

app.put('/remittances/:id', { preHandler: [requireAuth, gate('hr')] }, async (req, reply) => {
  const existing = db.prepare('SELECT * FROM remittances WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!existing) return reply.code(404).send({ error: 'Remittance not found' });
  const { status } = req.body || {};
  if (!['pending', 'paid'].includes(status)) return reply.code(400).send({ error: 'status must be pending or paid' });
  db.prepare('UPDATE remittances SET status = ? WHERE id = ?').run(status, req.params.id);
  return { remittance: db.prepare('SELECT * FROM remittances WHERE id = ?').get(req.params.id) };
});

// ---- accountant journal export (CSV) ----
app.get('/payroll/runs/:id/journal.csv', { preHandler: requireAuth }, async (req, reply) => {
  const run = db.prepare('SELECT * FROM payroll_runs WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!run) return reply.code(404).send({ error: 'Run not found' });
  const slips = db.prepare('SELECT p.*, s.name FROM payslips p JOIN staff s ON s.id = p.staff_id WHERE p.run_id = ?').all(run.id);
  const employerPension = Math.round(run.total_gross * 0.10);
  const lines = [];
  lines.push(['Payroll Journal', run.period, `Run #${run.id}`, run.status].join(','));
  lines.push('');
  lines.push('Staff,Gross,Staff Pension (8%),PAYE,Net Pay');
  for (const s of slips) lines.push([s.name, s.gross, s.pension, s.paye, s.net].join(','));
  lines.push('');
  lines.push(`TOTALS,${run.total_gross},${run.total_pension},${run.total_paye},${run.total_net}`);
  lines.push(`Employer pension (10%),${employerPension},,,`);
  lines.push('');
  lines.push('Journal Entries');
  lines.push(`Dr Salaries expense,${run.total_gross},,`);
  lines.push(`Cr PAYE payable,,${run.total_paye},`);
  lines.push(`Cr Pension payable,,${run.total_pension + employerPension},`);
  lines.push(`Cr Bank / Net pay,,,${run.total_net}`);
  reply.header('Content-Type', 'text/csv');
  reply.header('Content-Disposition', `attachment; filename="payroll-journal-${run.period}.csv"`);
  return lines.join('\n');
});

// ---- shift roster ----
app.get('/shifts', { preHandler: requireAuth }, async (req) => {
  const start = req.query?.start || new Date().toISOString().slice(0, 10);
  const end = req.query?.end || new Date(Date.now() + 6 * 864e5).toISOString().slice(0, 10);
  const rows = db.prepare('SELECT sh.*, s.name, s.department FROM shifts sh JOIN staff s ON s.id = sh.staff_id WHERE sh.user_id = ? AND sh.date BETWEEN ? AND ? ORDER BY sh.date, s.name').all(req.user.id, start, end);
  return { start, end, shifts: rows };
});

app.put('/shifts', { preHandler: [requireAuth, gate('hr')] }, async (req, reply) => {
  const { staff_id, date, shift } = req.body || {};
  if (!staff_id || !date || !shift) return reply.code(400).send({ error: 'staff_id, date and shift are required' });
  if (!['morning', 'afternoon', 'night', 'off'].includes(shift)) return reply.code(400).send({ error: 'shift must be morning, afternoon, night or off' });
  db.prepare('INSERT INTO shifts (user_id, staff_id, date, shift) VALUES (?, ?, ?, ?) ON CONFLICT(staff_id, date) DO UPDATE SET shift = excluded.shift')
    .run(req.user.id, staff_id, date, shift);
  return { ok: true };
});

app.get('/me/shifts', { preHandler: requireAuth }, async (req, reply) => {
  if (!req.user.staff_id) return reply.code(403).send({ error: 'Staff only' });
  const start = new Date().toISOString().slice(0, 10);
  const end = new Date(Date.now() + 6 * 864e5).toISOString().slice(0, 10);
  const rows = db.prepare('SELECT * FROM shifts WHERE staff_id = ? AND date BETWEEN ? AND ? ORDER BY date').all(req.user.staff_id, start, end);
  return { shifts: rows };
});

// ---- health ----

app.get('/payslips/:id/pdf', { preHandler: requireAuth }, async (req, reply) => {
  const slip = db.prepare('SELECT p.*, s.name, s.role, s.department, s.bank, r.period FROM payslips p JOIN staff s ON s.id = p.staff_id JOIN payroll_runs r ON r.id = p.run_id WHERE p.id = ?').get(req.params.id);
  if (!slip) return reply.code(404).send({ error: 'Payslip not found' });
  // owner OR the staff member themselves
  if (req.user.dept && req.user.staff_id !== slip.staff_id) return reply.code(403).send({ error: 'Not your payslip' });
  const doc = new PDFDocument({ size: 'A4', margin: 48 });
  reply.header('Content-Type', 'application/pdf');
  reply.header('Content-Disposition', `attachment; filename="Payslip-${slip.period}-${slip.name.replace(/\s+/g, '-')}.pdf"`);
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  doc.fontSize(20).font('Helvetica-Bold').text('PAYSLIP', { characterSpacing: 2 });
  doc.moveDown(0.3).fontSize(10).font('Helvetica').fillColor('#444').text(`Period: ${slip.period}`, { align: 'right' });
  doc.moveDown(0.6);
  doc.fontSize(11).font('Helvetica-Bold').fillColor('#000').text(slip.name);
  doc.fontSize(10).font('Helvetica').fillColor('#555').text(`${slip.role} · ${slip.department} · ${slip.bank || ''}`);
  doc.moveDown(1);
  const rows = [
    ['Gross salary', slip.gross, false],
    ['Commission', slip.commission || 0, false],
    ['Pension (8% staff)', slip.pension, true],
    ['PAYE tax', slip.paye, true],
    ['Other deductions', slip.other_deductions, true],
    ['NET PAY', slip.net, false],
  ];
  let y = doc.y;
  for (const [label, val, minus] of rows) {
    doc.fontSize(10).font(minus ? 'Helvetica' : 'Helvetica-Bold').fillColor(minus ? '#555' : '#000')
      .text(label, 56, y)
      .text(`${minus ? '−' : ''}₦${Number(val).toLocaleString()}`, 400, y, { width: 130, align: 'right' });
    y += 22;
  }
  doc.moveDown(2).fontSize(8).fillColor('#888').text('Simplified PAYE, generated by Zoria Access CRM. This is a demo payslip.', { align: 'center' });
  doc.end();
  return reply.send(await done);
});

// ---- staff self-service portal ----
app.get('/me/portal', { preHandler: requireAuth }, async (req, reply) => {
  if (!req.user.staff_id) return reply.code(403).send({ error: 'Staff only' });
  const staff = db.prepare('SELECT * FROM staff WHERE id = ?').get(req.user.staff_id);
  if (!staff) return reply.code(404).send({ error: 'Staff record not found' });
  const payslips = db.prepare('SELECT p.*, r.period FROM payslips p JOIN payroll_runs r ON r.id = p.run_id WHERE p.staff_id = ? ORDER BY p.id DESC').all(staff.id);
  const advances = db.prepare('SELECT * FROM salary_advances WHERE staff_id = ? ORDER BY id DESC').all(staff.id);
  const leaves = db.prepare('SELECT * FROM leaves WHERE staff_id = ? ORDER BY id DESC').all(staff.id);
  const today = new Date().toISOString().slice(0, 10);
  const attendance = db.prepare('SELECT * FROM attendance WHERE staff_id = ? AND date = ?').all(staff.id, today);
  return { staff, payslips, advances, leaves, today_attendance: attendance };
});

app.post('/me/advances', { preHandler: requireAuth }, async (req, reply) => {
  if (!req.user.staff_id) return reply.code(403).send({ error: 'Staff only' });
  const { amount, reason } = req.body || {};
  if (!amount) return reply.code(400).send({ error: 'amount is required' });
  const info = db.prepare('INSERT INTO salary_advances (user_id, staff_id, amount, reason) VALUES (?, ?, ?, ?)')
    .run(req.user.id, req.user.staff_id, Number(amount), reason || null);
  return { advance: db.prepare('SELECT * FROM salary_advances WHERE id = ?').get(info.lastInsertRowid) };
});

app.post('/me/leaves', { preHandler: requireAuth }, async (req, reply) => {
  if (!req.user.staff_id) return reply.code(403).send({ error: 'Staff only' });
  const { type, start_date, end_date } = req.body || {};
  if (!start_date || !end_date) return reply.code(400).send({ error: 'start_date and end_date are required' });
  const info = db.prepare('INSERT INTO leaves (user_id, staff_id, type, start_date, end_date) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, req.user.staff_id, type || 'annual', start_date, end_date);
  return { leave: db.prepare('SELECT * FROM leaves WHERE id = ?').get(info.lastInsertRowid) };
});

// ---- attendance / clock-in ----
app.get('/attendance', { preHandler: requireAuth }, async (req) => {
  const date = req.query?.date || new Date().toISOString().slice(0, 10);
  const rows = db.prepare('SELECT a.*, s.name, s.department FROM attendance a JOIN staff s ON s.id = a.staff_id WHERE a.user_id = ? AND a.date = ? ORDER BY a.id DESC').all(req.user.id, date);
  return { date, attendance: rows };
});

app.post('/attendance/clock-in', { preHandler: requireAuth }, async (req, reply) => {
  const staffId = req.user.staff_id || req.body?.staff_id;
  if (!staffId) return reply.code(400).send({ error: 'staff_id is required' });
  const today = new Date().toISOString().slice(0, 10);
  const existing = db.prepare('SELECT * FROM attendance WHERE staff_id = ? AND date = ?').get(staffId, today);
  if (existing && existing.clock_in) return reply.code(400).send({ error: 'Already clocked in today' });
  const now = new Date().toISOString().slice(11, 16);
  if (existing) {
    db.prepare('UPDATE attendance SET clock_in = ? WHERE id = ?').run(now, existing.id);
    return { attendance: db.prepare('SELECT * FROM attendance WHERE id = ?').get(existing.id) };
  }
  const staff = db.prepare('SELECT user_id FROM staff WHERE id = ?').get(staffId);
  const info = db.prepare('INSERT INTO attendance (user_id, staff_id, date, clock_in) VALUES (?, ?, ?, ?)')
    .run(staff.user_id, staffId, today, now);
  return { attendance: db.prepare('SELECT * FROM attendance WHERE id = ?').get(info.lastInsertRowid) };
});

app.post('/attendance/clock-out', { preHandler: requireAuth }, async (req, reply) => {
  const staffId = req.user.staff_id || req.body?.staff_id;
  if (!staffId) return reply.code(400).send({ error: 'staff_id is required' });
  const today = new Date().toISOString().slice(0, 10);
  const existing = db.prepare('SELECT * FROM attendance WHERE staff_id = ? AND date = ?').get(staffId, today);
  if (!existing || !existing.clock_in) return reply.code(400).send({ error: 'Not clocked in today' });
  db.prepare('UPDATE attendance SET clock_out = ? WHERE id = ?').run(new Date().toISOString().slice(11, 16), existing.id);
  return { attendance: db.prepare('SELECT * FROM attendance WHERE id = ?').get(existing.id) };
});

// ---- revocable demo links ----
app.get('/demo/:token', async (req, reply) => {
  const row = db.prepare('SELECT * FROM demo_links WHERE token = ?').get(req.params.token);
  if (!row || !row.active) return reply.code(403).send({ error: 'This demo link is no longer active.' });
  return { ok: true, label: row.label };
});

app.get('/demo-links', { preHandler: requireAuth }, async (req, reply) => {
  if (!req.user.platform_only) return reply.code(403).send({ error: 'Demo links are managed from the Platform Console' });
  const rows = db.prepare('SELECT * FROM demo_links WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  return { links: rows };
});

app.post('/demo-links', { preHandler: requireAuth }, async (req, reply) => {
  if (!req.user.platform_only) return reply.code(403).send({ error: 'Demo links are managed from the Platform Console' });
  const { label } = req.body || {};
  const token = `${randomUUID().slice(0, 8)}-${randomUUID().slice(0, 8)}`;
  const info = db.prepare('INSERT INTO demo_links (user_id, token, label) VALUES (?, ?, ?)').run(req.user.id, token, label || null);
  return { link: db.prepare('SELECT * FROM demo_links WHERE id = ?').get(info.lastInsertRowid), url: `/demo.html?token=${token}` };
});

app.delete('/demo-links/:id', { preHandler: requireAuth }, async (req, reply) => {
  if (!req.user.platform_only) return reply.code(403).send({ error: 'Demo links are managed from the Platform Console' });
  const existing = db.prepare('SELECT * FROM demo_links WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!existing) return reply.code(404).send({ error: 'Link not found' });
  db.prepare("UPDATE demo_links SET active = 0, revoked_at = datetime('now') WHERE id = ?").run(req.params.id);
  return { ok: true, revoked: existing.label || existing.token };
});

app.get('/me/contacts', { preHandler: requireAuth }, async (req) => {
  const isOps = !req.user.dept || req.user.dept === 'account' || req.user.dept === 'hr';
  const rows = db.prepare('SELECT * FROM contacts WHERE user_id = ? ORDER BY company').all(req.user.id)
    .filter((c) => isOps || c.staff_id === req.user.staff_id);
  return { rows };
});

// ---- stock movement ledger: the truth of what came in and what was sold ----
const stockMove = (userId, productId, direction, qty, reason, refType, refId, note, createdBy) => {
  db.prepare(`INSERT INTO stock_movements (user_id, product_id, direction, qty, reason, ref_type, ref_id, note, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(userId, productId, direction, qty, reason, refType || null, refId || null, note || null, createdBy || null);
  const before = db.prepare('SELECT stock, low_stock_at, name FROM products WHERE id = ?').get(productId);
  const delta = direction === 'in' ? qty : -qty;
  db.prepare('UPDATE products SET stock = stock + ? WHERE id = ? AND user_id = ?').run(delta, productId, userId);
  const after = db.prepare('SELECT stock FROM products WHERE id = ?').get(productId)?.stock ?? null;
  // active low-stock alert: fire the moment stock crosses below the minimum
  if (before && after !== null && after <= before.low_stock_at && before.stock > before.low_stock_at) {
    const kind = (before.type === 'raw_material') ? 'raw_material' : 'finished';
    fireLowStockAlert(userId, { ...before, stock: after }, kind);
  }
  return after;
};

// stock in (purchase / restock): inventory team or ops
app.post('/stock/in', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  if (!isOps(req.user) && req.user.dept !== 'inventory') return reply.code(403).send({ error: 'Only admin or inventory staff can add stock' });
  const { product_id, qty, note } = req.body || {};
  const prod = db.prepare('SELECT * FROM products WHERE id = ? AND user_id = ?').get(product_id, req.user.id);
  if (!prod) return reply.code(404).send({ error: 'Product not found' });
  const n = Number(qty);
  if (!(n > 0)) return reply.code(400).send({ error: 'qty must be a positive number' });
  const newStock = stockMove(req.user.id, prod.id, 'in', n, 'purchase', 'purchase', null, note || 'Stock purchase', req.user.staff_id);
  // real-time ping: sales reps + inventory team so everyone knows it's in
  const reps = db.prepare("SELECT id FROM staff WHERE user_id = ? AND department = 'sales'").all(req.user.id);
  for (const r of reps) notify(req.user.id, r.id, 'stock_update', `📥 ${n} × ${prod.name} added, ${newStock} on hand.`, { view: 'dashboard', dept: 'inventory' });
  const inv = db.prepare("SELECT id FROM staff WHERE user_id = ? AND department = 'inventory'").all(req.user.id);
  for (const s of inv) if (s.id !== req.user.staff_id) notify(req.user.id, s.id, 'stock_update', `📥 ${n} × ${prod.name} added, ${newStock} on hand.`, { view: 'inventory' });
  return { ok: true, stock: newStock };
});

// ---- production module (PAID ADD-ON: gated per org by the super admin feature switch) ----
const productionGate = (req, reply, done) => (productionOn(req.user.id) ? done() : reply.code(403).send({ error: 'The Production module is a paid add-on. Contact the Zoria Access team to activate it.' }));

// recipe (bill of materials): which raw materials make one unit of a finished product
app.get('/products/:id/components', { preHandler: requireAuth }, async (req, reply) => {
  const rows = db.prepare(`SELECT c.id, c.component_id, c.qty, p.name AS component_name, p.stock AS component_stock, p.low_stock_at
    FROM product_components c JOIN products p ON p.id = c.component_id WHERE c.product_id = ?`).all(req.params.id);
  return { components: rows };
});
app.put('/products/:id/components', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  if (!isOps(req.user) && req.user.dept !== 'inventory') return reply.code(403).send({ error: 'Only admin or inventory staff can edit recipes' });
  const prod = db.prepare('SELECT * FROM products WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!prod) return reply.code(404).send({ error: 'Product not found' });
  const { components } = req.body || {};
  db.prepare('DELETE FROM product_components WHERE product_id = ?').run(prod.id);
  for (const c of (Array.isArray(components) ? components : [])) {
    if (!c.component_id || !(Number(c.qty) > 0)) continue;
    db.prepare('INSERT INTO product_components (product_id, component_id, qty) VALUES (?, ?, ?)').run(prod.id, c.component_id, Number(c.qty));
  }
  return { ok: true };
});

// production orders: planned runs for finished goods
app.get('/production', { preHandler: [requireAuth, productionGate] }, async (req) => {
  const rows = db.prepare(`SELECT po.*, p.name AS product_name, p.stock AS product_stock, p.unit_cost
    FROM production_orders po JOIN products p ON p.id = po.product_id WHERE po.user_id = ? ORDER BY po.id DESC LIMIT 100`).all(req.user.id);
  for (const r of rows) {
    r.components = db.prepare(`SELECT c.id, c.component_id, c.qty, p.name AS component_name, p.stock AS component_stock
      FROM product_components c JOIN products p ON p.id = c.component_id WHERE c.product_id = ?`).all(r.product_id);
  }
  const raw = db.prepare("SELECT * FROM products WHERE user_id = ? AND type = 'raw_material' ORDER BY name").all(req.user.id);
  const allRecipes = db.prepare('SELECT * FROM product_components WHERE product_id IN (SELECT id FROM products WHERE user_id = ? AND type = \'finished\')').all(req.user.id);
  const recipes = {};
  for (const rc of allRecipes) { (recipes[rc.product_id] = recipes[rc.product_id] || []).push(rc); }
  return { production: rows, raw_materials: raw, recipes, enabled: true };
});
app.post('/production', { preHandler: [requireAuth, productionGate] }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  const { product_id, qty, note } = req.body || {};
  const prod = db.prepare('SELECT * FROM products WHERE id = ? AND user_id = ?').get(product_id, req.user.id);
  if (!prod) return reply.code(404).send({ error: 'Product not found' });
  const n = Number(qty);
  if (!(n > 0)) return reply.code(400).send({ error: 'qty must be a positive number' });
  // production cannot run unless the recipe (all raw materials + quantities) is complete
  const comps = db.prepare('SELECT * FROM product_components WHERE product_id = ?').all(prod.id).filter((c) => Number(c.qty) > 0);
  if (!comps.length) {
    return reply.code(400).send({ error: `Recipe for ${prod.name} is not complete. Add the raw materials and quantities first, then plan the run. Production cannot run without it.` });
  }
  const info = db.prepare(`INSERT INTO production_orders (user_id, product_id, qty, status, note, created_by)
    VALUES (?, ?, ?, 'planned', ?, ?)`).run(req.user.id, prod.id, n, note || null, req.user.name || req.user.email);
  return { ok: true, id: info.lastInsertRowid };
});
app.patch('/production/:id/status', { preHandler: [requireAuth, productionGate] }, async (req, reply) => {
  const o = db.prepare('SELECT * FROM production_orders WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!o) return reply.code(404).send({ error: 'Production order not found' });
  const next = req.body?.status;
  if (!['planned', 'in_progress'].includes(next)) return reply.code(400).send({ error: 'status must be planned or in_progress' });
  db.prepare('UPDATE production_orders SET status = ? WHERE id = ?').run(next, o.id);
  return { ok: true };
});
// complete a production run: deduct raw materials per the recipe, add the finished goods
app.post('/production/:id/complete', { preHandler: [requireAuth, productionGate] }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  if (!isOps(req.user) && req.user.dept !== 'inventory') return reply.code(403).send({ error: 'Only admin or inventory staff can complete a production run' });
  const o = db.prepare('SELECT * FROM production_orders WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!o) return reply.code(404).send({ error: 'Production order not found' });
  if (o.status === 'done') return reply.code(400).send({ error: 'This run is already complete' });
  const comps = db.prepare('SELECT * FROM product_components WHERE product_id = ?').all(o.product_id);
  const short = [];
  for (const c of comps) {
    const raw = db.prepare('SELECT * FROM products WHERE id = ?').get(c.component_id);
    if (!raw) continue;
    const needed = c.qty * o.qty;
    if (Number(raw.stock) < needed) short.push(`${raw.name} needs ${needed}, has ${raw.stock}`);
  }
  if (short.length) return reply.code(400).send({ error: `Not enough raw materials: ${short.join('; ')}` });
  for (const c of comps) {
    const raw = db.prepare('SELECT * FROM products WHERE id = ?').get(c.component_id);
    if (raw) stockMove(req.user.id, raw.id, 'out', c.qty * o.qty, 'production', 'production', o.id, `Consumed for production run #${o.id}`, req.user.staff_id);
  }
  stockMove(req.user.id, o.product_id, 'in', o.qty, 'production', 'production', o.id, `Produced in run #${o.id}`, req.user.staff_id);
  db.prepare('UPDATE production_orders SET status = ? WHERE id = ?').run('done', o.id);
  return { ok: true };
});

// movement ledger (last N days, optional direction filter)
app.get('/stock/movements', { preHandler: requireAuth }, async (req) => {
  const days = Number(req.query.days) || 30;
  const dir = req.query.direction === 'in' || req.query.direction === 'out' ? req.query.direction : null;
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const rows = db.prepare(`SELECT m.*, p.name AS product_name, p.sku, s.name AS by_name
    FROM stock_movements m JOIN products p ON p.id = m.product_id LEFT JOIN staff s ON s.id = m.created_by
    WHERE m.user_id = ? AND m.created_at >= ? ${dir ? 'AND m.direction = ?' : ''}
    ORDER BY m.id DESC LIMIT 200`).all(req.user.id, since, ...(dir ? [dir] : []));
  return { rows };
});

// ============ 2 Dec build wave: escalating alerts, invoice chaser, lead scoring, Monday digest, ads, broadcast, storefront ============
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// post a Zuri message into a department team-chat channel (creates the channel if missing)
const zuriPostChannel = (userId, dept, body) => {
  try {
    let conv = db.prepare('SELECT * FROM conversations WHERE user_id = ? AND kind = ? AND dept = ?').get(userId, 'group', dept);
    if (!conv) {
      const title = dept === 'sales' ? '# Sales' : dept === 'inventory' ? '# Inventory' : `# ${dept[0].toUpperCase() + dept.slice(1)}`;
      const info = db.prepare('INSERT INTO conversations (user_id, kind, title, dept) VALUES (?, ?, ?, ?)').run(userId, 'group', title, dept);
      conv = { id: info.lastInsertRowid };
    }
    db.prepare('INSERT INTO conversation_messages (conversation_id, sender_staff_id, body, groups_json) VALUES (?, NULL, ?, ?)')
      .run(conv.id, body, JSON.stringify([dept]));
  } catch (e) { console.error('zuriPostChannel', e.message); }
};

// fire a low-stock alert: channel post + dept staff notifications + owner, and register the escalation row
const fireLowStockAlert = (userId, prod, kind) => {
  try {
    const dup = db.prepare('SELECT id FROM low_stock_alerts WHERE user_id = ? AND product_id = ? AND ack = 0').get(userId, prod.id);
    if (dup) return Number(dup.id);
    const info = db.prepare('INSERT INTO low_stock_alerts (user_id, product_id, kind, stock, threshold) VALUES (?, ?, ?, ?, ?)')
      .run(userId, prod.id, kind, prod.stock, prod.low_stock_at);
    const alertId = Number(info.lastInsertRowid);
    const channel = kind === 'raw_material' ? 'inventory' : 'sales';
    const unit = kind === 'raw_material' ? 'raw material' : 'product';
    const msg = `🚨 ZURI ALERT #${alertId}: ${prod.name} (${unit}) is at ${prod.stock}, below the minimum of ${prod.low_stock_at}. Please restock or acknowledge.`;
    zuriPostChannel(userId, channel, msg);
    const staffs = db.prepare('SELECT id FROM staff WHERE user_id = ? AND department = ?').all(userId, channel);
    for (const s of staffs) notify(userId, s.id, 'stock_alert', msg, { view: 'inventory' });
    notify(userId, null, 'stock_alert', msg, { view: 'inventory' }); // owner + org-wide bell
    return alertId;
  } catch (e) { console.error('fireLowStockAlert', e.message); return null; }
};

// re-evaluate a product against its minimum (used when the minimum is raised or the item is created below minimum)
const checkLowStock = (userId, prod) => {
  try {
    if (Number(prod.stock) <= Number(prod.low_stock_at)) {
      fireLowStockAlert(userId, prod, (prod.type === 'raw_material') ? 'raw_material' : 'finished');
    }
  } catch (e) { console.error('checkLowStock', e.message); }
};

app.get('/low-stock-alerts', { preHandler: requireAuth }, async (req) => {
  const rows = db.prepare(`SELECT a.*, p.name AS product_name FROM low_stock_alerts a JOIN products p ON p.id = a.product_id
    WHERE a.user_id = ? ORDER BY a.ack ASC, a.id DESC LIMIT 50`).all(req.user.id);
  return { alerts: rows };
});

app.post('/low-stock-alerts/:id/ack', { preHandler: requireAuth }, async (req, reply) => {
  const a = db.prepare('SELECT * FROM low_stock_alerts WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!a) return reply.code(404).send({ error: 'Alert not found' });
  const who = req.user.staff_name || req.user.name || 'a staff member';
  db.prepare('UPDATE low_stock_alerts SET ack = 1 WHERE id = ?').run(a.id);
  db.prepare('UPDATE low_stock_alerts SET ack = 1 WHERE user_id = ? AND product_id = ? AND ack = 0').run(req.user.id, a.product_id);
  zuriPostChannel(req.user.id, a.kind === 'raw_material' ? 'inventory' : 'sales', `✅ Low-stock alert #${a.id} acknowledged by ${who}. Reminders stopped.`);
  return { ok: true };
});

// ---------- invoice chaser: escalating reminders (pre-due, due, overdue) ----------
const CHASER_STAGES = [
  { key: 'due_soon',  offsetDays: -3, label: 'Due in 3 days' },
  { key: 'due_today', offsetDays: 0,  label: 'Due today' },
  { key: 'overdue_3', offsetDays: 3,  label: '3 days overdue' },
  { key: 'overdue_7', offsetDays: 7,  label: '7 days overdue' },
];
const sendChaser = (userId, inv) => {
  const daysLeft = Math.floor((new Date(inv.due_date + 'T23:59:59').getTime() - Date.now()) / 864e5);
  const stage = daysLeft <= -7 ? CHASER_STAGES[3] : daysLeft <= -3 ? CHASER_STAGES[2] : daysLeft <= 0 ? CHASER_STAGES[1] : daysLeft <= 3 ? CHASER_STAGES[0] : null;
  if (!stage || inv.chase_stage === stage.key) return null;
  const contact = db.prepare('SELECT * FROM contacts WHERE id = ?').get(inv.contact_id);
  const custName = contact ? contact.name : 'there';
  const body = `Hello ${custName}, gentle reminder: your invoice ${inv.invoice_no} for ₦${Number(inv.total).toLocaleString()} is ${stage.label.toLowerCase()}${inv.due_date ? ` (due ${inv.due_date})` : ''}. If you have already paid, kindly ignore this. Thank you.`;
  db.prepare('UPDATE invoices SET chase_stage = ? WHERE id = ?').run(stage.key, inv.id);
  const acct = db.prepare('SELECT id FROM staff WHERE user_id = ? AND department = ?').all(userId, 'account');
  for (const s of acct) notify(userId, s.id, 'chaser', `🧾 ${inv.invoice_no}: ${stage.label} reminder sent to ${custName}.`, { view: 'invoices' });
  if (contact && contact.email) sendEmail(contact.email, `Invoice reminder: ${inv.invoice_no}`, body).catch(() => {});
  return { stage: stage.key, body };
};
app.post('/invoices/:id/chase', { preHandler: requireAuth }, async (req, reply) => {
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!inv) return reply.code(404).send({ error: 'Invoice not found' });
  if (inv.status === 'paid' || inv.status === 'draft') return reply.code(400).send({ error: 'Only sent or overdue invoices can be chased' });
  const out = sendChaser(req.user.id, inv);
  if (!out) return { ok: true, note: 'No new chaser stage due yet' };
  return { ok: true, ...out };
});

// ---------- lead scoring + forecasting ----------
const scoreContact = (c) => {
  let score = 0;
  if (c.phone) score += 2;
  if (c.email) score += 2;
  if (c.company) score += 1;
  if (c.tags && /hot|urgent|vip|priority/i.test(c.tags)) score += 3;
  if (c.next_followup_time) score += 2;
  if (c.source) score += 1;
  if (c.address) score += 1;
  return score;
};
const band = (score) => (score >= 7 ? 'Hot' : score >= 4 ? 'Warm' : 'Cold');
app.get('/leads/summary', { preHandler: requireAuth }, async (req) => {
  const all = db.prepare('SELECT * FROM contacts WHERE user_id = ?').all(req.user.id).map((c) => ({ ...c, lead_score: scoreContact(c) }));
  const hot = all.filter((c) => band(c.lead_score) === 'Hot');
  const warm = all.filter((c) => band(c.lead_score) === 'Warm');
  const cold = all.filter((c) => band(c.lead_score) === 'Cold');
  return { hot: hot.length, warm: warm.length, cold: cold.length, top: hot.concat(warm).sort((a, b) => b.lead_score - a.lead_score).slice(0, 10) };
});
app.get('/reports/forecast', { preHandler: requireAuth }, async (req) => {
  const open = db.prepare("SELECT COALESCE(SUM(value_ngn), 0) AS v FROM deals WHERE user_id = ? AND stage NOT IN ('won', 'lost')").get(req.user.id).v;
  const won = db.prepare("SELECT COALESCE(SUM(value_ngn), 0) AS v, COUNT(*) AS c FROM deals WHERE user_id = ? AND stage = 'won'").get(req.user.id);
  const total = db.prepare('SELECT COUNT(*) AS c FROM deals WHERE user_id = ?').get(req.user.id).c;
  const conversion = total ? Math.round((Number(won.c) / total) * 100) : 0;
  const weighted = Math.round(Number(open) * 0.25);
  return { open_pipeline: Number(open), won_value: Number(won.v), forecast: weighted, conversion_pct: conversion, note: 'Forecast = 25% of open pipeline (conservative rule of thumb).' };
});

// ---------- customer timeline (interactions + conversations, newest first) ----------
app.get('/contacts/:id/timeline', { preHandler: requireAuth }, async (req, reply) => {
  const c = db.prepare('SELECT id FROM contacts WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!c) return reply.code(404).send({ error: 'Contact not found' });
  const acts = db.prepare('SELECT * FROM activities WHERE user_id = ? AND contact_id = ? AND kind = ? ORDER BY id DESC LIMIT 60').all(req.user.id, c.id, 'interaction');
  const msgs = db.prepare('SELECT * FROM messages WHERE user_id = ? AND contact_id = ? ORDER BY id DESC LIMIT 60').all(req.user.id, c.id);
  const staffById = Object.fromEntries(db.prepare('SELECT id, name FROM staff WHERE user_id = ?').all(req.user.id).map((s) => [s.id, s.name]));
  const rows = [
    ...acts.map((a) => ({ type: 'interaction', channel: a.channel, body: a.body, created_at: a.created_at, by: staffById[a.staff_id] || (a.staff_id === 0 ? 'Owner' : null) })),
    ...msgs.map((m) => ({ type: 'message', channel: 'inbox', body: m.body, created_at: m.created_at, by: m.direction === 'in' ? c.name || 'customer' : 'us' })),
  ].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return { rows };
});

// ---------- AI activity reports: my day / team day / week / month ----------
const staffById = (userId) => Object.fromEntries(db.prepare('SELECT id, name, department, commission_rate FROM staff WHERE user_id = ?').all(userId).map((s) => [s.id, s]));
const repDayFacts = (userId, staffId, date) => {
  const day = date.slice(0, 10);
  const staff = staffId ? db.prepare('SELECT * FROM staff WHERE id = ? AND user_id = ?').get(staffId, userId) : null;
  const name = staffId === 0 ? 'Owner' : staff?.name || 'Unknown';
  const interactions = db.prepare('SELECT a.*, c.name AS customer_name FROM activities a JOIN contacts c ON c.id = a.contact_id WHERE a.user_id = ? AND a.kind = ? AND a.staff_id = ? AND a.created_at LIKE ? ORDER BY a.id ASC')
    .all(userId, 'interaction', staffId, `${day}%`);
  const orders = db.prepare('SELECT * FROM orders WHERE user_id = ? AND COALESCE(staff_id, 0) = ? AND created_at LIKE ?').all(userId, staffId, `${day}%`);
  const payments = db.prepare("SELECT * FROM contact_ledger WHERE user_id = ? AND source = 'payment' AND created_by = ? AND created_at LIKE ?").all(userId, name, `${day}%`);
  // commission is only surfaced for the platform's own admin account (owner org, id 1); customer orgs never see it
  const commRate = userId === 1 ? (staff?.commission_rate || 0) : 0;
  const commBase = db.prepare(`SELECT COALESCE(SUM(i.ngn_total), 0) AS v FROM invoices i JOIN contacts c ON c.id = i.contact_id
    WHERE i.user_id = ? AND i.status = 'paid' AND i.paid_at LIKE ? AND c.staff_id = ?`).get(userId, `${day}%`, staffId).v;
  return {
    name,
    interactions: interactions.map((a) => ({ channel: a.channel, customer: a.customer_name, note: String(a.body || '').replace(/^\[[a-z]+\]\s?/, '').slice(0, 120) })),
    customers: [...new Set(interactions.map((a) => a.customer_name).filter(Boolean))],
    orders: orders.map((o) => ({ id: o.id, total: o.total_ngn, status: o.status })),
    payments: payments.map((p) => ({ customer: p.created_by === name ? p.note : p.note, amount: p.amount_ngn })),
    payment_total: payments.reduce((s, p) => s + Number(p.amount_ngn), 0),
    commission: Math.round(Number(commBase) * (commRate / 100)),
  };
};
const summarizeFacts = async (userId, facts) => {
  const prompt = facts.map((f) => {
    const conv = f.interactions.length ? `${f.interactions.length} conversations (${f.interactions.map((i) => `${i.channel} with ${i.customer}`).join('; ')})` : 'no conversations logged';
    const ord = f.orders.length ? `${f.orders.length} order(s) raised worth ₦${f.orders.reduce((s, o) => s + Number(o.total), 0).toLocaleString()}` : 'no orders raised';
    const comm = userId === 1 ? `; commission earned ₦${f.commission.toLocaleString()}` : '';
    return `${f.name}: ${conv}; ${ord}; payments received ₦${f.payment_total.toLocaleString()}${comm}`;
  }).join('\n');
  return await askLLM('You summarize a staff member\'s day in Zoria Access CRM. Produce a short, human report: number of conversations with customer names and what was discussed, orders raised, payments received' + (userId === 1 ? ', commission earned' : '') + '. No invented numbers beyond the facts given. Under 180 words.', prompt) || null;
};
app.get('/reports/team-activity', { preHandler: requireAuth }, async (req) => {
  const date = String(req.query.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const rows = db.prepare('SELECT id FROM staff WHERE user_id = ?').all(req.user.id);
  const everyone = [{ id: 0 }, ...rows];
  return { date, rows: everyone.map((s) => ({ staff_id: s.id, ...repDayFacts(req.user.id, s.id, date) })) };
});
app.post('/reports/ai-day', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  const date = String(req.body?.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const me = req.user.staff_id || 0;
  const facts = repDayFacts(req.user.id, me, date);
  if (facts.interactions.length === 0 && facts.orders.length === 0 && facts.payments.length === 0) {
    return { ok: true, empty: true, note: 'No interactions, orders or payments logged for this day yet.' };
  }
  const summary = await summarizeFacts(req.user.id, [facts]) || fallbackDaySummary(facts);
  db.prepare("DELETE FROM staff_reports WHERE user_id = ? AND staff_id = ? AND period = 'day' AND period_key = ?").run(req.user.id, me, date);
  db.prepare("INSERT INTO staff_reports (user_id, staff_id, period, period_key, summary) VALUES (?, ?, 'day', ?, ?)").run(req.user.id, me, date, summary);
  return { ok: true, summary, facts };
});
app.post('/reports/ai-team-day', { preHandler: requireAuth }, async (req, reply) => {
  if (!isOps(req.user)) return reply.code(403).send({ error: 'Only admin, HR or accounts can generate the team report' });
  const date = String(req.body?.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const rows = db.prepare('SELECT id FROM staff WHERE user_id = ?').all(req.user.id);
  const facts = [{ id: 0 }, ...rows].map((s) => ({ staff_id: s.id, ...repDayFacts(req.user.id, s.id, date) }))
    .filter((f) => f.interactions.length || f.orders.length || f.payments.length);
  if (!facts.length) return { ok: true, empty: true, note: 'No team activity logged for this day yet.' };
  const summary = await summarizeFacts(req.user.id, facts) || facts.map((f) => `${f.name}: ${f.interactions.length} conversations, ${f.orders.length} orders, ₦${f.payment_total.toLocaleString()} payments, ₦${f.commission.toLocaleString()} commission`).join('\n');
  db.prepare("DELETE FROM staff_reports WHERE user_id = ? AND staff_id = 0 AND period = 'day' AND period_key = ?").run(req.user.id, date);
  db.prepare("INSERT INTO staff_reports (user_id, staff_id, period, period_key, summary) VALUES (?, 0, 'day', ?, ?)").run(req.user.id, date, summary);
  return { ok: true, summary, facts: facts.map((f) => ({ staff_id: f.staff_id, name: f.name, conversations: f.interactions.length, orders: f.orders.length, payments: f.payment_total, commission: f.commission })) };
});
app.post('/reports/ai-period', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  const period = req.body?.period === 'month' ? 'month' : 'week';
  const now = new Date();
  const key = period === 'month' ? now.toISOString().slice(0, 7) : `${now.getFullYear()}-w${Math.ceil(((now - new Date(now.getFullYear(), 0, 1)) / 864e5 + now.getDay() + 1) / 7)}`;
  const me = req.user.staff_id || 0;
  const days = db.prepare("SELECT * FROM staff_reports WHERE user_id = ? AND staff_id = ? AND period = 'day' AND period_key LIKE ? ORDER BY period_key ASC").all(req.user.id, me, `${key.slice(0, period === 'month' ? 7 : 4)}%`);
  if (!days.length) return { ok: true, empty: true, note: 'No daily reports saved in this period yet. Generate a day report first.' };
  const prompt = days.map((d) => `${d.period_key}: ${d.summary}`).join('\n');
  const summary = await askLLM('You compile a staff member\'s weekly/monthly report in Zoria Access CRM from their daily summaries. Group by week, highlight totals, trends, and best customers. No invented numbers. Under 220 words.', prompt) || days.map((d) => `${d.period_key}: ${d.summary}`).join('\n');
  db.prepare("DELETE FROM staff_reports WHERE user_id = ? AND staff_id = ? AND period = ? AND period_key = ?").run(req.user.id, me, period, key);
  db.prepare('INSERT INTO staff_reports (user_id, staff_id, period, period_key, summary) VALUES (?, ?, ?, ?, ?)').run(req.user.id, me, period, key, summary);
  return { ok: true, period, key, summary };
});
app.get('/reports/ai-reports', { preHandler: requireAuth }, async (req) => {
  const me = req.user.staff_id || 0;
  const own = isOps(req.user) ? '' : 'AND staff_id = ' + me;
  const rows = db.prepare(`SELECT * FROM staff_reports WHERE user_id = ? ${own} ORDER BY id DESC LIMIT 40`).all(req.user.id);
  const by = staffById(req.user.id);
  return { reports: rows.map((r) => ({ ...r, staff_name: r.staff_id === 0 ? 'Team (owner)' : (by[r.staff_id]?.name || 'Staff') })) };
});
const fallbackDaySummary = (facts) => {
  const f = facts;
  return `${f.name} today: ${f.interactions.length} conversation(s) logged (${f.interactions.map((i) => `${i.channel} with ${i.customer}`).join('; ') || 'none'}); ${f.orders.length} order(s) raised worth ₦${f.orders.reduce((s, o) => s + Number(o.total), 0).toLocaleString()}; payments received ₦${f.payment_total.toLocaleString()}.`;
};

// ---------- Speak-to-CRM: one-call quick sale (typed or voice) ----------
app.post('/quick-sale', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  const { name, phone, product_id, qty } = req.body || {};
  if (!name || !product_id || !(Number(qty) > 0)) return reply.code(400).send({ error: 'Customer name, product and quantity are required' });
  const prod = db.prepare('SELECT * FROM products WHERE id = ? AND user_id = ?').get(product_id, req.user.id);
  if (!prod) return reply.code(404).send({ error: 'Product not found' });
  let contact = phone ? db.prepare('SELECT * FROM contacts WHERE user_id = ? AND phone = ?').get(req.user.id, String(phone).slice(0, 24)) : null;
  if (!contact) {
    const info = db.prepare('INSERT INTO contacts (user_id, name, phone, source) VALUES (?, ?, ?, ?)').run(req.user.id, String(name).slice(0, 80), phone ? String(phone).slice(0, 24) : null, 'quick sale');
    contact = db.prepare('SELECT * FROM contacts WHERE id = ?').get(info.lastInsertRowid);
  }
  const total = Number(qty) * Number(prod.unit_price);
  const info = db.prepare(`INSERT INTO orders (user_id, staff_id, contact_id, kind, total_ngn, status, items_json)
    VALUES (?, ?, ?, 'catalog', ?, 'approved', ?)`).run(req.user.id, req.user.staff_id || null, contact.id, total, JSON.stringify([{ product_id: prod.id, name: prod.name, qty: Number(qty), unit_price: prod.unit_price, total }]));
  notify(req.user.id, null, 'quick_sale', `⚡ Quick sale: ${name} bought ${qty} × ${prod.name} for ₦${total.toLocaleString()} (order #${info.lastInsertRowid}).`, { view: 'orders' });
  return { ok: true, order_id: Number(info.lastInsertRowid), contact_id: contact.id, total };
});

// ---------- Ads Studio Phase A: campaign wizard + budget engine + % fee ----------
app.get('/ads', { preHandler: requireAuth }, async (req) => {
  const campaigns = db.prepare('SELECT * FROM ads_campaigns WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  const metaLive = (() => { try { const f = JSON.parse(db.prepare("SELECT value FROM org_settings WHERE user_id = ? AND key = 'features'").get(req.user.id)?.value || '{}'); return !!f.whatsapp; } catch { return false; } })(); // live when Meta verification completes
  return { campaigns, meta_live: !!metaLive, fee_rate: 10 };
});
app.post('/ads', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  if (!tierFeatures(req.user.id).ads) return reply.code(403).send({ error: 'Ads Studio is available on the Grow and Scale plans' });
  const { name, objective, budget_ngn } = req.body || {};
  if (!name || !(Number(budget_ngn) > 0)) return reply.code(400).send({ error: 'Name and budget are required' });
  const info = db.prepare('INSERT INTO ads_campaigns (user_id, name, objective, budget_ngn) VALUES (?, ?, ?, ?)')
    .run(req.user.id, name, objective || 'awareness', Number(budget_ngn));
  return { ok: true, id: Number(info.lastInsertRowid), fee: Math.round(Number(budget_ngn) * 0.10) };
});
app.patch('/ads/:id', { preHandler: requireAuth }, async (req, reply) => {
  const c = db.prepare('SELECT * FROM ads_campaigns WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!c) return reply.code(404).send({ error: 'Campaign not found' });
  const { status, budget_ngn } = req.body || {};
  if (status && !['draft', 'active', 'paused'].includes(status)) return reply.code(400).send({ error: 'Bad status' });
  db.prepare('UPDATE ads_campaigns SET status = COALESCE(?, status), budget_ngn = COALESCE(?, budget_ngn) WHERE id = ?')
    .run(status || null, budget_ngn != null ? Number(budget_ngn) : null, c.id);
  return { ok: true };
});

// ---------- broadcast with templates (queue now, sends when WhatsApp is live) ----------
app.get('/broadcast-templates', { preHandler: requireAuth }, async (req) => {
  return { templates: db.prepare('SELECT * FROM broadcast_templates WHERE user_id = ? ORDER BY id DESC').all(req.user.id) };
});
app.post('/broadcast-templates', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  const { name, body } = req.body || {};
  if (!name || !body) return reply.code(400).send({ error: 'Name and body are required' });
  const info = db.prepare('INSERT INTO broadcast_templates (user_id, name, body) VALUES (?, ?, ?)').run(req.user.id, name, body);
  return { ok: true, id: Number(info.lastInsertRowid) };
});
app.get('/broadcasts', { preHandler: requireAuth }, async (req) => {
  const rows = db.prepare(`SELECT b.*, t.name AS template_name FROM broadcasts b LEFT JOIN broadcast_templates t ON t.id = b.template_id
    WHERE b.user_id = ? ORDER BY b.id DESC LIMIT 50`).all(req.user.id);
  return { broadcasts: rows };
});
app.post('/broadcasts', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  const { template_id, audience, segment_tag } = req.body || {};
  if (!template_id) return reply.code(400).send({ error: 'Pick a template' });
  const info = db.prepare('INSERT INTO broadcasts (user_id, template_id, audience, segment_tag) VALUES (?, ?, ?, ?)')
    .run(req.user.id, Number(template_id), audience || 'all', segment_tag || null);
  return { ok: true, id: Number(info.lastInsertRowid), note: 'Queued. Delivery starts automatically once your WhatsApp Business account is live.' };
});

// ---------- mini storefront (public page, no login) ----------
app.get('/store/:org_id', async (req, reply) => {
  const org = db.prepare('SELECT id, business_name FROM users WHERE id = ? AND COALESCE(is_guest,0) = 0').get(req.params.org_id);
  if (!org) return reply.code(404).send({ error: 'Store not found' });
  const prods = db.prepare("SELECT id, name, sku, category, stock, unit_price FROM products WHERE user_id = ? AND type = 'finished' AND unit_price > 0 ORDER BY category, name LIMIT 60").all(org.id);
  const base = process.env.PUBLIC_BASE_URL || 'http://localhost:4200';
  const cards = prods.map((p) => `
    <div class="card">
      <h3>${escapeHtml(p.name)}</h3>
      <p class="muted">${escapeHtml(p.category || '')}</p>
      <p class="price">₦${Number(p.unit_price).toLocaleString()}</p>
      <form method="GET" action="/store/${org.id}/order">
        <input type="hidden" name="product_id" value="${p.id}">
        <input type="number" name="qty" value="1" min="1" max="${p.stock}" style="width:64px">
        <button type="submit">Order</button>
      </form>
    </div>`).join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(org.business_name || 'Our Store')}</title>
  <style>body{font-family:system-ui,sans-serif;max-width:960px;margin:0 auto;padding:16px;background:#f6f7f9}
  h1{font-size:22px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px}
  .card{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:6px}
  .price{font-weight:700;font-size:18px}.muted{color:#6b7280;font-size:13px;margin:0}
  button{background:#104030;color:#fff;border:0;border-radius:8px;padding:8px 12px;font-size:14px;cursor:pointer}
  button:hover{background:#0b2c22}input{border:1px solid #d1d5db;border-radius:8px;padding:6px}</style></head>
  <body><h1>${escapeHtml(org.business_name || 'Our Store')}</h1><p class="muted">Pick what you need and check out. Payment links are generated instantly.</p>
  <div class="grid">${cards}</div>
  <p class="muted" style="margin-top:18px">Powered by Zoria Access CRM</p></body></html>`;
  return reply.type('text/html').send(html);
});

app.get('/store/:org_id/order', async (req, reply) => {
  const org = db.prepare('SELECT id, business_name FROM users WHERE id = ? AND COALESCE(is_guest,0) = 0').get(req.params.org_id);
  if (!org) return reply.code(404).send({ error: 'Store not found' });
  const prod = db.prepare('SELECT * FROM products WHERE id = ? AND user_id = ?').get(req.query.product_id, org.id);
  if (!prod) return reply.code(404).send({ error: 'Product not found' });
  const qty = Math.min(Math.max(Number(req.query.qty) || 1, 1), Math.max(Number(prod.stock), 1));
  const total = qty * Number(prod.unit_price);
  const base = process.env.PUBLIC_BASE_URL || 'http://localhost:4200';
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Checkout</title>
  <style>body{font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;padding:16px;background:#f6f7f9}
  .card{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:18px;display:flex;flex-direction:column;gap:10px}
  input{width:100%;box-sizing:border-box;border:1px solid #d1d5db;border-radius:8px;padding:10px;font-size:15px}
  button{background:#104030;color:#fff;border:0;border-radius:8px;padding:12px;font-size:15px;cursor:pointer}
  .price{font-weight:700;font-size:20px;margin:0}</style></head><body>
  <div class="card"><h2>Checkout</h2><p>${escapeHtml(prod.name)} × ${qty}</p><p class="price">₦${Number(total).toLocaleString()}</p>
  <form method="POST" action="/store/${org.id}/order">
    <input type="hidden" name="product_id" value="${prod.id}"><input type="hidden" name="qty" value="${qty}">
    <input name="name" placeholder="Your name" required><input name="phone" placeholder="Phone number" required>
    <button type="submit">Generate payment link</button></form></div></body></html>`;
  return reply.type('text/html').send(html);
});

app.post('/store/:org_id/order', async (req, reply) => {
  const org = db.prepare('SELECT id, business_name FROM users WHERE id = ? AND COALESCE(is_guest,0) = 0').get(req.params.org_id);
  if (!org) return reply.code(404).send({ error: 'Store not found' });
  const prod = db.prepare('SELECT * FROM products WHERE id = ? AND user_id = ?').get(req.body.product_id, org.id);
  if (!prod) return reply.code(404).send({ error: 'Product not found' });
  const qty = Math.min(Math.max(Number(req.body.qty) || 1, 1), Math.max(Number(prod.stock), 1));
  const name = String(req.body.name || 'Store customer').slice(0, 80);
  const phone = String(req.body.phone || '').slice(0, 24);
  // find or create the customer
  let contact = phone ? db.prepare('SELECT * FROM contacts WHERE user_id = ? AND phone = ?').get(org.id, phone) : null;
  if (!contact) {
    const info = db.prepare('INSERT INTO contacts (user_id, name, phone, source) VALUES (?, ?, ?, ?)').run(org.id, name, phone || null, 'storefront');
    contact = db.prepare('SELECT * FROM contacts WHERE id = ?').get(info.lastInsertRowid);
  }
  const total = qty * Number(prod.unit_price);
  const invoiceNo = `INV-${Date.now().toString().slice(-8)}`;
  const due = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const vin = db.prepare(`INSERT INTO invoices (user_id, contact_id, number, status, issue_date, due_date, subtotal, tax_rate, tax, total, currency, stock_moved)
    VALUES (?, ?, ?, 'sent', date('now'), ?, ?, 0, 0, ?, 'NGN', 0)`)
    .run(org.id, contact.id, invoiceNo, due, total, total);
  db.prepare('INSERT INTO invoice_items (invoice_id, description, qty, unit_price, amount, product_id) VALUES (?, ?, ?, ?, ?, ?)')
    .run(vin.lastInsertRowid, `${prod.name}${prod.sku ? ' (' + prod.sku + ')' : ''}`, qty, prod.unit_price, total, prod.id);
  const payUrl = `${process.env.PUBLIC_BASE_URL || 'http://localhost:4200'}/pay/${vin.lastInsertRowid}`;
  return reply.type('text/html').send(`<!doctype html><html><head><meta charset="utf-8"><title>Payment link ready</title>
  <style>body{font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;padding:16px;background:#f6f7f9;text-align:center}
  .card{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:22px}
  a{display:inline-block;background:#104030;color:#fff;padding:14px 22px;border-radius:10px;text-decoration:none;font-weight:600}</style></head>
  <body><div class="card"><h2>Order received ✅</h2><p>${escapeHtml(org.business_name)} will reach out to confirm delivery details.</p>
  <a href="${payUrl}">Pay ₦${Number(total).toLocaleString()} now</a><p style="color:#6b7280;font-size:13px">Invoice ${invoiceNo}</p></div></body></html>`);
});

// ---------- background engines: 3-hour alert reminders, invoice chaser, Monday owner digest ----------
const startBackgroundEngines = () => {
  setInterval(() => { // every 10 minutes
    try {
      const now = lagosNow();
      for (const u of db.prepare('SELECT id FROM users WHERE COALESCE(is_guest,0) = 0').all()) {
        // 1. escalating low-stock reminders every 3 hours until acknowledged
        const due = db.prepare(`SELECT * FROM low_stock_alerts WHERE user_id = ? AND ack = 0 AND
          (last_reminded IS NULL OR (julianday('now') - julianday(last_reminded)) * 24 >= 3)`).all(u.id);
        for (const a of due) {
          const prod = db.prepare('SELECT * FROM products WHERE id = ?').get(a.product_id);
          if (!prod) continue;
          if (Number(prod.stock) > Number(prod.low_stock_at)) { // stock recovered: auto-resolve
            db.prepare('UPDATE low_stock_alerts SET ack = 1 WHERE id = ?').run(a.id);
            continue;
          }
          const channel = a.kind === 'raw_material' ? 'inventory' : 'sales';
          const unit = a.kind === 'raw_material' ? 'raw material' : 'product';
          const msg = `🔁 ZURI REMINDER #${a.id}: ${prod.name} (${unit}) is still at ${prod.stock}, below the minimum of ${prod.low_stock_at}. Restock or acknowledge the alert to stop these reminders.`;
          zuriPostChannel(u.id, channel, msg);
          const staffs = db.prepare('SELECT id FROM staff WHERE user_id = ? AND department = ?').all(u.id, channel);
          for (const s of staffs) notify(u.id, s.id, 'stock_alert', msg, { view: 'inventory' });
          notify(u.id, null, 'stock_alert', msg, { view: 'inventory' });
          db.prepare("UPDATE low_stock_alerts SET last_reminded = datetime('now') WHERE id = ?").run(a.id);
        }
        // 2. invoice chaser
        const invs = db.prepare("SELECT * FROM invoices WHERE user_id = ? AND status IN ('sent', 'overdue')").all(u.id);
        for (const inv of invs) sendChaser(u.id, inv);
        // 3. Monday 8am owner weekly digest
        if (now.getHours() === 8 && now.getDay() === 1 && !process.env.DIGEST_TEST) {
          const wd = db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND kind = ? AND created_at >= date(\'now\', \'-7 days\')').get(u.id, 'owner_digest').c;
          if (wd === 0) {
            const sales = db.prepare("SELECT COALESCE(SUM(total), 0) AS v FROM invoices WHERE user_id = ? AND status = 'paid' AND created_at >= date('now', '-7 days')").get(u.id).v;
            const collections = db.prepare("SELECT COALESCE(SUM(amount), 0) AS v FROM contact_ledger WHERE user_id = ? AND created_at >= date('now', '-7 days')").get(u.id).v;
            const newC = db.prepare("SELECT COUNT(*) AS c FROM contacts WHERE user_id = ? AND created_at >= date('now', '-7 days')").get(u.id).c;
            const low = db.prepare('SELECT COUNT(*) AS c FROM low_stock_alerts WHERE user_id = ? AND ack = 0').get(u.id).c;
            const open = db.prepare("SELECT COALESCE(SUM(value_ngn), 0) AS v FROM deals WHERE user_id = ? AND stage NOT IN ('won', 'lost')").get(u.id).v;
            const msg = `📊 ZURI WEEKLY DIGEST: sales ₦${Number(sales).toLocaleString()}, collections ₦${Number(collections).toLocaleString()}, ${newC} new customer(s), open pipeline ₦${Number(open).toLocaleString()}, ${low} unacknowledged low-stock alert(s).`;
            notify(u.id, null, 'owner_digest', msg, { view: 'dashboard' });
            const owner = db.prepare('SELECT email FROM users WHERE id = ?').get(u.id);
            if (owner && owner.email) sendEmail(owner.email, 'Zuria Weekly Digest: your business this week', msg).catch(() => {});
          }
        }
      }
    } catch (e) { console.error('background engines', e.message); }
  }, 10 * 60e3);
};
startBackgroundEngines();

// internal mail / stock / receipts use the same ops gate as orders, declare it up front
const isOps = (u) => !u.dept || u.dept === 'account' || u.dept === 'hr';
const notify = (userId, staffId, kind, message, link) => {
  db.prepare('INSERT INTO notifications (user_id, staff_id, kind, message, link_json) VALUES (?, ?, ?, ?, ?)')
    .run(userId || null, staffId || null, kind, message, link ? JSON.stringify(link) : null);
};

// ---- internal mail (teams): threads, @mentions, and an order/approve/payment stream ----
const staffName = (id) => id ? (db.prepare('SELECT name FROM staff WHERE id = ?').get(id)?.name || null) : null;

// ---- modern chat interface: conversations (DMs + group channels) ----
const myChats = (userId, staffId, userDept) => {
  const me = staffId || 0; // owner (no staff row) is member id 0
  const convos = db.prepare('SELECT * FROM conversations WHERE user_id = ? ORDER BY id ASC').all(userId);
  return convos.filter((c) => {
    if (c.kind === 'dm') {
      const members = JSON.parse(c.member_json || '[]');
      return members.includes(me);
    }
    if (c.dept) {
      // department channel: members of that dept + owner (no dept) + HR
      return !userDept || userDept === 'hr' || userDept === c.dept;
    }
    return true; // General + user-created channels: everyone
  }).map((c) => ({
    ...c,
    members: JSON.parse(c.member_json || '[]'),
    last: db.prepare('SELECT * FROM conversation_messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 1').get(c.id),
  }));
};

const canAccessConv = (c, req) => {
  if (c.kind === 'dm') {
    const members = JSON.parse(c.member_json || '[]');
    return members.includes(req.user.staff_id || 0);
  }
  if (c.dept) return !req.user.dept || req.user.dept === 'hr' || req.user.dept === c.dept;
  return true;
};

app.get('/chat/conversations', { preHandler: requireAuth }, async (req) => {
  const staffList = db.prepare('SELECT id, name, department, role FROM staff WHERE user_id = ? AND can_login = 1 ORDER BY name').all(req.user.id);
  const owner = db.prepare('SELECT name FROM users WHERE id = ?').get(req.user.id);
  // owner pseudo-contact so people can DM the CEO
  const contacts = req.user.dept
    ? [{ id: 0, name: owner?.name || 'CEO', department: 'owner', role: 'CEO / Owner' }, ...staffList]
    : staffList;
  return { conversations: myChats(req.user.id, req.user.staff_id, req.user.dept), staff: contacts };
});

// lightweight real-time: last message id per visible conversation (for unread badges + polling)
app.get('/chat/unread', { preHandler: requireAuth }, async (req) => {
  const convos = myChats(req.user.id, req.user.staff_id, req.user.dept);
  const me = req.user.staff_id || 0;
  let wm = {};
  try { wm = JSON.parse(req.query.watermarks || '{}') || {}; } catch { wm = {}; }
  const rows = convos.map((c) => {
    const mark = Number(wm[c.id]) || 0;
    const unseen = db.prepare('SELECT COUNT(*) AS c FROM conversation_messages WHERE conversation_id = ? AND id > ? AND COALESCE(sender_staff_id, 0) != ?')
      .get(c.id, mark, me).c;
    return {
      conversation_id: c.id,
      last_message_id: c.last ? c.last.id : 0,
      last_body: c.last ? String(c.last.body || '').slice(0, 60) : null,
      last_sender: c.last ? c.last.sender_staff_id : null,
      last_at: c.last ? c.last.created_at : null,
      unseen,
    };
  });
  return { rows };
});

app.get('/chat/conversations/:id', { preHandler: requireAuth }, async (req, reply) => {
  const c = db.prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!c) return reply.code(404).send({ error: 'Conversation not found' });
  if (!canAccessConv(c, req)) return reply.code(403).send({ error: 'Not in this conversation' });
  const ownerName = db.prepare('SELECT name FROM users WHERE id = ?').get(req.user.id)?.name || null;
  const messages = db.prepare('SELECT m.*, s.name AS sender_name FROM conversation_messages m LEFT JOIN staff s ON s.id = m.sender_staff_id WHERE m.conversation_id = ? ORDER BY m.id ASC').all(c.id)
    .map((m) => ({ ...m, mentions: JSON.parse(m.mentions_json || '[]'), groups: JSON.parse(m.groups_json || '[]'), sender_name: m.sender_name || (m.sender_staff_id === null ? ownerName : null) }));
  return { conversation: { ...c, members: JSON.parse(c.member_json || '[]') }, messages };
});

// create a DM with another staff, or a group channel
app.post('/chat/conversations', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  const { kind, with_staff_id, title, members } = req.body || {};
  if (kind === 'dm') {
    if (with_staff_id === undefined || with_staff_id === null) return reply.code(400).send({ error: 'with_staff_id required for DM' });
    const me = req.user.staff_id || 0;
    if (with_staff_id === me) return reply.code(400).send({ error: 'Cannot DM yourself' });
    let otherName;
    if (with_staff_id === 0) {
      otherName = db.prepare('SELECT name FROM users WHERE id = ?').get(req.user.id)?.name || 'CEO';
    } else {
      const other = db.prepare('SELECT id, name FROM staff WHERE id = ? AND user_id = ?').get(with_staff_id, req.user.id);
      if (!other) return reply.code(404).send({ error: 'Staff not found' });
      otherName = other.name;
    }
    const mem = JSON.stringify([me, with_staff_id].sort((a, b) => a - b));
    // reuse existing DM if present
    const existing = db.prepare('SELECT * FROM conversations WHERE user_id = ? AND kind = ? AND member_json = ?').get(req.user.id, 'dm', mem);
    if (existing) return { ok: true, id: existing.id, reused: true };
    const info = db.prepare('INSERT INTO conversations (user_id, kind, title, member_json) VALUES (?, ?, ?, ?)')
      .run(req.user.id, 'dm', otherName, mem);
    return { ok: true, id: info.lastInsertRowid };
  }
  // group channel
  const memArr = Array.isArray(members) ? members : [];
  const info = db.prepare('INSERT INTO conversations (user_id, kind, title, member_json) VALUES (?, ?, ?, ?)')
    .run(req.user.id, 'group', title || 'Group', JSON.stringify(memArr));
  return { ok: true, id: info.lastInsertRowid };
});

app.post('/chat/conversations/:id/messages', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  const c = db.prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!c) return reply.code(404).send({ error: 'Conversation not found' });
  if (!canAccessConv(c, req)) return reply.code(403).send({ error: 'Not in this conversation' });
  const { body, mentions, groups } = req.body || {};
  if (!body || !body.trim()) return reply.code(400).send({ error: 'Message body is required' });
  const mentionsArr = Array.isArray(mentions) ? mentions : [];
  const groupsArr = Array.isArray(groups) ? groups : [];
  const resolved = [...mentionsArr];
  for (const g of groupsArr) {
    const mm = db.prepare('SELECT id FROM staff WHERE user_id = ? AND department = ? AND can_login = 1').all(req.user.id, g);
    for (const m of mm) if (!resolved.includes(m.id)) resolved.push(m.id);
  }
  const info = db.prepare('INSERT INTO conversation_messages (conversation_id, sender_staff_id, body, mentions_json, groups_json) VALUES (?, ?, ?, ?, ?)')
    .run(c.id, req.user.staff_id || null, body, JSON.stringify(resolved), JSON.stringify(groupsArr));
  // notify mentioned
  for (const sid of resolved) {
    if (sid === req.user.staff_id) continue;
    const mentioned = db.prepare('SELECT name FROM staff WHERE id = ?').get(sid);
    const first = mentioned ? mentioned.name.split(' ')[0] : '';
    // strip the raw "@Firstname" token the mention picker leaves in the body, so the preview reads naturally
    const cleanBody = first ? body.replace(new RegExp('@' + first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '').replace(/\s{2,}/g, ' ').trim() : body;
    notify(req.user.id, sid, 'mention', `${req.user.name || 'Someone'} mentioned you${groupsArr.length ? ' (' + groupsArr.join(', ') + ')' : ''}: ${cleanBody.slice(0, 120)}`, { view: 'mail', id: c.id });
  }
  return { ok: true, id: info.lastInsertRowid };
});

// seed "General" + one channel per department on first access if missing
app.get('/chat/ensure-general', { preHandler: requireAuth }, async (req) => {
  const has = db.prepare("SELECT id FROM conversations WHERE user_id = ? AND kind = 'group' AND title = 'General'").get(req.user.id);
  if (!has) {
    const staffIds = db.prepare('SELECT id FROM staff WHERE user_id = ?').all(req.user.id).map((s) => s.id);
    db.prepare("INSERT INTO conversations (user_id, kind, title, member_json) VALUES (?, 'group', 'General', ?)")
      .run(req.user.id, JSON.stringify(staffIds));
  }
  // departmental channels: # Sales, # Support, # Inventory, # HR, # Account
  const depts = ['sales', 'support', 'inventory', 'hr', 'account'];
  const titles = { sales: 'Sales', support: 'Support', inventory: 'Inventory', hr: 'HR', account: 'Account' };
  for (const d of depts) {
    const exists = db.prepare('SELECT id FROM conversations WHERE user_id = ? AND dept = ?').get(req.user.id, d);
    if (!exists) {
      const members = db.prepare('SELECT id FROM staff WHERE user_id = ? AND department = ?').all(req.user.id, d).map((s) => s.id);
      db.prepare("INSERT INTO conversations (user_id, kind, title, dept, member_json) VALUES (?, 'group', ?, ?, ?)")
        .run(req.user.id, titles[d], d, JSON.stringify(members));
    }
  }
  return { conversations: myChats(req.user.id, req.user.staff_id, req.user.dept) };
});

app.get('/mail/threads', { preHandler: requireAuth }, async (req) => {
  // everyone in the org sees the org's team threads (scoped messaging is per-invoice, enforced at the order/invoice layer)
  const threads = db.prepare('SELECT * FROM mail_threads WHERE user_id = ? ORDER BY pinned DESC, id DESC LIMIT 60').all(req.user.id);
  return { threads };
});

app.get('/mail/threads/:id', { preHandler: requireAuth }, async (req) => {
  const t = db.prepare('SELECT * FROM mail_threads WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!t) return reply.code(404).send({ error: 'Thread not found' });
  const messages = db.prepare('SELECT m.*, s.name AS sender_name FROM mail_messages m LEFT JOIN staff s ON s.id = m.sender_staff_id WHERE m.thread_id = ? ORDER BY m.id ASC').all(t.id)
    .map((m) => ({ ...m, mentions: JSON.parse(m.mentions_json || '[]'), groups: JSON.parse(m.groups_json || '[]') }));
  return { thread: t, messages };
});

app.post('/mail/threads', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  const { subject, kind, ref_id } = req.body || {};
  const info = db.prepare('INSERT INTO mail_threads (user_id, subject, kind, ref_id) VALUES (?, ?, ?, ?)')
    .run(req.user.id, subject || null, kind || 'note', ref_id || null);
  return { ok: true, id: info.lastInsertRowid };
});

app.post('/mail/threads/:id/messages', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  const t = db.prepare('SELECT * FROM mail_threads WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!t) return reply.code(404).send({ error: 'Thread not found' });
  const { body, mentions, groups } = req.body || {};
  if (!body || !body.trim()) return reply.code(400).send({ error: 'Message body is required' });
  const mentionsArr = Array.isArray(mentions) ? mentions : [];
  const groupsArr = Array.isArray(groups) ? groups : [];
  // resolve group tags (@sales, @account, @inventory, @support, @hr) to staff ids
  const resolved = [...mentionsArr];
  for (const g of groupsArr) {
    const members = db.prepare('SELECT id FROM staff WHERE user_id = ? AND department = ? AND can_login = 1').all(req.user.id, g);
    for (const m of members) if (!resolved.includes(m.id)) resolved.push(m.id);
  }
  const info = db.prepare('INSERT INTO mail_messages (thread_id, sender_staff_id, body, mentions_json, groups_json) VALUES (?, ?, ?, ?, ?)')
    .run(t.id, req.user.staff_id || null, body, JSON.stringify(resolved), JSON.stringify(groupsArr));
  for (const sid of resolved) {
    if (sid === req.user.staff_id) continue;
    const userName = req.user.name || 'Someone';
    const mentioned = db.prepare('SELECT name FROM staff WHERE id = ?').get(sid);
    const first = mentioned ? mentioned.name.split(' ')[0] : '';
    const cleanBody = first ? body.replace(new RegExp('@' + first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '').replace(/\s{2,}/g, ' ').trim() : body;
    notify(req.user.id, sid, 'mention', `${userName} mentioned you${groupsArr.length ? ' (' + groupsArr.join(', ') + ')' : ''}: ${cleanBody.slice(0, 120)}`, { view: 'mail', id: t.id });
  }
  return { ok: true, id: info.lastInsertRowid };
});

app.get('/staff/mentions', { preHandler: requireAuth }, async (req) => {
  const staff = db.prepare('SELECT id, name, department FROM staff WHERE user_id = ? AND can_login = 1 ORDER BY name').all(req.user.id);
  const groups = ['sales', 'support', 'inventory', 'hr', 'account'];
  return { staff, groups };
});

// stock posts: inventory team posts daily levels; sales reps read them before raising orders
app.get('/stock', { preHandler: requireAuth }, async (req) => {
  const rows = db.prepare('SELECT sp.*, s.name AS poster FROM stock_posts sp LEFT JOIN staff s ON s.id = sp.posted_by WHERE sp.user_id = ? ORDER BY sp.id DESC LIMIT 60').all(req.user.id);
  return { posts: rows };
});

app.post('/stock', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  const { product_name, qty_on_hand, note } = req.body || {};
  if (!product_name || qty_on_hand == null) return reply.code(400).send({ error: 'product_name and qty_on_hand required' });
  const info = db.prepare('INSERT INTO stock_posts (user_id, product_name, qty_on_hand, posted_by, note) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, product_name, Number(qty_on_hand), req.user.staff_id || null, note || null);
  // notify sales reps there's a fresh stock update
  const reps = db.prepare("SELECT id FROM staff WHERE user_id = ? AND department = 'sales' AND can_login = 1").all(req.user.id);
  for (const r of reps) notify(req.user.id, r.id, 'stock_update', `Stock updated: ${product_name}, ${Number(qty_on_hand)} on hand.`, { view: 'dashboard', dept: 'inventory' });
  return { ok: true, id: info.lastInsertRowid };
});

// payment receipts: rep uploads proof (with optional photo) when a customer pays from another account
app.post('/receipts', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  const { contact_id, payer_name, amount_ngn, note, receipt_name, receipt_body, image_data_url } = req.body || {};
  if (!contact_id || !payer_name) return reply.code(400).send({ error: 'contact_id and payer_name are required' });
  const info = db.prepare('INSERT INTO payment_receipts (user_id, contact_id, staff_id, payer_name, amount_ngn, note, receipt_name, receipt_body) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(req.user.id, contact_id, req.user.staff_id || null, payer_name, amount_ngn || null, note || null, receipt_name || null, null);
  // persist the receipt photo (data URL) to disk
  let file = null;
  if (image_data_url && typeof image_data_url === 'string' && image_data_url.startsWith('data:image/')) {
    const m = image_data_url.match(/^data:(image\/\w+);base64,(.+)$/s);
    if (!m) return reply.code(400).send({ error: 'Invalid image format' });
    const [, mime, b64] = m;
    const buf = Buffer.from(b64, 'base64');
    if (buf.length > 8 * 1024 * 1024) return reply.code(413).send({ error: 'Image too large (max 8MB)' });
    const ext = mime.split('/')[1].replace('jpeg', 'jpg');
    file = `receipt-${info.lastInsertRowid}.${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, file), buf);
    db.prepare('UPDATE payment_receipts SET receipt_body = ? WHERE id = ?').run(file, info.lastInsertRowid);
  }
  const c = db.prepare('SELECT company FROM contacts WHERE id = ?').get(contact_id);
  notify(req.user.id, null, 'receipt', `New payment receipt from ${payer_name} (${c?.company || 'customer'})${file ? ' with photo' : ''} awaits matching by accounts.`, { view: 'invoices', id: info.lastInsertRowid });
  return { ok: true, id: info.lastInsertRowid, has_image: !!file };
});

app.get('/receipts/:id/image', { preHandler: requireAuth }, async (req, reply) => {
  const r = db.prepare('SELECT * FROM payment_receipts WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!r) return reply.code(404).send({ error: 'Receipt not found' });
  if (!isOps(req.user) && r.staff_id !== req.user.staff_id) return reply.code(403).send({ error: 'Not your receipt' });
  if (!r.receipt_body) return reply.code(404).send({ error: 'No image attached' });
  const p = path.join(UPLOAD_DIR, r.receipt_body);
  if (!fs.existsSync(p)) return reply.code(404).send({ error: 'Image missing' });
  const ext = path.extname(p).slice(1);
  const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  return reply.header('Content-Type', mime).header('Cache-Control', 'private, max-age=300').send(fs.readFileSync(p));
});

app.get('/receipts', { preHandler: requireAuth }, async (req) => {
  const rows = db.prepare('SELECT r.*, c.company, c.name AS contact_name, s.name AS rep_name FROM payment_receipts r LEFT JOIN contacts c ON c.id = r.contact_id LEFT JOIN staff s ON s.id = r.staff_id WHERE r.user_id = ? ORDER BY r.id DESC LIMIT 60').all(req.user.id)
    .filter((r) => isOps(req.user) || r.staff_id === req.user.staff_id);
  return { rows };
});

app.post('/receipts/:id/match', { preHandler: requireAuth }, async (req, reply) => {
  if (!isOps(req.user)) return reply.code(403).send({ error: 'Only admin/accountant/HR can match receipts' });
  const r = db.prepare('SELECT * FROM payment_receipts WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!r) return reply.code(404).send({ error: 'Receipt not found' });
  const { invoice_id } = req.body || {};
  db.prepare('UPDATE payment_receipts SET status = ?, matched_invoice_id = ? WHERE id = ?').run('matched', invoice_id || null, r.id);
  if (invoice_id) {
    db.prepare("UPDATE invoices SET status = 'paid', paid_at = datetime('now') WHERE id = ? AND user_id = ?").run(invoice_id, req.user.id);
    const inv = db.prepare('SELECT contact_id, ngn_total, total, number FROM invoices WHERE id = ?').get(invoice_id);
    if (inv) postLedger(req.user.id, inv.contact_id, 'credit', inv.ngn_total || inv.total, 'payment', inv.number, `Receipt ${r.id} from ${r.payer_name}`, req.user.name || 'ops');
    const order = db.prepare('SELECT id FROM orders WHERE invoice_id = ?').get(invoice_id);
    if (order) {
      db.prepare("UPDATE orders SET status = 'paid', payment_ref = ?, paid_at = datetime('now') WHERE id = ?").run(`receipt-${r.id}`, order.id);
      notify(req.user.id, r.staff_id, 'payment_received', `Payment matched for invoice #${invoice_id}, receipt from ${r.payer_name}.`, { view: 'invoices', id: invoice_id });
    }
  }
  return { ok: true };
});

// ---- partial payments: rep records (with optional proof), accounts confirms, ledger credits on confirm ----
app.post('/invoices/:id/payments', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!inv) return reply.code(404).send({ error: 'Invoice not found' });
  if (inv.status === 'paid') return reply.code(400).send({ error: 'Invoice already fully paid' });
  const amount = Number(req.body?.amount_ngn || 0);
  if (!(amount > 0)) return reply.code(400).send({ error: 'amount_ngn must be greater than 0' });
  let proofFile = null;
  const pdu = req.body?.proof_data_url;
  if (pdu && typeof pdu === 'string' && pdu.startsWith('data:image/')) {
    const m = pdu.match(/^data:(image\/\w+);base64,(.+)$/s);
    if (!m) return reply.code(400).send({ error: 'Invalid proof image format' });
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 8 * 1024 * 1024) return reply.code(413).send({ error: 'Proof image too large (max 8MB)' });
    proofFile = `pay-${inv.id}-${Date.now()}.${m[1].split('/')[1].replace('jpeg', 'jpg')}`;
    fs.writeFileSync(path.join(PAY_DIR, proofFile), buf);
  }
  const info = db.prepare('INSERT INTO invoice_payments (user_id, invoice_id, contact_id, amount_ngn, method, ref, note, proof_file, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(inv.user_id, inv.id, inv.contact_id, amount, req.body?.method || 'transfer', req.body?.ref || null, req.body?.note || null, proofFile, req.user.staff_id || null);
  db.prepare('INSERT INTO notifications (user_id, staff_id, kind, message) VALUES (?, NULL, ?, ?)')
    .run(inv.user_id, 'payment_submitted', `Payment of ₦${amount.toLocaleString()} submitted against ${inv.number} by ${req.user.name || req.user.email}. Waiting for your confirmation.`);
  return { ok: true, payment: db.prepare('SELECT * FROM invoice_payments WHERE id = ?').get(info.lastInsertRowid) };
});

app.get('/invoices/:id/payments', { preHandler: requireAuth }, async (req, reply) => {
  const inv = db.prepare('SELECT id, user_id, number, ngn_total, total, paid_ngn, status FROM invoices WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!inv) return reply.code(404).send({ error: 'Invoice not found' });
  const rows = db.prepare(`SELECT p.*, s.name AS rep_name, a.name AS confirmer_name FROM invoice_payments p
    LEFT JOIN staff s ON s.id = p.created_by LEFT JOIN staff a ON a.id = p.confirmed_by
    WHERE p.invoice_id = ? AND p.user_id = ? ORDER BY p.id DESC`).all(inv.id, inv.user_id);
  const owed = inv.ngn_total || inv.total;
  return { payments: rows, paid_ngn: inv.paid_ngn || 0, total: owed, remaining: Math.max(0, owed - (inv.paid_ngn || 0)), status: inv.status };
});

app.post('/payments/:id/confirm', { preHandler: requireAuth }, async (req, reply) => {
  if (!isOps(req.user)) return reply.code(403).send({ error: 'Only admin or accounts can confirm payments.' });
  const p = db.prepare('SELECT * FROM invoice_payments WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!p) return reply.code(404).send({ error: 'Payment not found' });
  if (p.status !== 'pending') return reply.code(400).send({ error: `Payment already ${p.status}` });
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND user_id = ?').get(p.invoice_id, req.user.id);
  if (!inv) return reply.code(404).send({ error: 'Invoice not found' });
  db.prepare("UPDATE invoice_payments SET status = 'confirmed', confirmed_by = ?, confirmed_at = datetime('now') WHERE id = ?")
    .run(req.user.staff_id || null, p.id);
  const owed = inv.ngn_total || inv.total;
  const paidNow = (inv.paid_ngn || 0) + p.amount_ngn;
  const full = paidNow >= owed - 0.5; // rounding tolerance
  // ledger credit + wallet in
  postLedger(inv.user_id, inv.contact_id, 'credit', p.amount_ngn, 'payment', inv.number, p.note || `Payment confirmed (${p.method})`, req.user.name || 'accounts');
  walletMove(inv.user_id, 'in', p.amount_ngn, 'payment', 'invoice', inv.id, `Payment for ${inv.number} (${p.method})`, req.user.staff_id, 'completed');
  db.prepare('UPDATE invoices SET paid_ngn = ?, status = ? WHERE id = ?').run(paidNow, full ? 'paid' : 'partial', inv.id);
  if (full) {
    if (!inv.stock_moved) {
      const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? AND product_id IS NOT NULL').all(inv.id);
      for (const it of items) {
        if (!(Number(it.qty) > 0)) continue;
        const onHand = db.prepare('SELECT stock FROM products WHERE id = ?').get(it.product_id)?.stock ?? 0;
        const note = Number(it.qty) > onHand ? `Insufficient stock at payment (had ${onHand}), investigate` : null;
        stockMove(inv.user_id, it.product_id, 'out', Number(it.qty), 'sale', 'invoice', inv.id, note, req.user.staff_id);
      }
      db.prepare('UPDATE invoices SET stock_moved = 1 WHERE id = ?').run(inv.id);
    }
    db.prepare("INSERT INTO activities (user_id, contact_id, kind, channel, body) VALUES (?, ?, 'invoice', 'system', ?)")
      .run(inv.user_id, inv.contact_id, `Invoice ${inv.number} fully paid via confirmed payments (${inv.currency} ${Number(inv.total).toLocaleString()})`);
  }
  notify(inv.user_id, p.created_by, 'payment_confirmed', `Your payment of ₦${Number(p.amount_ngn).toLocaleString()} on ${inv.number} was confirmed.`);
  return { ok: true, paid_ngn: paidNow, full };
});

app.post('/payments/:id/reject', { preHandler: requireAuth }, async (req, reply) => {
  if (!isOps(req.user)) return reply.code(403).send({ error: 'Only admin or accounts can reject payments.' });
  const p = db.prepare('SELECT * FROM invoice_payments WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!p) return reply.code(404).send({ error: 'Payment not found' });
  if (p.status !== 'pending') return reply.code(400).send({ error: `Payment already ${p.status}` });
  db.prepare("UPDATE invoice_payments SET status = 'rejected', confirmed_by = ?, confirmed_at = datetime('now') WHERE id = ?")
    .run(req.user.staff_id || null, p.id);
  notify(p.user_id, p.created_by, 'payment_rejected', `Your payment of ₦${Number(p.amount_ngn).toLocaleString()} was rejected. Check the amount and proof, then resubmit.`);
  return { ok: true };
});

app.get('/payments/:id/proof', { preHandler: requireAuth }, async (req, reply) => {
  const p = db.prepare('SELECT * FROM invoice_payments WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!p || !p.proof_file) return reply.code(404).send({ error: 'No proof attached' });
  const fp = path.join(PAY_DIR, path.basename(p.proof_file));
  if (!fs.existsSync(fp)) return reply.code(404).send({ error: 'Proof file missing' });
  const ext = path.extname(fp).slice(1);
  const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  return reply.header('Content-Type', mime).send(fs.readFileSync(fp));
});

// ---- sales order workflow: reps raise orders, ops approves -> invoice -> delivery -> payment ----
app.get('/orders', { preHandler: requireAuth }, async (req) => {
  const rows = db.prepare(`SELECT o.*, c.company, c.name AS contact_name, s.name AS rep_name
    FROM orders o LEFT JOIN contacts c ON c.id = o.contact_id LEFT JOIN staff s ON s.id = o.staff_id
    WHERE o.user_id = ? ORDER BY o.id DESC`).all(req.user.id)
    .filter((o) => isOps(req.user) || o.staff_id === req.user.staff_id);
  return { rows };
});

app.post('/orders', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  const { contact_id, items, note, kind, payment_terms, description, amount_ngn } = req.body || {};
  if (!contact_id) return reply.code(400).send({ error: 'contact_id is required' });
  const contact = db.prepare('SELECT * FROM contacts WHERE id = ? AND user_id = ?').get(contact_id, req.user.id);
  if (!contact) return reply.code(404).send({ error: 'Customer not found' });
  // attribute to the rep who owns this customer (or the logged-in rep)
  const staffId = req.user.staff_id || contact.staff_id || null;
  const orderKind = kind === 'custom' ? 'custom' : 'catalog';
  let itemsArr, total;
  const shortages = [];
  if (orderKind === 'custom') {
    // customized order: free-form description + optional estimate value
    total = Number(amount_ngn) || 0;
    itemsArr = [{ name: description || 'Custom work', qty: 1, price: total }];
  } else {
    itemsArr = Array.isArray(items) ? items : [];
    if (!itemsArr.length) return reply.code(400).send({ error: 'Add at least one catalog item' });
    // auto-price catalog items from the product table (price comes from the CRM, not the rep)
    total = 0;
    for (const it of itemsArr) {
      const prod = db.prepare('SELECT * FROM products WHERE id = ? AND user_id = ?').get(it.product_id, req.user.id);
      if (!prod) return reply.code(404).send({ error: `Product ${it.product_id} not found` });
      const price = Number(prod.unit_price) || 0;
      const qty = Number(it.qty) || 0;
      // order-time stock guard: never let an order silently exceed what's on hand
      if (qty > Number(prod.stock)) {
        if (prod.type === 'finished' && productionOn(req.user.id)) {
          shortages.push({ prod, qty, shortage: qty - Number(prod.stock) });
        } else {
          return reply.code(400).send({ error: `Only ${prod.stock} × ${prod.name} in stock. Adjust the quantity or restock first.` });
        }
      }
      it.name = prod.name;
      it.price = price;
      it.sku = prod.sku;
      total += price * qty;
    }
  }
  const info = db.prepare(`INSERT INTO orders (user_id, staff_id, contact_id, items_json, total_ngn, status, note, kind, payment_terms)
    VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?)`)
    .run(req.user.id, staffId, contact_id, JSON.stringify(itemsArr), total, note || null, orderKind, payment_terms || null);
  // shortages auto-plan production for orgs with the paid production add-on, but only when the recipe is complete
  const autoPlanned = [];
  const blockedShort = [];
  for (const s of shortages) {
    const comps = db.prepare('SELECT * FROM product_components WHERE product_id = ?').all(s.prod.id).filter((c) => Number(c.qty) > 0);
    if (!comps.length) { blockedShort.push(s.prod.name); continue; }
    db.prepare(`INSERT INTO production_orders (user_id, product_id, qty, status, note, order_id, created_by)
      VALUES (?, ?, ?, 'planned', ?, ?, ?)`)
      .run(req.user.id, s.prod.id, s.shortage, `Auto-planned: order #${info.lastInsertRowid} needs ${s.qty} but only ${s.prod.stock} in stock`, info.lastInsertRowid, req.user.name || req.user.email);
    autoPlanned.push(s.prod.name);
  }
  if (autoPlanned.length) {
    notify(req.user.id, null, 'stock_update',
      `Production planned for ${autoPlanned.length} item(s): orders exceed stock and the Production module has planned the runs.`,
      { view: 'production' });
  }
  if (blockedShort.length) {
    notify(req.user.id, null, 'stock_update',
      `⚠️ Production BLOCKED for: ${blockedShort.join(', ')}. The recipe is not complete (raw materials and quantities missing), so a run cannot be planned. Complete the recipe in Production, then plan the run.`,
      { view: 'production' });
  }
  const rep = staffId ? db.prepare('SELECT name FROM staff WHERE id = ?').get(staffId) : null;
  notify(req.user.id, null, 'order_raised',
    `New order #${info.lastInsertRowid} for ${contact.company || contact.name} (${total.toLocaleString()} naira)${rep ? ' from ' + rep.name : ''} awaits approval.`,
    { view: 'orders', id: info.lastInsertRowid });
  return { ok: true, id: info.lastInsertRowid };
});

app.post('/orders/:id/approve', { preHandler: requireAuth }, async (req, reply) => {
  if (!isOps(req.user)) return reply.code(403).send({ error: 'Only admin/accountant/HR can approve orders' });
  const o = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!o) return reply.code(404).send({ error: 'Order not found' });
  if (o.status !== 'pending') return reply.code(400).send({ error: `Order is already ${o.status}` });
  const contact = db.prepare('SELECT * FROM contacts WHERE id = ?').get(o.contact_id);
  const items = JSON.parse(o.items_json);
  // pricing authority: ops may set the final price at approval (custom orders + discount adjustments)
  const finalTotal = Number(req.body?.final_total_ngn) > 0 ? Number(req.body?.final_total_ngn) : o.total_ngn;
  if (finalTotal !== o.total_ngn) {
    db.prepare('UPDATE orders SET total_ngn = ? WHERE id = ?').run(finalTotal, o.id);
  }
  // auto-raise the invoice (draft -> visible to the rep when delivered)
  const y = new Date().getFullYear();
  const mx = db.prepare("SELECT number FROM invoices WHERE number LIKE ? ORDER BY number DESC LIMIT 1").get(`INV-${y}-%`);
  const ln = mx ? (parseInt(String(mx.number).split('-').pop(), 10) || 0) : 0;
  const number = `INV-${y}-${String(ln + 1).padStart(3, '0')}`;
  const due = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
  const inv = db.prepare(`INSERT INTO invoices (user_id, contact_id, number, status, issue_date, due_date, subtotal, total, tax_rate, tax, currency, fx_rate, ngn_total)
    VALUES (?, ?, ?, 'draft', date('now'), ?, ?, ?, 7.5, ?, 'NGN', 1, ?)`)
    .run(req.user.id, o.contact_id, number, due, finalTotal, finalTotal * 1.075, finalTotal * 0.075, finalTotal);
  postLedger(req.user.id, o.contact_id, 'debit', finalTotal * 1.075, 'order', `order-${o.id}`, `Order #${o.id} delivered, invoice ${number} raised`, 'system');
  for (const it of items) {
    db.prepare('INSERT INTO invoice_items (invoice_id, description, qty, unit_price, amount, product_id) VALUES (?, ?, ?, ?, ?, ?)')
      .run(inv.lastInsertRowid, it.name, it.qty, it.price, (Number(it.price) || 0) * (Number(it.qty) || 0), it.product_id || null);
  }
  db.prepare("UPDATE orders SET status = 'approved', invoice_id = ?, approved_at = datetime('now') WHERE id = ?")
    .run(inv.lastInsertRowid, o.id);
  notify(o.user_id, o.staff_id, 'order_approved',
    `Order #${o.id} approved, invoice ${number} raised for ${contact.company || contact.name}.`,
    { view: 'orders', id: o.id });
  return { ok: true, invoice: number };
});

app.post('/orders/:id/reject', { preHandler: requireAuth }, async (req, reply) => {
  if (!isOps(req.user)) return reply.code(403).send({ error: 'Only admin/accountant/HR can reject orders' });
  const o = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!o) return reply.code(404).send({ error: 'Order not found' });
  db.prepare("UPDATE orders SET status = 'rejected' WHERE id = ?").run(o.id);
  notify(o.user_id, o.staff_id, 'order_rejected', `Order #${o.id} was rejected.`, { view: 'orders', id: o.id });
  return { ok: true };
});

app.post('/orders/:id/deliver', { preHandler: requireAuth }, async (req, reply) => {
  if (!isOps(req.user)) return reply.code(403).send({ error: 'Only admin/accountant/HR can mark delivery' });
  const o = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!o) return reply.code(404).send({ error: 'Order not found' });
  if (o.status !== 'approved') return reply.code(400).send({ error: `Cannot deliver an order that is ${o.status}` });
  db.prepare("UPDATE orders SET status = 'delivered', delivered_at = datetime('now') WHERE id = ?").run(o.id);
  if (o.invoice_id) db.prepare("UPDATE invoices SET status = 'sent' WHERE id = ?").run(o.invoice_id);
  // ---- stock deduction: delivery confirmation is the moment goods leave the store ----
  if (o.kind !== 'custom') {
    const items = JSON.parse(o.items_json || '[]');
    for (const it of items) {
      if (!it.product_id || !(Number(it.qty) > 0)) continue;
      const onHand = db.prepare('SELECT stock FROM products WHERE id = ?').get(it.product_id)?.stock ?? 0;
      const note = Number(it.qty) > onHand ? `Insufficient stock at delivery (had ${onHand}), investigate` : null;
      stockMove(o.user_id, it.product_id, 'out', Number(it.qty), 'sale', 'order', o.id, note, req.user.staff_id);
    }
    if (o.invoice_id) db.prepare('UPDATE invoices SET stock_moved = 1 WHERE id = ?').run(o.invoice_id);
  }
  notify(o.user_id, o.staff_id, 'order_delivered',
    `Order #${o.id} delivered, your invoice ${o.invoice_id ? '#' + o.invoice_id : ''} is now visible in your portal.`,
    { view: 'orders', id: o.id });
  return { ok: true };
});

app.post('/orders/:id/payment', { preHandler: requireAuth }, async (req, reply) => {
  if (!isOps(req.user)) return reply.code(403).send({ error: 'Only admin/accountant/HR can post payments' });
  const o = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!o) return reply.code(404).send({ error: 'Order not found' });
  if (o.status !== 'delivered') return reply.code(400).send({ error: `Cannot take payment for an order that is ${o.status}, it must be delivered first` });
  const { ref } = req.body || {};
  db.prepare("UPDATE orders SET status = 'paid', payment_ref = ?, paid_at = datetime('now') WHERE id = ?").run(ref || null, o.id);
  if (o.invoice_id) db.prepare("UPDATE invoices SET status = 'paid', paid_at = datetime('now') WHERE id = ?").run(o.invoice_id);
  walletMove(o.user_id, 'in', o.total_ngn, 'payment', 'order', o.id, `Order #${o.id} payment${ref ? ' ' + ref : ''}`, req.user.staff_id, 'completed');
  notify(o.user_id, o.staff_id, 'payment_received',
    `Payment received for order #${o.id} (${o.total_ngn.toLocaleString()} naira)${ref ? ' ref ' + ref : ''}.`,
    { view: 'orders', id: o.id });
  return { ok: true };
});

app.get('/inventory-updates', { preHandler: requireAuth }, async (req) => {
  const rows = db.prepare(`SELECT * FROM notifications
    WHERE kind = 'inventory_digest' AND (staff_id = ? OR (staff_id IS NULL AND user_id = ?))
    ORDER BY id DESC LIMIT 20`)
    .all(req.user.staff_id || null, req.user.id)
    .map((n) => ({ ...n, link: n.link_json ? JSON.parse(n.link_json) : null }));
  return { rows };
});

app.get('/notifications', { preHandler: requireAuth }, async (req) => {
  const rows = db.prepare(`SELECT * FROM notifications
    WHERE (staff_id = ? OR (staff_id IS NULL AND user_id = ?)) ORDER BY id DESC LIMIT 40`)
    .all(req.user.staff_id || null, req.user.id)
    .map((n) => ({ ...n, link: n.link_json ? JSON.parse(n.link_json) : null }));
  return { rows };
});

app.post('/notifications/read', { preHandler: requireAuth }, async (req) => {
  const { id } = req.body || {};
  if (id) db.prepare('UPDATE notifications SET read = 1 WHERE id = ?').run(id);
  else db.prepare('UPDATE notifications SET read = 1 WHERE staff_id = ?').run(req.user.staff_id || null);
  return { ok: true };
});

// ---- commissions calculator (HR sees all; sales staff see their own) ----
app.get('/commissions', { preHandler: requireAuth }, async (req) => {
  const isHr = !req.user.dept || req.user.dept === 'hr';
  const staff = db.prepare('SELECT * FROM staff WHERE user_id = ?').all(req.user.id)
    .filter((s) => isHr || s.id === req.user.staff_id);
  const period = new Date().toISOString().slice(0, 7);
  const rows = staff.map((s) => {
    const allTime = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(i.ngn_total), 0) AS v
      FROM invoices i JOIN contacts c ON c.id = i.contact_id
      WHERE i.user_id = ? AND i.status = 'paid' AND c.staff_id = ?`).get(req.user.id, s.id);
    const thisPeriod = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(i.ngn_total), 0) AS v
      FROM invoices i JOIN contacts c ON c.id = i.contact_id
      WHERE i.user_id = ? AND i.status = 'paid' AND c.staff_id = ? AND i.issue_date LIKE ?`).get(req.user.id, s.id, `${period}%`);
    const rate = s.commission_rate || 0;
    return {
      staff_id: s.id, name: s.name, department: s.department, rate,
      period: { paid_invoices: thisPeriod.n, sales_value: thisPeriod.v, commission: Math.round(thisPeriod.v * rate / 100) },
      all_time: { paid_invoices: allTime.n, sales_value: allTime.v, commission: Math.round(allTime.v * rate / 100) },
    };
  });
  return { period, rows };
});

// ---- inventory AI digest: what came in, what was sold, what's low, per period ---- 
const DIGEST_PERIODS = { daily: 1, weekly: 7, monthly: 30, quarterly: 90, biannual: 182, year: 365 };
const DIGEST_LABELS = { daily: 'Today', weekly: 'This week', monthly: 'This month', quarterly: 'This quarter', biannual: 'This half-year', year: 'This year' };

const buildInventoryDigest = (userId, period) => {
  const days = DIGEST_PERIODS[period] || 1;
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const moves = db.prepare(`SELECT m.*, p.name AS product_name FROM stock_movements m JOIN products p ON p.id = m.product_id
    WHERE m.user_id = ? AND m.created_at >= ? ORDER BY m.id DESC`).all(userId, since);
  const ins = moves.filter((m) => m.direction === 'in');
  const outs = moves.filter((m) => m.direction === 'out');
  const sumQty = (arr) => arr.reduce((s, m) => s + Number(m.qty), 0);
  const prods = db.prepare('SELECT * FROM products WHERE user_id = ?').all(userId);
  const low = prods.filter((p) => p.stock <= p.low_stock_at);
  const soldMap = {};
  for (const m of outs) soldMap[m.product_name] = (soldMap[m.product_name] || 0) + Number(m.qty);
  return {
    period, label: DIGEST_LABELS[period], since,
    added: sumQty(ins), sold: sumQty(outs),
    additions: ins.slice(0, 5).map((m) => ({ product: m.product_name, qty: m.qty, at: m.created_at })),
    sold_items: Object.entries(soldMap).map(([product, qty]) => ({ product, qty })).sort((a, b) => b.qty - a.qty).slice(0, 5),
    low_count: low.length,
    low_items: low.slice(0, 5).map((p) => ({ product: p.name, stock: p.stock, alert_at: p.low_stock_at })),
    stock_value: prods.reduce((s, p) => s + p.stock * p.unit_cost, 0),
    skus: prods.length,
    negatives: prods.filter((p) => p.stock < 0).map((p) => p.name),
  };
};

app.get('/ai/inventory-digest', { preHandler: requireAuth }, async (req) => {
  const period = Object.keys(DIGEST_PERIODS).includes(req.query.period) ? req.query.period : 'daily';
  return { digest: buildInventoryDigest(req.user.id, period) };
});

// push a digest to its audiences: EVERYONE sees the same company-wide inventory updates
const pushDigest = (uid, d) => {
  const headline = d.period === 'daily'
    ? `Inventory today: +${d.added} in · −${d.sold} out`
    : `${d.label} inventory: +${d.added} in · −${d.sold} out`;
  const bits = [headline];
  if (d.low_count) bits.push(`${d.low_count} low-stock: ${d.low_items.map((i) => `${i.product} (${i.stock})`).join(', ')}`);
  if (d.negatives.length) bits.push(`Negative stock: ${d.negatives.join(', ')}`);
  bits.push(`Stock value ₦${Number(d.stock_value).toLocaleString()}`);
  const message = bits.join(' · ');
  const link = { view: 'inventory', period: d.period };
  const staffs = db.prepare('SELECT id FROM staff WHERE user_id = ?').all(uid);
  for (const s of staffs) notify(uid, s.id, 'inventory_digest', message, link);
  notify(uid, null, 'inventory_digest', message, link); // owner / CEO
};

// in-app scheduler: every tick, if it's the 08:00–08:59 Lagos window, fire due digests per org
const lagosNow = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'Africa/Lagos' }));
const digestKey = (period, now) => {
  const y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate();
  if (period === 'daily') return now.toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
  if (period === 'weekly') { const wk = Math.floor((d - 1) / 7); return `${y}-${m}-w${wk + 1}`; }
  if (period === 'monthly') return `${y}-${m}`;
  if (period === 'quarterly') return `${y}-q${Math.floor(m / 3.0001) + 1}`;
  if (period === 'biannual') return `${y}-h${m <= 6 ? 1 : 2}`;
  return `${y}`;
};
const digestDueOn = (period, now) => {
  if (period === 'daily') return true;
  if (period === 'weekly') return now.getDay() === 1;                     // Mondays
  if (period === 'monthly') return now.getDate() === 1;                   // 1st
  if (period === 'quarterly') return now.getDate() === 1 && [0, 3, 6, 9].includes(now.getMonth()); // Jan/Apr/Jul/Oct 1
  if (period === 'biannual') return now.getDate() === 1 && [0, 6].includes(now.getMonth());        // Jan 1 / Jul 1
  return now.getDate() === 1 && now.getMonth() === 0;                     // Jan 1 (year-end)
};

const startDigestScheduler = () => {
  const tick = () => {
    try {
      const now = lagosNow();
      if (now.getHours() !== 8 && !process.env.DIGEST_TEST) return; // deliver within the 8am hour, Lagos time
      for (const u of db.prepare('SELECT id FROM users WHERE COALESCE(is_guest,0) = 0').all()) {
        const uid = u.id;
        const lastVal = (key) => db.prepare('SELECT value FROM org_settings WHERE user_id = ? AND key = ?').get(uid, key)?.value;
        const mark = (key, value) => db.prepare('INSERT INTO org_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value').run(uid, key, value);
        for (const period of ['daily', 'weekly', 'monthly', 'quarterly', 'biannual', 'year']) {
          if (!digestDueOn(period, now)) continue;
          const key = `digest_${period}`;
          const stamp = digestKey(period, now);
          if (lastVal(key) === stamp) continue;
          pushDigest(uid, buildInventoryDigest(uid, period));
          mark(key, stamp);
        }
      }
    } catch (err) { /* never let the scheduler kill the server */ }
  };
  setTimeout(tick, 8e3);
  setInterval(tick, 10 * 60e3); // every 10 minutes, fires inside the 8am window
};

// ---- wallet: the org's in-app money, with an in/out ledger ----
const ensureWallet = (userId) => {
  db.prepare('INSERT OR IGNORE INTO wallets (user_id, balance_ngn) VALUES (?, 0)').run(userId);
  return db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(userId);
};
const walletMove = (userId, direction, amount, kind, refType, refId, note, createdBy, status) => {
  ensureWallet(userId);
  const delta = direction === 'in' ? amount : -amount;
  db.prepare('UPDATE wallets SET balance_ngn = balance_ngn + ? WHERE user_id = ?').run(delta, userId);
  const info = db.prepare(`INSERT INTO wallet_transactions (user_id, direction, amount_ngn, kind, ref_type, ref_id, note, created_by, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(userId, direction, amount, kind, refType || null, refId || null, note || null, createdBy || null, status || null);
  return { id: info.lastInsertRowid, balance: db.prepare('SELECT balance_ngn FROM wallets WHERE user_id = ?').get(userId).balance_ngn };
};

app.get('/wallet', { preHandler: requireAuth }, async (req) => {
  const w = ensureWallet(req.user.id);
  const txs = db.prepare(`SELECT t.*, s.name AS by_name FROM wallet_transactions t LEFT JOIN staff s ON s.id = t.created_by
    WHERE t.user_id = ? ORDER BY t.id DESC LIMIT 50`).all(req.user.id);
  return { wallet: w, transactions: txs, demo: !paystackEnabled() };
});

app.post('/wallet/topup', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  if (!isOps(req.user)) return reply.code(403).send({ error: 'Only admin or accounts can top up the wallet' });
  const { amount_ngn, note } = req.body || {};
  const n = Number(amount_ngn);
  if (!(n > 0)) return reply.code(400).send({ error: 'amount_ngn must be a positive number' });
  const r = walletMove(req.user.id, 'in', n, 'topup', null, null, note || 'Manual top-up', req.user.staff_id, 'completed');
  notify(req.user.id, null, 'wallet', `Wallet topped up ₦${n.toLocaleString()}. Balance ₦${r.balance.toLocaleString()}.`, { view: 'wallet' });
  return r;
});

app.post('/wallet/payout', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  if (!isOps(req.user)) return reply.code(403).send({ error: 'Only admin or accounts can move money out' });
  const { amount_ngn, destination, note } = req.body || {};
  const n = Number(amount_ngn);
  if (!(n > 0)) return reply.code(400).send({ error: 'amount_ngn must be a positive number' });
  const w = ensureWallet(req.user.id);
  if (w.balance_ngn < n) return reply.code(400).send({ error: `Insufficient wallet balance (₦${Number(w.balance_ngn).toLocaleString()})` });
  const status = paystackEnabled() ? 'requested' : 'completed';
  const r = walletMove(req.user.id, 'out', n, 'payout', null, null,
    `${destination ? destination + ' ' : ''}${note || 'Payout'}${paystackEnabled() ? '' : ' (demo mode)'}`, req.user.staff_id, status);
  notify(req.user.id, null, 'wallet',
    `Payout ₦${n.toLocaleString()} ${status === 'completed' ? 'processed' : 'requested'}${destination ? ' to ' + destination : ''}. Balance ₦${r.balance.toLocaleString()}.`,
    { view: 'wallet' });
  return r;
});

// ---- expenses ledger ----
const EXPENSE_CATEGORIES = ['Utilities', 'Rent', 'Salaries & Wages', 'Equipment', 'Transport', 'Marketing', 'Supplies', 'Maintenance', 'Training', 'Miscellaneous'];
const expenseSeeAll = (u) => !u.dept || ['account', 'hr'].includes(u.dept) || u.platform || u.platform_only;

app.post('/expenses', { preHandler: requireAuth }, async (req, reply) => {
  const { category, description, amount_ngn, expense_date } = req.body || {};
  const amount = Number(amount_ngn);
  if (!amount || amount <= 0) return reply.code(400).send({ error: 'A positive amount_ngn is required' });
  const info = db.prepare('INSERT INTO expenses (user_id, staff_id, category, description, amount_ngn, expense_date) VALUES (?, ?, ?, ?, ?, ?)')
    .run(req.user.id, req.user.staff_id || null, category || 'Miscellaneous', description || '', amount, expense_date || new Date().toISOString().slice(0, 10));
  return { expense: db.prepare('SELECT * FROM expenses WHERE id = ?').get(info.lastInsertRowid) };
});

app.get('/expenses', { preHandler: requireAuth }, async (req, reply) => {
  const { month, from, to } = req.query || {};
  const seeAll = expenseSeeAll(req.user);
  let rows;
  if (from && to) {
    // range filter: month (YYYY-MM) or full date (YYYY-MM-DD), capped at 12 months
    const f = from.length === 7 ? from + '-01' : from;
    const t = to.length === 7 ? to + '-31' : to;
    const spanDays = (new Date(t) - new Date(f)) / 86400000;
    if (spanDays < 0 || spanDays > 365) return reply.code(400).send({ error: 'Range must be within 12 months' });
    const base = `SELECT e.*, s.name AS staff_name FROM expenses e LEFT JOIN staff s ON s.id = e.staff_id WHERE e.user_id = ? AND e.expense_date >= ? AND e.expense_date <= ?`;
    rows = seeAll
      ? db.prepare(`${base} ORDER BY e.expense_date DESC, e.id DESC`).all(req.user.id, f, t)
      : db.prepare(`${base} AND e.staff_id = ? ORDER BY e.expense_date DESC, e.id DESC`).all(req.user.id, f, t, req.user.staff_id);
  } else if (month) {
    rows = seeAll
      ? db.prepare(`SELECT e.*, s.name AS staff_name FROM expenses e LEFT JOIN staff s ON s.id = e.staff_id WHERE e.user_id = ? AND strftime('%Y-%m', e.expense_date) = ? ORDER BY e.expense_date DESC, e.id DESC`).all(req.user.id, month)
      : db.prepare(`SELECT e.*, s.name AS staff_name FROM expenses e LEFT JOIN staff s ON s.id = e.staff_id WHERE e.user_id = ? AND e.staff_id = ? AND strftime('%Y-%m', e.expense_date) = ? ORDER BY e.expense_date DESC, e.id DESC`).all(req.user.id, req.user.staff_id, month);
  } else {
    rows = seeAll
      ? db.prepare(`SELECT e.*, s.name AS staff_name FROM expenses e LEFT JOIN staff s ON s.id = e.staff_id WHERE e.user_id = ? ORDER BY e.expense_date DESC, e.id DESC LIMIT 200`).all(req.user.id)
      : db.prepare(`SELECT e.*, s.name AS staff_name FROM expenses e LEFT JOIN staff s ON s.id = e.staff_id WHERE e.user_id = ? AND e.staff_id = ? ORDER BY e.expense_date DESC, e.id DESC LIMIT 200`).all(req.user.id, req.user.staff_id);
  }
  return { expenses: rows, categories: EXPENSE_CATEGORIES, see_all: seeAll };
});

app.get('/expenses/report', { preHandler: requireAuth }, async (req, reply) => {
  if (!expenseSeeAll(req.user)) return reply.code(403).send({ error: 'The account department sees the expense report.' });
  const { month, from, to } = req.query || {};
  let rows;
  if (from && to) {
    const f = from.length === 7 ? from + '-01' : from;
    const t = to.length === 7 ? to + '-31' : to;
    const spanDays = (new Date(t) - new Date(f)) / 86400000;
    if (spanDays < 0 || spanDays > 365) return reply.code(400).send({ error: 'Range must be within 12 months' });
    rows = db.prepare(`SELECT category, SUM(amount_ngn) AS total, COUNT(*) AS n FROM expenses WHERE user_id = ? AND expense_date >= ? AND expense_date <= ? GROUP BY category ORDER BY total DESC`)
      .all(req.user.id, f, t);
  } else {
    rows = db.prepare(`SELECT category, SUM(amount_ngn) AS total, COUNT(*) AS n FROM expenses WHERE user_id = ? AND strftime('%Y-%m', expense_date) = ? GROUP BY category ORDER BY total DESC`).all(req.user.id, month);
  }
  const total = rows.reduce((s, r) => s + (r.total || 0), 0);
  return { month: from && to ? `${from} → ${to}` : month, total: Math.round(total), by_category: rows };
});

app.delete('/expenses/:id', { preHandler: requireAuth }, async (req, reply) => {
  const existing = db.prepare('SELECT * FROM expenses WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!existing) return reply.code(404).send({ error: 'Expense not found' });
  if (!expenseSeeAll(req.user) && existing.staff_id !== req.user.staff_id) return reply.code(403).send({ error: 'You can only delete your own expenses' });
  db.prepare('DELETE FROM expenses WHERE id = ?').run(req.params.id);
  return { ok: true };
});

// ---- Books: BASIC-tier bookkeeping (cash book, bank sync, statements) ----
const BOOK_CATEGORIES = ['Sales', 'Other income', 'Rent', 'Salaries & wages', 'Stock & materials', 'Transport', 'Fuel & power', 'Airtime & data', 'Bank charges', 'Office & admin', 'Marketing', 'Miscellaneous'];
const booksOn = (userId) => {
  if (userId === 1) return true; // the platform's own admin account has every feature
  const base = tierFeatures(userId);
  const custom = orgFeatures(userId) || {};
  return !!(custom.books ?? base.books ?? false);
};
// dept access (owner sees everything; accountant/HR staff allowed) + tier feature switch
const booksGate = (req, reply, done) => {
  const dept = req.user.dept;
  if (dept) {
    const allowed = SECTION_ACCESS[dept] || [];
    if (!allowed.includes('books')) return reply.code(403).send({ error: `Your department (${dept}) does not have access to Books.` });
  }
  if (!booksOn(req.user.id)) return reply.code(403).send({ error: 'Books is included on the Basic plan. Ask the Zoria Access team to switch it on for your organization.' });
  done();
};
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const normDate = (d) => {
  const s = String(d || '').trim();
  if (!s) return null;
  const m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/); // DD/MM/YYYY or MM/DD/YYYY is ambiguous; assume DD/MM (Nigerian banks)
  if (m) {
    const [, a, b, y] = m;
    const year = y.length === 2 ? `20${y}` : y;
    const first = Number(a), second = Number(b);
    if (first > 12 && second <= 12) return `${year}-${String(second).padStart(2, '0')}-${String(first).padStart(2, '0')}`;
    return `${year}-${String(second).padStart(2, '0')}-${String(first).padStart(2, '0')}`;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return null;
};
const parseAmount = (s) => {
  let v = String(s ?? '').replace(/[₦NGN\s,]/gi, '').replace(/^₦/, '');
  if (!v) return null;
  let neg = false;
  if (/^\(.*\)$/.test(v)) { neg = true; v = v.slice(1, -1); }
  if (/^-/.test(v)) { neg = true; v = v.replace(/^-/, ''); }
  if (!/^\d+(\.\d+)?$/.test(v)) return null;
  const n = Number(v);
  if (!isFinite(n)) return null;
  return neg ? -n : n;
};
// tolerant CSV parse (quoted fields, commas inside quotes, CR/LF line endings)
const parseCsv = (text) => {
  const rows = [];
  let row = []; let field = ''; let inQ = false;
  const push = () => { row.push(field); field = ''; };
  const endRow = () => { push(); if (row.some((f) => f.trim() !== '')) rows.push(row); row = []; };
  const src = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQ) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else inQ = false;
      } else field += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') push();
    else if (ch === '\n') endRow();
    else field += ch;
  }
  endRow();
  return rows;
};
// best-effort auto-match of one import row against the money trail (transactions preferred)
const matchImportRow = (userId, date, amount, importedId) => {
  const a = Math.abs(Number(amount) || 0);
  const d = date || '';
  const nearAmount = (x) => Math.abs(Math.abs(Number(x || 0)) - a) <= 1;
  const nearDate = (x) => { // within 3 days
    if (!d || !x || x === null) return true;
    const t1 = new Date(d).getTime(); const t2 = new Date(String(x).slice(0, 10)).getTime();
    if (isNaN(t1) || isNaN(t2)) return true;
    return Math.abs(t1 - t2) <= 3 * 86400000;
  };
  const tx = db.prepare('SELECT * FROM transactions WHERE user_id = ? ORDER BY date DESC LIMIT 500').all(userId)
    .find((t) => nearAmount(t.amount) && nearDate(t.date));
  if (tx) return { table: 'transactions', id: tx.id, label: `${tx.type === 'in' ? 'Money in' : 'Money out'} ₦${Number(tx.amount).toLocaleString()} · ${tx.description || tx.category} · ${tx.date}` };
  const pay = db.prepare("SELECT * FROM invoice_payments WHERE user_id = ? AND status = 'confirmed' ORDER BY id DESC LIMIT 500").all(userId)
    .find((p) => nearAmount(p.amount_ngn) && nearDate(String(p.confirmed_at || p.created_at || '').slice(0, 10)));
  if (pay) return { table: 'invoice_payments', id: pay.id, label: `Payment ₦${Number(pay.amount_ngn).toLocaleString()}${pay.note ? ' · ' + pay.note : ''}` };
  const ex = db.prepare('SELECT * FROM expenses WHERE user_id = ? ORDER BY expense_date DESC LIMIT 500').all(userId)
    .find((e) => nearAmount(e.amount_ngn) && nearDate(e.expense_date));
  if (ex) return { table: 'expenses', id: ex.id, label: `${ex.category} ₦${Number(ex.amount_ngn).toLocaleString()} · ${ex.description || ''} · ${ex.expense_date}` };
  return null;
};

app.get('/books/categories', { preHandler: [requireAuth, booksGate] }, async () => ({ categories: BOOK_CATEGORIES }));

app.get('/books/transactions', { preHandler: [requireAuth, booksGate] }, async (req) => {
  const { month } = req.query || {};
  const rows = month
    ? db.prepare("SELECT * FROM transactions WHERE user_id = ? AND strftime('%Y-%m', date) = ? ORDER BY date DESC, id DESC").all(req.user.id, month)
    : db.prepare('SELECT * FROM transactions WHERE user_id = ? ORDER BY date DESC, id DESC LIMIT 500').all(req.user.id);
  const totals = db.prepare(`SELECT
    COALESCE(SUM(CASE WHEN type = 'in' THEN amount ELSE 0 END), 0) AS total_in,
    COALESCE(SUM(CASE WHEN type = 'out' THEN amount ELSE 0 END), 0) AS total_out
    FROM transactions WHERE user_id = ? ${month ? "AND strftime('%Y-%m', date) = ?" : ''}`)
    .get(...(month ? [req.user.id, month] : [req.user.id]));
  return { transactions: rows, total_in: totals.total_in, total_out: totals.total_out, categories: BOOK_CATEGORIES };
});

app.post('/books/transactions', { preHandler: [requireAuth, booksGate] }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  if (!isOps(req.user)) return reply.code(403).send({ error: 'Only the owner, admin or accounts can write the books.' });
  const b = req.body || {};
  const amount = Math.abs(Number(b.amount));
  if (!(amount > 0)) return reply.code(400).send({ error: 'A positive amount is required' });
  const type = b.type === 'in' ? 'in' : 'out';
  const account = ['cash', 'bank', 'momo'].includes(b.account) ? b.account : 'cash';
  const info = db.prepare(`INSERT INTO transactions (user_id, date, type, amount, category, description, party, account)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(req.user.id, b.date || new Date().toISOString().slice(0, 10), type, amount,
      b.category || 'Miscellaneous', b.description || null, b.party || null, account);
  return { transaction: db.prepare('SELECT * FROM transactions WHERE id = ?').get(info.lastInsertRowid) };
});

app.delete('/books/transactions/:id', { preHandler: [requireAuth, booksGate] }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  if (!isOps(req.user)) return reply.code(403).send({ error: 'Only the owner, admin or accounts can write the books.' });
  const existing = db.prepare('SELECT id FROM transactions WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!existing) return reply.code(404).send({ error: 'Transaction not found' });
  db.prepare('DELETE FROM transactions WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  db.prepare('UPDATE bank_imports SET status = ?, matched_tx_id = NULL WHERE matched_tx_id = ? AND user_id = ?').run('unmatched', req.params.id, req.user.id);
  return { ok: true };
});

app.post('/books/bank-import', { preHandler: [requireAuth, booksGate] }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  if (!isOps(req.user)) return reply.code(403).send({ error: 'Only the owner, admin or accounts can write the books.' });
  const csv = String(req.body?.csv || '');
  if (!csv.trim()) return reply.code(400).send({ error: 'csv text is required' });
  const rows = parseCsv(csv);
  if (rows.length < 2) return reply.code(400).send({ error: 'CSV must have a header row and at least one data row' });
  const header = rows[0].map((h) => String(h).toLowerCase().trim());
  const col = (names) => {
    for (const n of names) {
      const i = header.findIndex((h) => h === n || h.startsWith(n));
      if (i >= 0) return i;
    }
    return -1;
  };
  const cDate = col(['date', 'transaction date', 'value date', 'posted date', 'booked date']);
  const cDesc = col(['description', 'narrative', 'details', 'particulars', 'memo', 'remarks', 'transaction details']);
  const cAmount = col(['amount', 'transaction amount', 'value']);
  const cIn = col(['money in', 'credit', 'deposit', 'paid in', 'inflow', 'deposits']);
  const cOut = col(['money out', 'debit', 'withdrawal', 'paid out', 'outflow', 'withdrawals']);
  if (cDate < 0 || cDesc < 0 || (cAmount < 0 && (cIn < 0 || cOut < 0))) {
    return reply.code(400).send({ error: 'Could not find the columns. Expected headers like: Date, Description, Amount (or Money In / Money Out, or Debit / Credit).' });
  }
  let imported = 0, matched = 0, skipped = 0;
  const suggestions = [];
  const stmt = db.prepare('INSERT INTO bank_imports (user_id, date, description, amount, status, matched_tx_id) VALUES (?, ?, ?, ?, ?, ?)');
  for (const r of rows.slice(1)) {
    const date = normDate(r[cDate]);
    const desc = String(r[cDesc] || '').trim();
    let amount;
    if (cAmount >= 0) amount = parseAmount(r[cAmount]);
    else {
      const inV = parseAmount(r[cIn] || '0') || 0;
      const outV = parseAmount(r[cOut] || '0') || 0;
      amount = inV - outV;
      if (inV === 0 && outV === 0 && !(r[cIn] || '').trim() && !(r[cOut] || '').trim()) amount = null;
    }
    if (amount === null || amount === undefined || !date || !desc) { skipped++; continue; }
    const info = stmt.run(req.user.id, date, desc.slice(0, 200), amount, 'unmatched', null);
    imported++;
    const hit = matchImportRow(req.user.id, date, amount, info.lastInsertRowid);
    if (hit) {
      if (hit.table === 'transactions') {
        db.prepare("UPDATE bank_imports SET status = 'matched', matched_tx_id = ? WHERE id = ?").run(hit.id, info.lastInsertRowid);
        matched++;
      } else {
        suggestions.push({ import_id: Number(info.lastInsertRowid), date, description: desc, amount, suggested_ref: hit });
      }
    }
  }
  return { imported, matched, unmatched: imported - matched, skipped, suggestions };
});

app.get('/books/bank-imports', { preHandler: [requireAuth, booksGate] }, async (req) => {
  const { status } = req.query || {};
  const rows = (['unmatched', 'matched', 'ignored'].includes(status)
    ? db.prepare('SELECT b.*, t.date AS tx_date, t.description AS tx_description, t.amount AS tx_amount FROM bank_imports b LEFT JOIN transactions t ON t.id = b.matched_tx_id WHERE b.user_id = ? AND b.status = ? ORDER BY b.id DESC LIMIT 500').all(req.user.id, status)
    : db.prepare('SELECT b.*, t.date AS tx_date, t.description AS tx_description, t.amount AS tx_amount FROM bank_imports b LEFT JOIN transactions t ON t.id = b.matched_tx_id WHERE b.user_id = ? ORDER BY b.id DESC LIMIT 500').all(req.user.id));
  return { imports: rows };
});

app.post('/books/bank-imports/:id/match', { preHandler: [requireAuth, booksGate] }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  if (!isOps(req.user)) return reply.code(403).send({ error: 'Only the owner, admin or accounts can write the books.' });
  const row = db.prepare('SELECT * FROM bank_imports WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!row) return reply.code(404).send({ error: 'Import row not found' });
  const txId = Number(req.body?.transaction_id);
  if (!(txId > 0)) return reply.code(400).send({ error: 'transaction_id is required' });
  let tx = db.prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?').get(txId, req.user.id);
  let created = false;
  if (!tx) {
    // the referenced transaction doesn't exist: create it from the import row
    const type = Number(row.amount) >= 0 ? 'in' : 'out';
    const info = db.prepare(`INSERT INTO transactions (user_id, date, type, amount, category, description, party, account)
      VALUES (?, ?, ?, ?, 'Bank charges', ?, NULL, 'bank')`)
      .run(req.user.id, row.date || new Date().toISOString().slice(0, 10), type, Math.abs(Number(row.amount)), row.description || 'Bank import');
    tx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(info.lastInsertRowid);
    created = true;
  }
  db.prepare("UPDATE bank_imports SET status = 'matched', matched_tx_id = ? WHERE id = ? AND user_id = ?").run(tx.id, row.id, req.user.id);
  return { ok: true, matched_tx_id: tx.id, created };
});

app.post('/books/bank-imports/:id/ignore', { preHandler: [requireAuth, booksGate] }, async (req, reply) => {
  if (req.user.guest) return reply.code(403).send({ error: 'Read-only guest' });
  if (!isOps(req.user)) return reply.code(403).send({ error: 'Only the owner, admin or accounts can write the books.' });
  const row = db.prepare('SELECT * FROM bank_imports WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!row) return reply.code(404).send({ error: 'Import row not found' });
  db.prepare("UPDATE bank_imports SET status = 'ignored', matched_tx_id = NULL WHERE id = ? AND user_id = ?").run(row.id, req.user.id);
  return { ok: true };
});

app.get('/books/snapshot', { preHandler: [requireAuth, booksGate] }, async (req) => {
  const uid = req.user.id;
  const today = new Date().toISOString().slice(0, 10);
  const mth = today.slice(0, 7);
  const todayRevenue = db.prepare("SELECT COALESCE(SUM(amount_ngn),0) AS n FROM contact_ledger WHERE user_id = ? AND direction = 'credit' AND source = 'payment' AND date(created_at) = ?").get(uid, today).n;
  const mtdRevenue = db.prepare("SELECT COALESCE(SUM(amount_ngn),0) AS n FROM contact_ledger WHERE user_id = ? AND direction = 'credit' AND source = 'payment' AND strftime('%Y-%m', created_at) = ?").get(uid, mth).n;
  const mtdExpenses = db.prepare("SELECT COALESCE(SUM(amount_ngn),0) AS n FROM expenses WHERE user_id = ? AND strftime('%Y-%m', expense_date) = ?").get(uid, mth).n;
  const paymentsIn = db.prepare("SELECT COALESCE(SUM(amount_ngn),0) AS n FROM invoice_payments WHERE user_id = ? AND status = 'confirmed'").get(uid).n;
  const txSums = db.prepare(`SELECT
    COALESCE(SUM(CASE WHEN type = 'in' THEN amount ELSE 0 END), 0) AS total_in,
    COALESCE(SUM(CASE WHEN type = 'out' THEN amount ELSE 0 END), 0) AS total_out
    FROM transactions WHERE user_id = ?`).get(uid);
  const expensesTotal = db.prepare('SELECT COALESCE(SUM(amount_ngn),0) AS n FROM expenses WHERE user_id = ?').get(uid).n;
  const receivables = db.prepare('SELECT COALESCE(SUM(ngn_total - COALESCE(paid_ngn,0)),0) AS n FROM invoices WHERE user_id = ? AND ngn_total > COALESCE(paid_ngn,0)').get(uid).n;
  const overdue = db.prepare("SELECT COALESCE(SUM(ngn_total - COALESCE(paid_ngn,0)),0) AS n FROM invoices WHERE user_id = ? AND status IN ('sent','partial','overdue') AND due_date < date('now')").get(uid).n;
  const stock = db.prepare('SELECT COALESCE(SUM(stock * unit_cost),0) AS v, SUM(CASE WHEN stock <= low_stock_at THEN 1 ELSE 0 END) AS low FROM products WHERE user_id = ?').get(uid);
  const topProducts = db.prepare(`SELECT p.name, ROUND(SUM(ii.amount),2) AS revenue
    FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id JOIN products p ON p.id = ii.product_id
    WHERE i.user_id = ? AND ii.product_id IS NOT NULL AND i.status IN ('paid','partial')
    GROUP BY p.id ORDER BY revenue DESC LIMIT 5`).all(uid);
  const topCustomers = db.prepare(`SELECT COALESCE(NULLIF(c.company,''), c.name) AS name, ROUND(SUM(l.amount_ngn),2) AS revenue
    FROM contact_ledger l JOIN contacts c ON c.id = l.contact_id
    WHERE l.user_id = ? AND l.direction = 'credit' AND l.source = 'payment'
    GROUP BY c.id ORDER BY revenue DESC LIMIT 5`).all(uid);
  return {
    today_revenue: r2(todayRevenue),
    mtd_revenue: r2(mtdRevenue),
    mtd_profit: r2(mtdRevenue - mtdExpenses),
    cash_position: r2(paymentsIn + txSums.total_in - expensesTotal - txSums.total_out),
    receivables: r2(receivables),
    overdue: r2(overdue),
    payables: r2(expensesTotal),
    stock_value: r2(stock.v),
    low_stock_count: stock.low || 0,
    top_products: topProducts.map((p) => ({ name: p.name, revenue: r2(p.revenue) })),
    top_customers: topCustomers.map((c) => ({ name: c.name, revenue: r2(c.revenue) })),
  };
});

// monthly buckets between from/to (YYYY-MM-DD, defaults: trailing 12 months)
const monthKey = (y, m) => `${y}-${String(m + 1).padStart(2, '0')}`;
const monthBuckets = (from, to) => {
  const now = new Date();
  let fy = now.getFullYear(), fm = now.getMonth() - 11;
  if (from && /^\d{4}-\d{2}/.test(String(from))) {
    const [y, m] = String(from).slice(0, 7).split('-').map(Number);
    fy = y; fm = m - 1;
  }
  let endY = now.getFullYear(), endM = now.getMonth();
  if (to && /^\d{4}-\d{2}/.test(String(to))) {
    const [y, m] = String(to).slice(0, 7).split('-').map(Number);
    endY = y; endM = m - 1;
  }
  const buckets = [];
  let y = fy, m = fm, guard = 0;
  while (guard++ < 48) {
    if (y > endY || (y === endY && m > endM)) break;
    buckets.push(monthKey(y, m));
    m++;
    if (m > 11) { m = 0; y++; }
  }
  return buckets;
};
const rangeSpan = (from, to) => {
  const now = new Date();
  const f = from || `${monthKey(now.getFullYear(), now.getMonth() - 11)}-01`;
  const t = to || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return { f, t, months: monthBuckets(f, t) };
};

app.get('/books/statements', { preHandler: [requireAuth, booksGate] }, async (req, reply) => {
  const kind = ['pl', 'cashflow', 'receivables', 'payables', 'stock'].includes(req.query?.kind) ? req.query.kind : 'pl';
  const uid = req.user.id;
  const { f, t, months } = rangeSpan(req.query?.from, req.query?.to);
  if (kind === 'pl') {
    const rev = Object.fromEntries(db.prepare(`SELECT strftime('%Y-%m', created_at) AS m, SUM(amount_ngn) AS n FROM contact_ledger
      WHERE user_id = ? AND direction = 'credit' AND source = 'payment' AND date(created_at) >= ? AND date(created_at) <= ?
      GROUP BY m`).all(uid, f, t).map((r) => [r.m, r.n]));
    const exp = Object.fromEntries(db.prepare(`SELECT strftime('%Y-%m', expense_date) AS m, SUM(amount_ngn) AS n FROM expenses
      WHERE user_id = ? AND expense_date >= ? AND expense_date <= ? GROUP BY m`).all(uid, f, t).map((r) => [r.m, r.n]));
    const buckets = months.map((m) => {
      const revenue = r2(rev[m] || 0); const expenses = r2(exp[m] || 0);
      return { month: m, revenue, expenses, profit: r2(revenue - expenses) };
    });
    return { kind, from: f, to: t, buckets, total_revenue: r2(buckets.reduce((s, b) => s + b.revenue, 0)), total_expenses: r2(buckets.reduce((s, b) => s + b.expenses, 0)), total_profit: r2(buckets.reduce((s, b) => s + b.profit, 0)) };
  }
  if (kind === 'cashflow') {
    const inRows = [
      ...db.prepare(`SELECT strftime('%Y-%m', created_at) AS m, amount_ngn AS n FROM wallet_transactions WHERE user_id = ? AND direction = 'in' AND date(created_at) >= ? AND date(created_at) <= ?`).all(uid, f, t),
      ...db.prepare(`SELECT strftime('%Y-%m', date) AS m, amount AS n FROM transactions WHERE user_id = ? AND type = 'in' AND date >= ? AND date <= ?`).all(uid, f, t),
    ];
    const outRows = [
      ...db.prepare(`SELECT strftime('%Y-%m', created_at) AS m, amount_ngn AS n FROM wallet_transactions WHERE user_id = ? AND direction = 'out' AND date(created_at) >= ? AND date(created_at) <= ?`).all(uid, f, t),
      ...db.prepare(`SELECT strftime('%Y-%m', date) AS m, amount AS n FROM transactions WHERE user_id = ? AND type = 'out' AND date >= ? AND date <= ?`).all(uid, f, t),
      ...db.prepare(`SELECT strftime('%Y-%m', expense_date) AS m, amount_ngn AS n FROM expenses WHERE user_id = ? AND expense_date >= ? AND expense_date <= ?`).all(uid, f, t),
    ];
    const sum = (rows) => rows.reduce((s, r) => s + (Number(r.n) || 0), 0);
    const gi = {}; const go = {};
    for (const r of inRows) gi[r.m] = (gi[r.m] || 0) + (Number(r.n) || 0);
    for (const r of outRows) go[r.m] = (go[r.m] || 0) + (Number(r.n) || 0);
    const buckets = months.map((m) => {
      const money_in = r2(gi[m] || 0); const money_out = r2(go[m] || 0);
      return { month: m, money_in, money_out, net: r2(money_in - money_out) };
    });
    return { kind, from: f, to: t, buckets, total_in: r2(sum(inRows)), total_out: r2(sum(outRows)), net: r2(sum(inRows) - sum(outRows)) };
  }
  if (kind === 'receivables') {
    const rows = db.prepare(`SELECT i.id, i.number, COALESCE(NULLIF(c.company,''), c.name) AS contact, i.due_date, i.ngn_total AS total,
        COALESCE(i.paid_ngn,0) AS paid, (i.ngn_total - COALESCE(i.paid_ngn,0)) AS balance, i.status
      FROM invoices i LEFT JOIN contacts c ON c.id = i.contact_id
      WHERE i.user_id = ? AND (i.ngn_total - COALESCE(i.paid_ngn,0)) > 0 AND i.due_date >= ? AND i.due_date <= ?
      ORDER BY i.due_date ASC`).all(uid, f, t);
    return { kind, from: f, to: t, rows, total: r2(rows.reduce((s, r) => s + (r.balance || 0), 0)) };
  }
  if (kind === 'payables') {
    const rows = db.prepare(`SELECT e.id, e.expense_date, e.category, e.description, e.amount_ngn AS amount
      FROM expenses e WHERE e.user_id = ? AND e.expense_date >= ? AND e.expense_date <= ? ORDER BY e.expense_date DESC`).all(uid, f, t);
    return { kind, from: f, to: t, rows, total: r2(rows.reduce((s, r) => s + (r.amount || 0), 0)) };
  }
  // stock
  const rows = db.prepare(`SELECT id, name, sku, category, stock, unit_cost, (stock * unit_cost) AS value
    FROM products WHERE user_id = ? ORDER BY value DESC`).all(uid);
  return { kind, from: f, to: t, rows, total: r2(rows.reduce((s, r) => s + (r.value || 0), 0)) };
});

app.get('/books/statements/export', { preHandler: [requireAuth, booksGate] }, async (req, reply) => {
  const kind = ['pl', 'cashflow', 'receivables', 'payables', 'stock'].includes(req.query?.kind) ? req.query.kind : 'pl';
  const st = await (async () => {
    const uid = req.user.id;
    const { f, t, months } = rangeSpan(req.query?.from, req.query?.to);
    if (kind === 'pl') {
      const rev = Object.fromEntries(db.prepare(`SELECT strftime('%Y-%m', created_at) AS m, SUM(amount_ngn) AS n FROM contact_ledger
        WHERE user_id = ? AND direction = 'credit' AND source = 'payment' AND date(created_at) >= ? AND date(created_at) <= ? GROUP BY m`).all(uid, f, t).map((r) => [r.m, r.n]));
      const exp = Object.fromEntries(db.prepare(`SELECT strftime('%Y-%m', expense_date) AS m, SUM(amount_ngn) AS n FROM expenses
        WHERE user_id = ? AND expense_date >= ? AND expense_date <= ? GROUP BY m`).all(uid, f, t).map((r) => [r.m, r.n]));
      const buckets = months.map((m) => ({ month: m, revenue: r2(rev[m] || 0), expenses: r2(exp[m] || 0), profit: r2((rev[m] || 0) - (exp[m] || 0)) }));
      return { title: 'Profit and Loss', head: ['Month', 'Revenue', 'Expenses', 'Profit'], body: buckets.map((b) => [b.month, b.revenue, b.expenses, b.profit]), foot: ['Total', r2(buckets.reduce((s, b) => s + b.revenue, 0)), r2(buckets.reduce((s, b) => s + b.expenses, 0)), r2(buckets.reduce((s, b) => s + b.profit, 0))] };
    }
    if (kind === 'cashflow') {
      const inRows = [
        ...db.prepare(`SELECT strftime('%Y-%m', created_at) AS m, amount_ngn AS n FROM wallet_transactions WHERE user_id = ? AND direction = 'in' AND date(created_at) >= ? AND date(created_at) <= ?`).all(uid, f, t),
        ...db.prepare(`SELECT strftime('%Y-%m', date) AS m, amount AS n FROM transactions WHERE user_id = ? AND type = 'in' AND date >= ? AND date <= ?`).all(uid, f, t),
      ];
      const outRows = [
        ...db.prepare(`SELECT strftime('%Y-%m', created_at) AS m, amount_ngn AS n FROM wallet_transactions WHERE user_id = ? AND direction = 'out' AND date(created_at) >= ? AND date(created_at) <= ?`).all(uid, f, t),
        ...db.prepare(`SELECT strftime('%Y-%m', date) AS m, amount AS n FROM transactions WHERE user_id = ? AND type = 'out' AND date >= ? AND date <= ?`).all(uid, f, t),
        ...db.prepare(`SELECT strftime('%Y-%m', expense_date) AS m, amount_ngn AS n FROM expenses WHERE user_id = ? AND expense_date >= ? AND expense_date <= ?`).all(uid, f, t),
      ];
      const gi = {}; const go = {};
      for (const r of inRows) gi[r.m] = (gi[r.m] || 0) + (Number(r.n) || 0);
      for (const r of outRows) go[r.m] = (go[r.m] || 0) + (Number(r.n) || 0);
      const buckets = months.map((m) => ({ month: m, money_in: r2(gi[m] || 0), money_out: r2(go[m] || 0), net: r2((gi[m] || 0) - (go[m] || 0)) }));
      const tin = inRows.reduce((s, r) => s + (Number(r.n) || 0), 0); const tout = outRows.reduce((s, r) => s + (Number(r.n) || 0), 0);
      return { title: 'Cash Flow', head: ['Month', 'Money in', 'Money out', 'Net'], body: buckets.map((b) => [b.month, b.money_in, b.money_out, b.net]), foot: ['Total', r2(tin), r2(tout), r2(tin - tout)] };
    }
    if (kind === 'receivables') {
      const rows = db.prepare(`SELECT i.number, COALESCE(NULLIF(c.company,''), c.name) AS contact, i.due_date, i.ngn_total AS total, COALESCE(i.paid_ngn,0) AS paid, (i.ngn_total - COALESCE(i.paid_ngn,0)) AS balance, i.status
        FROM invoices i LEFT JOIN contacts c ON c.id = i.contact_id
        WHERE i.user_id = ? AND (i.ngn_total - COALESCE(i.paid_ngn,0)) > 0 AND i.due_date >= ? AND i.due_date <= ? ORDER BY i.due_date ASC`).all(uid, f, t);
      return { title: 'Receivables', head: ['Invoice', 'Customer', 'Due date', 'Total', 'Paid', 'Balance', 'Status'], body: rows.map((r) => [r.number, r.contact, r.due_date, r.total, r.paid, r.balance, r.status]), foot: ['Total', '', '', '', '', r2(rows.reduce((s, r) => s + (r.balance || 0), 0)), ''] };
    }
    if (kind === 'payables') {
      const rows = db.prepare(`SELECT e.expense_date, e.category, e.description, e.amount_ngn AS amount FROM expenses e
        WHERE e.user_id = ? AND e.expense_date >= ? AND e.expense_date <= ? ORDER BY e.expense_date DESC`).all(uid, f, t);
      return { title: 'Payables', head: ['Date', 'Category', 'Description', 'Amount'], body: rows.map((r) => [r.expense_date, r.category, r.description, r.amount]), foot: ['Total', '', '', r2(rows.reduce((s, r) => s + (r.amount || 0), 0))] };
    }
    const rows = db.prepare(`SELECT name, sku, category, stock, unit_cost, (stock * unit_cost) AS value FROM products WHERE user_id = ? ORDER BY value DESC`).all(uid);
    return { title: 'Stock', head: ['Product', 'SKU', 'Category', 'Stock', 'Unit cost', 'Value'], body: rows.map((r) => [r.name, r.sku || '', r.category || '', r.stock, r.unit_cost, r.value]), foot: ['Total', '', '', '', '', r2(rows.reduce((s, r) => s + (r.value || 0), 0))] };
  })();
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [];
  lines.push(st.title);
  lines.push(`From,${req.query?.from || ''},To,${req.query?.to || ''}`);
  lines.push('');
  lines.push(st.head.map(esc).join(','));
  for (const row of st.body) lines.push(row.map(esc).join(','));
  lines.push('');
  lines.push(st.foot.map(esc).join(','));
  reply.header('Content-Type', 'text/csv');
  reply.header('Content-Disposition', `attachment; filename="books-${kind}.csv"`);
  return lines.join('\n');
});

app.get('/books/customer-statement/:contactId', { preHandler: [requireAuth, booksGate] }, async (req, reply) => {
  const contact = db.prepare('SELECT * FROM contacts WHERE id = ? AND user_id = ?').get(req.params.contactId, req.user.id);
  if (!contact) return reply.code(404).send({ error: 'Contact not found' });
  const rows = db.prepare(`SELECT id, direction, amount_ngn, balance_after, source, source_ref, note, needs_note, created_by, created_at
    FROM contact_ledger WHERE user_id = ? AND contact_id = ? ORDER BY id ASC`).all(req.user.id, contact.id);
  const invoices = db.prepare(`SELECT id, number, status, total, ngn_total, paid_ngn, due_date, created_at
    FROM invoices WHERE user_id = ? AND contact_id = ? ORDER BY id DESC`).all(req.user.id, contact.id);
  return {
    contact: { id: contact.id, name: contact.name, company: contact.company, phone: contact.phone, email: contact.email },
    balance: Number(contact.debt_ngn || 0),
    ledger: rows,
    invoices,
  };
});

// ---- multi-channel inbox (whatsapp + instagram + messenger + tiktok + email) ----
const INBOX_CHANNELS = [
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'instagram', label: 'Instagram' },
  { key: 'messenger', label: 'Facebook Messenger' },
  { key: 'tiktok', label: 'TikTok' },
  { key: 'email', label: 'Email' },
];

app.get('/inbox/channels', { preHandler: requireAuth }, async (req) => {
  const { cfg } = tierOf(req.user.id);
  const allowed = cfg.channels;
  const rows = db.prepare('SELECT * FROM inbox_channels WHERE user_id = ?').all(req.user.id);
  const map = Object.fromEntries(rows.map((r) => [r.channel, r]));
  const unread = db.prepare("SELECT channel, COUNT(*) AS n FROM messages WHERE user_id = ? AND direction = 'in' AND read = 0 GROUP BY channel").all(req.user.id);
  const unreadMap = Object.fromEntries(unread.map((r) => [r.channel, r.n]));
  const channels = INBOX_CHANNELS.filter((c) => allowed.includes(c.key)).map((c) => {
    const st = c.key === 'whatsapp' && waEnabled() ? 'connected' : (map[c.key]?.status || 'disconnected');
    return {
      ...c,
      status: st,
      unread: unreadMap[c.key] || 0,
      account_id: map[c.key]?.account_id || null,
      connected_at: map[c.key]?.connected_at || null,
    };
  });
  return { channels };
});

app.post('/inbox/channels/:channel/connect', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.dept) return reply.code(403).send({ error: 'Only the organization owner can connect channels.' });
  const ch = INBOX_CHANNELS.find((c) => c.key === req.params.channel);
  if (!ch) return reply.code(404).send({ error: 'Unknown channel' });
  const { cfg } = tierOf(req.user.id);
  if (!cfg.channels.includes(ch.key)) return reply.code(403).send({ error: `${ch.label} is not included in your ${cfg.label} plan. Upgrade to unlock it.` });
  const { account_id } = req.body || {};
  db.prepare(`INSERT INTO inbox_channels (user_id, channel, status, account_id, connected_at) VALUES (?, ?, 'connected', ?, datetime('now'))
    ON CONFLICT(user_id, channel) DO UPDATE SET status = 'connected', account_id = excluded.account_id, connected_at = datetime('now'), updated_at = datetime('now')`)
    .run(req.user.id, ch.key, account_id || null);
  return { ok: true, channel: ch.key, status: 'connected' };
});

app.post('/inbox/channels/:channel/disconnect', { preHandler: requireAuth }, async (req, reply) => {
  if (req.user.dept) return reply.code(403).send({ error: 'Only the organization owner can disconnect channels.' });
  const ch = INBOX_CHANNELS.find((c) => c.key === req.params.channel);
  if (!ch) return reply.code(404).send({ error: 'Unknown channel' });
  db.prepare(`INSERT INTO inbox_channels (user_id, channel, status, account_id) VALUES (?, ?, 'disconnected', NULL)
    ON CONFLICT(user_id, channel) DO UPDATE SET status = 'disconnected', account_id = NULL, updated_at = datetime('now')`)
    .run(req.user.id, ch.key);
  return { ok: true, channel: ch.key, status: 'disconnected' };
});

// inbound webhooks for Meta (Instagram + Messenger) and TikTok, live once business verification lands
app.post('/webhooks/meta', async (req, reply) => {
  for (const e of req.body?.entry || []) {
    const events = [...(e.messaging || []), ...((e.changes || []).map((c) => c.value))];
    for (const ev of events) {
      const sender = ev.sender?.id || ev.from?.id || '';
      const msg = ev.message;
      const channel = e.messaging ? 'messenger' : 'instagram';
      const conn = db.prepare(`SELECT user_id FROM inbox_channels WHERE channel = ? AND status != 'disconnected' LIMIT 1`).get(channel);
      if (!conn || !sender || !msg?.text) continue;
      let contact = db.prepare('SELECT id FROM contacts WHERE user_id = ? AND (email = ? OR phone LIKE ?) LIMIT 1').get(conn.user_id, sender, `%${sender.slice(-8)}%`);
      if (!contact) {
        const info = db.prepare("INSERT INTO contacts (user_id, name, phone, tags) VALUES (?, ?, ?, 'lead')").run(conn.user_id, `${channel === 'instagram' ? 'IG' : 'Messenger'} contact ${sender.slice(-4)}`, sender);
        contact = { id: info.lastInsertRowid };
      }
      db.prepare("INSERT INTO messages (user_id, contact_id, direction, body, status, read, channel) VALUES (?, ?, 'in', ?, 'received', 0, ?)")
        .run(conn.user_id, contact.id, msg.text, channel);
    }
  }
  return { ok: true };
});

app.post('/webhooks/tiktok', async (req, reply) => {
  const msg = req.body?.message;
  if (!msg?.sender_id || !msg?.text) return { ok: true };
  const conn = db.prepare(`SELECT user_id FROM inbox_channels WHERE channel = 'tiktok' AND status != 'disconnected' LIMIT 1`).get();
  if (!conn) return { ok: true };
  let contact = db.prepare('SELECT id FROM contacts WHERE user_id = ? AND (email = ? OR phone LIKE ?) LIMIT 1').get(conn.user_id, msg.sender_id, `%${msg.sender_id.slice(-8)}%`);
  if (!contact) {
    const info = db.prepare("INSERT INTO contacts (user_id, name, phone, tags) VALUES (?, ?, ?, 'lead')").run(conn.user_id, `TikTok contact ${msg.sender_id.slice(-4)}`, msg.sender_id);
    contact = { id: info.lastInsertRowid };
  }
  db.prepare("INSERT INTO messages (user_id, contact_id, direction, body, status, read, channel) VALUES (?, ?, 'in', ?, 'received', 0, 'tiktok')")
    .run(conn.user_id, contact.id, msg.text);
  return { ok: true };
});

// ---- health ----
app.get('/health', async () => ({ ok: true, service: 'omnicrm-api', time: new Date().toISOString() }));

// ---- internal: accounts-sheet sync queue (host-local sync script pulls + appends to the live sheet) ----
const SYNC_SECRET = process.env.SYNC_SECRET || 'omnicrm-sync-local';
app.get('/internal/sync-queue', async (req, reply) => {
  if (req.headers['x-sync-secret'] !== SYNC_SECRET) return reply.code(403).send({ error: 'Forbidden' });
  const rows = db.prepare('SELECT * FROM sheet_sync_queue WHERE synced = 0 ORDER BY id ASC LIMIT 50').all();
  return { rows };
});
app.post('/internal/sync-queue/ack', async (req, reply) => {
  if (req.headers['x-sync-secret'] !== SYNC_SECRET) return reply.code(403).send({ error: 'Forbidden' });
  const { ids } = req.body || {};
  if (!Array.isArray(ids) || !ids.length) return reply.code(400).send({ error: 'ids array required' });
  const stmt = db.prepare('UPDATE sheet_sync_queue SET synced = 1 WHERE id = ?');
  for (const id of ids) stmt.run(id);
  return { ok: true, synced: ids.length };
});

// internal: signup-emails ledger sync (separate live sheet) — same host-local script drains it
app.get('/internal/email-queue', async (req, reply) => {
  if (req.headers['x-sync-secret'] !== SYNC_SECRET) return reply.code(403).send({ error: 'Forbidden' });
  const rows = db.prepare(`SELECT q.id, q.email, q.org, q.event, q.created_at, COALESCE(u.email_verified, 0) AS email_verified
    FROM email_sync_queue q LEFT JOIN users u ON u.email = q.email WHERE q.synced = 0 ORDER BY q.id ASC LIMIT 50`).all();
  return { rows };
});
app.post('/internal/email-queue/ack', async (req, reply) => {
  if (req.headers['x-sync-secret'] !== SYNC_SECRET) return reply.code(403).send({ error: 'Forbidden' });
  const { ids } = req.body || {};
  if (!Array.isArray(ids) || !ids.length) return reply.code(400).send({ error: 'ids array required' });
  const stmt = db.prepare('UPDATE email_sync_queue SET synced = 1 WHERE id = ?');
  for (const id of ids) stmt.run(id);
  return { ok: true, synced: ids.length };
});

// ---- platform (super-admin) console: the vendor above all orgs ----
const platformOnly = (req, reply, done) => (req.user.platform_only ? done() : reply.code(403).send({ error: 'Platform admins only' }));
const audit = (adminId, action, targetId, detail) => {
  db.prepare('INSERT INTO platform_audit (admin_id, action, target_id, detail) VALUES (?, ?, ?, ?)')
    .run(adminId, action, targetId || null, detail || null);
};

// platform console: in-app Zuri conversations across every org + escalations
app.get('/platform/zuri-chats', { preHandler: [requireAuth, platformOnly] }, async (req) => {
  const rows = db.prepare(`SELECT a.id, a.kind, a.body, a.source, a.created_at, u.email, u.business_name
    FROM ai_audit a JOIN users u ON u.id = a.user_id
    WHERE a.kind IN ('zuri_org', 'zuri_escalation') ORDER BY a.id DESC LIMIT 60`).all();
  return { rows };
});

app.get('/platform/summary', { preHandler: [requireAuth, platformOnly] }, async (req) => {
  const count = (sql) => db.prepare(sql).get().c;
  const sum = (sql) => db.prepare(sql).get().v || 0;
  return {
    orgs: count('SELECT COUNT(*) c FROM users WHERE COALESCE(platform_only,0) = 0 AND COALESCE(is_guest,0) = 0'),
    guests: count('SELECT COUNT(*) c FROM users WHERE COALESCE(is_guest,0) = 1'),
    staff: count('SELECT COUNT(*) c FROM staff'),
    contacts: count('SELECT COUNT(*) c FROM contacts'),
    invoices_paid_value: sum('SELECT COALESCE(SUM(ngn_total),0) v FROM invoices WHERE status = \'paid\''),
    fees_earned_total: sum("SELECT COALESCE(SUM(CASE WHEN fee > 0 AND status = 'paid' THEN (ngn_total || total) * (fee * 1.0 / (total + fee)) ELSE 0 END), 0) v FROM invoices"),
    wallet_balances: sum('SELECT COALESCE(SUM(balance_ngn),0) v FROM wallets'),
    ai_calls_today: count("SELECT COUNT(*) c FROM ai_audit WHERE created_at >= date('now')"),
  };
});

app.get('/platform/orgs', { preHandler: [requireAuth, platformOnly] }, async (req) => {
  const orgs = db.prepare('SELECT id, email, name, business_name, is_guest, created_at FROM users WHERE COALESCE(platform_only,0) = 0 AND COALESCE(is_guest,0) = 0 ORDER BY id').all()
    .map((o) => ({
      ...o,
      staff: db.prepare('SELECT COUNT(*) AS c FROM staff WHERE user_id = ?').get(o.id).c,
      contacts: db.prepare('SELECT COUNT(*) AS c FROM contacts WHERE user_id = ?').get(o.id).c,
      invoices: db.prepare('SELECT COUNT(*) AS c FROM invoices WHERE user_id = ?').get(o.id).c,
      features: orgFeatures(o.id),
      fees_earned_ngn: Math.round(db.prepare("SELECT COALESCE(SUM(CASE WHEN fee > 0 AND status = 'paid' THEN (ngn_total || total) * (fee * 1.0 / (total + fee)) ELSE 0 END), 0) AS v FROM invoices WHERE user_id = ?").get(o.id).v),
    }));
  return { orgs };
});

// super admin audit: every ledger row in one organization
app.get('/platform/orgs/:id/ledger', { preHandler: [requireAuth, platformOnly] }, async (req, reply) => {
  const u = db.prepare('SELECT id, email, business_name FROM users WHERE id = ?').get(req.params.id);
  if (!u) return reply.code(404).send({ error: 'Organization not found' });
  const rows = db.prepare(`SELECT l.*, c.name AS contact_name, c.company FROM contact_ledger l
    LEFT JOIN contacts c ON c.id = l.contact_id
    WHERE l.user_id = ? ORDER BY l.id DESC LIMIT 500`).all(u.id);
  const totals = db.prepare("SELECT COUNT(*) AS entries, COALESCE(SUM(CASE WHEN direction = 'debit' THEN amount_ngn ELSE 0 END), 0) AS debits, COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount_ngn ELSE 0 END), 0) AS credits FROM contact_ledger WHERE user_id = ?").get(u.id);
  return { org: { id: u.id, email: u.email, business_name: u.business_name }, totals, rows };
});

app.post('/platform/impersonate', { preHandler: [requireAuth, platformOnly] }, async (req, reply) => {
  const { user_id } = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE id = ? AND COALESCE(is_guest,0) = 0').get(user_id);
  if (!u) return reply.code(404).send({ error: 'Organization not found' });
  audit(req.user.id, 'impersonate', u.id, `Signed in as ${u.business_name || u.email}`);
  const token = jwt.sign({ id: u.id, email: u.email, name: u.name, guest: !!u.is_guest, imp_by: req.user.id }, JWT_SECRET, { expiresIn: '2h' });
  return { token };
});

app.post('/platform/orgs/:id/password', { preHandler: [requireAuth, platformOnly] }, async (req, reply) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) return reply.code(404).send({ error: 'Organization not found' });
  const { new_password } = req.body || {};
  if (!new_password || String(new_password).length < 8) return reply.code(400).send({ error: 'new_password must be at least 8 characters' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(String(new_password), 10), u.id);
  audit(req.user.id, 'reset_password', u.id, `Password reset for ${u.business_name || u.email}`);
  return { ok: true };
});

app.put('/platform/orgs/:id/features', { preHandler: [requireAuth, platformOnly] }, async (req, reply) => {
  const u = db.prepare('SELECT id FROM users WHERE id = ?').get(req.params.id);
  if (!u) return reply.code(404).send({ error: 'Organization not found' });
  const features = req.body?.features;
  if (!features || typeof features !== 'object') return reply.code(400).send({ error: 'features object is required' });
  db.prepare("INSERT INTO org_settings (user_id, key, value) VALUES (?, 'features', ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value")
    .run(u.id, JSON.stringify(features));
  audit(req.user.id, 'update_features', u.id, JSON.stringify(features));
  return { features };
});

app.get('/platform/audit', { preHandler: [requireAuth, platformOnly] }, async (req) => {
  const rows = db.prepare(`SELECT a.*, u.email AS admin_email FROM platform_audit a JOIN users u ON u.id = a.admin_id
    ORDER BY a.id DESC LIMIT 50`).all();
  return { rows };
});

// ---- demo links live in the platform console; orgs cannot create them ----
app.get('/platform/demo-links', { preHandler: [requireAuth, platformOnly] }, async (req) => {
  const rows = db.prepare(`SELECT d.*, u.email, u.business_name FROM demo_links d JOIN users u ON u.id = d.user_id ORDER BY d.id DESC`).all();
  return { links: rows };
});

app.post('/platform/demo-links', { preHandler: [requireAuth, platformOnly] }, async (req, reply) => {
  const { user_id, label } = req.body || {};
  const u = db.prepare('SELECT id, email FROM users WHERE id = ? AND COALESCE(platform_only,0) = 0 AND COALESCE(is_guest,0) = 0').get(user_id);
  if (!u) return reply.code(404).send({ error: 'Organization not found' });
  const token = `${randomUUID().slice(0, 8)}-${randomUUID().slice(0, 8)}`;
  const info = db.prepare('INSERT INTO demo_links (user_id, token, label) VALUES (?, ?, ?)').run(u.id, token, label || null);
  audit(req.user.id, 'create_demo_link', u.id, label || `demo link for ${u.email}`);
  return { link: db.prepare('SELECT * FROM demo_links WHERE id = ?').get(info.lastInsertRowid), url: `/demo.html?token=${token}` };
});

app.post('/platform/demo-links/:id/revoke', { preHandler: [requireAuth, platformOnly] }, async (req, reply) => {
  const existing = db.prepare('SELECT * FROM demo_links WHERE id = ?').get(req.params.id);
  if (!existing) return reply.code(404).send({ error: 'Link not found' });
  db.prepare("UPDATE demo_links SET active = 0, revoked_at = datetime('now') WHERE id = ?").run(req.params.id);
  audit(req.user.id, 'revoke_demo_link', existing.user_id, existing.label || existing.token);
  return { ok: true };
});

// ---- super admin returns from an impersonated org session back to the platform ----
app.post('/platform/exit', { preHandler: requireAuth }, async (req, reply) => {
  const impBy = req.user.imp_by;
  if (!impBy) return reply.code(400).send({ error: 'Not an impersonated session' });
  const admin = db.prepare('SELECT * FROM users WHERE id = ? AND is_platform = 1').get(impBy);
  if (!admin) return reply.code(403).send({ error: 'Platform admin no longer valid' });
  audit(admin.id, 'exit_impersonation', req.user.id, `Returned to platform from ${req.user.email}`);
  const token = jwt.sign({ id: admin.id, email: admin.email, name: admin.name, guest: !!admin.is_guest, platform: 1, platform_only: !!admin.platform_only }, JWT_SECRET, { expiresIn: '7d' });
  return { token };
});

startDigestScheduler();

// bring existing balances into the ledger (one-time, idempotent)
try {
  const n = ledgerBackfill();
  if (n > 0) console.log(`Ledger backfill: ${n} contact(s) given an opening-balance entry`);
} catch (e) { console.error('Ledger backfill failed', e.message); }

const PORT = process.env.PORT || 4200;
app.listen({ port: PORT, host: '0.0.0.0' }).then(() => {
  console.log(`Zoria Access CRM API running on http://localhost:${PORT}`);
});
