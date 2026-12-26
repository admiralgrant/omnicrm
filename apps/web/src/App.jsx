import React, { useEffect, useState } from 'react';
import Icon from './Icon.jsx';

const API = '/api';
const tokenKey = 'omnicrm_token';
// new Zoria Access CRM brand mark (used everywhere the old "O" used to sit)
const BrandMark = ({ className }) => (
  <img className={className || 'logo-mark-img'} src="/brand/zoria-mark.png" alt="Zoria Access CRM" />
);
// org logo URL carrying the token so <img> tags can fetch it without an Authorization header
const orgLogoSrc = (url) => {
  if (!url) return null;
  const t = localStorage.getItem(tokenKey);
  return `${API}${url}${url.includes('?') ? '&' : '?'}auth=${t || ''}`;
};
const FEATURE_KEYS = ['customers', 'inbox', 'invoices', 'followups', 'feedback', 'reports', 'ads', 'hr', 'pipeline', 'orders', 'chat', 'wallet', 'expenses', 'production', 'books'];
// A demo-link tab must always boot clean: never carry an old session into guest mode.
if (typeof window !== 'undefined' && sessionStorage.getItem('omnicrm_demo') && localStorage.getItem(tokenKey)) {
  localStorage.removeItem(tokenKey);
}

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body) headers['Content-Type'] = 'application/json';
  const token = localStorage.getItem(tokenKey);
  if (token) headers.Authorization = `Bearer ${token}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(API + path, { ...options, headers, signal: ctrl.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  } finally {
    clearTimeout(timer);
  }
}

const jwtPayload = () => {
  const t = localStorage.getItem(tokenKey);
  if (!t) return null;
  try { return JSON.parse(atob(t.split('.')[1])); } catch { return null; }
};
const meJwt = () => !!jwtPayload()?.staff_id;

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem(tokenKey));
  const [authMode, setAuthMode] = useState('landing'); // landing | login | register
  const [view, setView] = useState('dashboard');
  const [dept, setDept] = useState('sales');
  const [dash, setDash] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [followups, setFollowups] = useState([]);
  const [threads, setThreads] = useState([]);
  const [expenseData, setExpenseData] = useState({ expenses: [], categories: [], see_all: false });
  const [expenseForm, setExpenseForm] = useState(null);
  const [expenseMonth, setExpenseMonth] = useState(new Date().toISOString().slice(0, 7));
  const [expenseFrom, setExpenseFrom] = useState('');
  const [expenseTo, setExpenseTo] = useState('');
  const [expenseReport, setExpenseReport] = useState(null);
  const [booksTab, setBooksTab] = useState('cashbook'); // cashbook | banksync | statements
  const [booksData, setBooksData] = useState(null); // {transactions, total_in, total_out, categories}
  const [allBooksTx, setAllBooksTx] = useState([]); // full list for the match picker
  const [booksMonth, setBooksMonth] = useState(new Date().toISOString().slice(0, 7));
  const [booksForm, setBooksForm] = useState(null); // {date, type, amount, category, description, party, account}
  const [booksSnapshot, setBooksSnapshot] = useState(null);
  const [bankImports, setBankImports] = useState(null); // {imports}
  const [bankStatus, setBankStatus] = useState('unmatched'); // unmatched | matched | ignored | all
  const [bankCsvText, setBankCsvText] = useState('');
  const [bankImportMsg, setBankImportMsg] = useState(null); // {imported, matched, unmatched, skipped, suggestions}
  const [matchFor, setMatchFor] = useState(null); // {id, txs}
  const [stmtKind, setStmtKind] = useState('pl'); // pl | cashflow | receivables | payables | stock
  const [stmtFrom, setStmtFrom] = useState('');
  const [stmtTo, setStmtTo] = useState('');
  const [booksStmt, setBooksStmt] = useState(null);
  const [custStmtId, setCustStmtId] = useState('');
  const [custStmt, setCustStmt] = useState(null);
  const [inboxChannels, setInboxChannels] = useState([]);
  const [inboxChannel, setInboxChannel] = useState(() => {
    try { return jwtPayload()?.id === 1 ? 'zuri' : 'whatsapp'; } catch { return 'whatsapp'; }
  });
  const [invPays, setInvPays] = useState(null); // {payments, paid_ngn, total, remaining, status}
  const [payForm, setPayForm] = useState(null); // {amount_ngn, note, proof: File}
  const [zuriOpen, setZuriOpen] = useState(false);
  const [zuriOrg, setZuriOrg] = useState([]); // [{who: 'me'|'zuri', text}]
  const [logForm, setLogForm] = useState(null); // {type, note, followup_date, followup_time}
  const [prodData, setProdData] = useState(null); // production module: {production, raw_materials, enabled}
  const [prodRunForm, setProdRunForm] = useState(null); // {product_id, qty, note}
  const [recipeFor, setRecipeFor] = useState(null); // product id with recipe editor open
  const [recipeRows, setRecipeRows] = useState([]); // [{component_id, qty}]
  const refreshProd = async () => { try { setProdData(await api('/production')); } catch { setProdData(null); } };
  const [leadSummary, setLeadSummary] = useState(null); // {hot, warm, cold, top}
  const [forecast, setForecast] = useState(null); // {open_pipeline, won_value, forecast, conversion_pct}
  const [quickSaleOpen, setQuickSaleOpen] = useState(false);
  const [quickListening, setQuickListening] = useState(false);
  const [qsForm, setQsForm] = useState({ name: '', phone: '', product_id: '', qty: 1 });
  const [alerts, setAlerts] = useState([]); // low-stock alerts
  const [adsData, setAdsData] = useState(null);
  const [adsForm, setAdsForm] = useState(null); // {name, objective, budget_ngn}
  const [bcTab, setBcTab] = useState('templates'); // templates | queue
  const [bcTemplates, setBcTemplates] = useState([]);
  const [bcForm, setBcForm] = useState(null); // {name, body}
  const [bcSendForm, setBcSendForm] = useState(null); // {template_id, audience, segment_tag}
  const [broadcasts, setBroadcasts] = useState([]);
  const [timelineFor, setTimelineFor] = useState(null); // {contact, rows} conversation panel in pipeline
  const [dayReport, setDayReport] = useState(null); // {summary, note, empty}
  const [periodReport, setPeriodReport] = useState(null); // {period, key, summary}
  const [savedReports, setSavedReports] = useState([]);
  const [teamActivity, setTeamActivity] = useState(null); // {date, rows}
  const [teamReport, setTeamReport] = useState(null); // {summary}
  const [zuriFeed, setZuriFeed] = useState(null); // inbound admin: Zuri chats + escalations across orgs
  const [zuriFeedOpen, setZuriFeedOpen] = useState(false);
  const [zuriTicketId, setZuriTicketId] = useState(null); // escalation ticket open in the Zuri inbox pane
  const [zuriReply, setZuriReply] = useState('');
  const refreshAlerts = async () => { try { setAlerts((await api('/low-stock-alerts')).alerts || []); } catch { setAlerts([]); } };
  const [interactions, setInteractions] = useState([]); // contact activity log
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [pwaDone, setPwaDone] = useState(() => localStorage.getItem('omnicrm_pwa_done') === '1');
  const [profileCheckDismissed, setProfileCheckDismissed] = useState(() => localStorage.getItem('omnicrm_profile_check_done') === '1');
  const [guidesTick, setGuidesTick] = useState(0);
  const [invFilter, setInvFilter] = useState('all'); // all | draft | sent | partial | paid | overdue
  const [onboardDone, setOnboardDone] = useState(() => localStorage.getItem('omnicrm_onboard_done') === '1');
  const [staffOnboardDone, setStaffOnboardDone] = useState(() => localStorage.getItem('omnicrm_staff_onboard_done') === '1');
  const [tierData, setTierData] = useState(null);
  const [orgProfile, setOrgProfile] = useState(null);
  const [logoPicked, setLogoPicked] = useState(null); // pending logo file for guided preview
  const [staffAdd, setStaffAdd] = useState(null); // quick add-staff form on Account
  const [activeContact, setActiveContact] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [draft, setDraft] = useState('');
  const [composer, setComposer] = useState('');
  const [products, setProducts] = useState([]);
  const [stockValue, setStockValue] = useState(0);
  const [rawValue, setRawValue] = useState(0);
  const [sellValue, setSellValue] = useState(0);
  const [lowCount, setLowCount] = useState(0);
  const [tickets, setTickets] = useState([]);
  const [ticketCounts, setTicketCounts] = useState({ open: 0, pending: 0, closed: 0 });
  const [invoices, setInvoices] = useState([]);
  const [invCounts, setInvCounts] = useState({});
  const [receivables, setReceivables] = useState(0);
  const [invView, setInvView] = useState('list'); // list | new | detail
  const [activeInv, setActiveInv] = useState(null);
  const [invItems, setInvItems] = useState([]);
  const [newInv, setNewInv] = useState(null);
  const [payLink, setPayLink] = useState('');
  const [fx, setFx] = useState(null);
  const [prodView, setProdView] = useState('list'); // list | form
  const [prodForm, setProdForm] = useState(null);
  const [invTypeFilter, setInvTypeFilter] = useState('all'); // all | finished | raw_material
  const [custView, setCustView] = useState('list'); // list | form
  const [custForm, setCustForm] = useState(null);
  const [custLedger, setCustLedger] = useState(null); // {contact, balance, ledger_total, entries}
  const [inbound, setInbound] = useState(null); // owner's inbound desk: {signups, pending_sync, synced_count}
  const [tktView, setTktView] = useState('list'); // list | form
  const [tktForm, setTktForm] = useState(null);
  const [feedback, setFeedback] = useState([]);
  const [fbForm, setFbForm] = useState({ contact_id: '', body: '' });
  const [fbOpen, setFbOpen] = useState(false);
  const [pipeline, setPipeline] = useState(null);
  const [pipeStage, setPipeStage] = useState('lead');
  const [report, setReport] = useState(null);
  const [reportPeriod, setReportPeriod] = useState('daily');
  const [reportLoading, setReportLoading] = useState(false);
  const [deptReport, setDeptReport] = useState(null); // {scope, sections}
  const [account, setAccount] = useState(null);
  const [me, setMe] = useState(() => {
    const t = localStorage.getItem(tokenKey);
    if (!t) return null;
    try { return JSON.parse(atob(t.split('.')[1])); } catch { return null; }
  }); // {name, dept, staff}, department-scoped login
  const [orgFeats, setOrgFeats] = useState(null);
  const [hr, setHr] = useState(null);
  const [hrTab, setHrTab] = useState('staff');
  const [hrForm, setHrForm] = useState(null); // add/edit staff
  const [advForm, setAdvForm] = useState(null);
  const [leaveForm, setLeaveForm] = useState(null);
  const [payrollRuns, setPayrollRuns] = useState([]);
  const [activeRun, setActiveRun] = useState(null);
  const [attendance, setAttendance] = useState([]);
  const [portal, setPortal] = useState(null);
  const [remit, setRemit] = useState(null);
  const [shifts, setShifts] = useState([]);
  const [portalShifts, setPortalShifts] = useState([]);
  const [commissions, setCommissions] = useState([]);
  const [orders, setOrders] = useState([]);
  const [notifs, setNotifs] = useState([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [orderForm, setOrderForm] = useState(null);
  const [myContacts, setMyContacts] = useState([]);
  const [mailThreads, setMailThreads] = useState([]);
  const [mailThread, setMailThread] = useState(null);
  const [stockPosts, setStockPosts] = useState([]);
  const [receipts, setReceipts] = useState([]);
  const [mentionStaff, setMentionStaff] = useState([]);
  const [mentionGroups] = useState(['sales', 'support', 'inventory', 'hr', 'account']);
  const [mailDraft, setMailDraft] = useState('');
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionedIds, setMentionedIds] = useState([]);
  const [mentionedGroups, setMentionedGroups] = useState([]);
  const [receiptForm, setReceiptForm] = useState(null);
  const [chatConvs, setChatConvs] = useState([]);
  const [chatStaff, setChatStaff] = useState([]);
  const [activeConv, setActiveConv] = useState(null);
  const [chatDraft, setChatDraft] = useState('');
  const [chatMentionOpen, setChatMentionOpen] = useState(false);
  const [chatMentioned, setChatMentioned] = useState([]);
  const [chatGroups, setChatGroups] = useState([]);
  const [dmPickerOpen, setDmPickerOpen] = useState(false);
  const [channelPickerOpen, setChannelPickerOpen] = useState(false);
  const [newChannelOpen, setNewChannelOpen] = useState(false);
  const [invEdit, setInvEdit] = useState(null); // draft invoice edit state
  const [moreOpen, setMoreOpen] = useState(false); // mobile overflow menu
  const [loading, setLoading] = useState(true);
  const [invTab, setInvTab] = useState('stock'); // inventory tabs: stock | movements | digest
  const [movements, setMovements] = useState([]);
  const [digest, setDigest] = useState(null);
  const [digestPeriod, setDigestPeriod] = useState('daily');
  const [stockInForm, setStockInForm] = useState(null); // { product_id, qty, note }
  const [drawerOpen, setDrawerOpen] = useState(false); // mobile hamburger drawer
  const [invUpdOpen, setInvUpdOpen] = useState(false); // inventory updates panel
  const [invUpdates, setInvUpdates] = useState([]);
  const [chatUnread, setChatUnread] = useState({}); // conv_id -> unseen count
  const [platformOrgs, setPlatformOrgs] = useState([]);
  const [walletData, setWalletData] = useState(null);
  const [theme, setTheme] = useState(() => localStorage.getItem('omnicrm_theme') || 'light');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('omnicrm_theme', theme);
  }, [theme]);

  // keep the dashboard fresh: refetch its data every time the user lands on it,
  // so contact/invoice/order changes made in other sections show up immediately
  useEffect(() => {
    if (view !== 'dashboard' || !token) return;
    (async () => {
      try {
        const [d, iv, o] = await Promise.all([
          api('/dashboard'), api('/invoices'), api('/orders').catch(() => null),
        ]);
        setDash(d.kpis);
        setInvoices(iv.invoices); setInvCounts(iv.counts); setReceivables(iv.receivables);
        if (o) setOrders(o.rows || []);
      } catch { /* dashboard refresh is best-effort */ }
    })();
  }, [view, token]);
  const [chatWatermarks, setChatWatermarks] = useState(() => {
    try { return JSON.parse(localStorage.getItem('omnicrm_chat_seen') || '{}'); } catch { return {}; }
  });

  useEffect(() => {
    if (!token) { setLoading(false); return; }
    (async () => {
      try {
        const [d, c, f, t, p, tk, iv, fb, pl, ac, ex, ch] = await Promise.all([
          api('/dashboard'), api('/contacts'), api('/ai/followups'), api('/inbox'),
          api('/products'), api('/tickets'), api('/invoices'),
          api('/feedback'), api('/pipeline'), api('/account'),
          api('/expenses'), api('/inbox/channels'),
        ]);
        // fx rates load on their own so a slow external rate fetch can never freeze login
        api('/fx').then(setFx).catch(() => setFx(null));
        setDash(d.kpis); setContacts(c.contacts); setFollowups(f.followups); setThreads(t.threads);
        setProducts(p.products); setStockValue(p.stock_value); setLowCount(p.low_count); setRawValue(p.raw_value); setSellValue(p.sell_value);
        setTickets(tk.tickets); setTicketCounts(tk.counts);
        setInvoices(iv.invoices); setInvCounts(iv.counts); setReceivables(iv.receivables);
        setFeedback(fb.feedback); setPipeline(pl); setAccount(ac);
        if (jwtPayload()?.id === 1) api('/inbound/signups').then(setInbound).catch(() => {}); // owner = inbound admin
        setExpenseData(ex); setInboxChannels(ch.channels || []);
        if (ex.see_all) setExpenseReport(await api(`/expenses/report?month=${new Date().toISOString().slice(0, 7)}`));
        try { setBooksData(await api(`/books/transactions?month=${new Date().toISOString().slice(0, 7)}`)); } catch { /* not on this tier */ }
        try { setAllBooksTx((await api('/books/transactions')).transactions || []); } catch { /* n/a */ }
        try { setBooksSnapshot(await api('/books/snapshot')); } catch { /* n/a */ }
        try { setBankImports(await api('/books/bank-imports?status=unmatched')); } catch { /* n/a */ }
        try { setTierData(await api('/org/tier')); } catch { /* staff-safe */ }
        try { setOrgProfile((await api('/org/profile')).profile); } catch { /* staff-safe */ }
        try { setOrgFeats((await api('/org/features')).features); } catch { /* staff-safe */ }
        try { setHr(await api('/hr-dashboard')); } catch { /* non-HR staff */ }
        try { setPayrollRuns((await api('/payroll/runs')).runs); } catch { /* non-HR */ }
        try { setAttendance((await api('/attendance')).attendance); } catch { /* non-HR */ }
        try { setRemit(await api('/remittances')); } catch { /* non-HR */ }
        try { setShifts((await api('/shifts')).shifts); } catch { /* non-HR */ }
        try { setCommissions((await api('/commissions')).rows); } catch { /* n/a */ }
        try { setOrders((await api('/orders')).rows); } catch { /* n/a */ }
        try { setNotifs((await api('/notifications')).rows); } catch { /* n/a */ }
        try { setMyContacts((await api('/me/contacts')).rows); } catch { /* n/a */ }
        try { setMailThreads((await api('/mail/threads')).threads); } catch { /* n/a */ }
        try { setStockPosts((await api('/stock')).posts); } catch { /* n/a */ }
        try { setReceipts((await api('/receipts')).rows); } catch { /* n/a */ }
        try { setMentionStaff((await api('/staff/mentions')).staff); } catch { /* n/a */ }
        const chat = await api('/chat/ensure-general');
        setChatConvs(chat.conversations);
        setChatStaff((await api('/chat/conversations')).staff);
        if (meJwt()) { try { setPortal(await api('/me/portal')); setPortalShifts((await api('/me/shifts')).shifts); } catch { /* n/a */ } }
      } catch (e) {
        console.error(e);
        localStorage.removeItem(tokenKey);
        setToken(null);
      } finally {
        setLoading(false);
      }
    })();
  }, [token]);

  // real-time chat: poll unread counts every 8s; refresh the open conversation when new messages land
  useEffect(() => {
    if (!token) return;
    let alive = true;
    const poll = async () => {
      try {
        const q = '?watermarks=' + encodeURIComponent(JSON.stringify(chatWatermarksRef.current));
        const r = await api('/chat/unread' + q);
        if (!alive) return;
        const unread = {};
        for (const row of r.rows) if (row.unseen > 0) unread[row.conversation_id] = row.unseen;
        setChatUnread(unread);
        // refresh the open conversation if it has new messages
        if (activeConvRef.current?.conversation?.id) {
          const convId = activeConvRef.current.conversation.id;
          const wm = chatWatermarksRef.current[convId] || 0;
          const row = r.rows.find((x) => x.conversation_id === convId);
          if (row && row.last_message_id > wm) {
            const fresh = await api(`/chat/conversations/${convId}`);
            if (alive) setActiveConv(fresh);
            const seen = { ...chatWatermarksRef.current, [convId]: row.last_message_id };
            chatWatermarksRef.current = seen;
            setChatWatermarks(seen);
            localStorage.setItem('omnicrm_chat_seen', JSON.stringify(seen));
          }
        }
      } catch { /* server hiccup */ }
    };
    const iv = setInterval(poll, 8000);
    poll();
    return () => { alive = false; clearInterval(iv); };
  }, [token]);

  // real-time inbox: refresh threads + channel unread counts while the inbox is open
  const inboxViewRef = React.useRef(view);
  inboxViewRef.current = view;
  const activeContactRef = React.useRef(activeContact);
  activeContactRef.current = activeContact;
  const inboxChannelRef = React.useRef(inboxChannel);
  inboxChannelRef.current = inboxChannel;
  useEffect(() => {
    if (!token) return;
    let alive = true;
    const poll = async () => {
      if (inboxViewRef.current !== 'inbox') return;
      try {
        await refreshInbox();
        if (activeContactRef.current) {
          const q = inboxChannelRef.current !== 'whatsapp' ? `&channel=${inboxChannelRef.current}` : '';
          const m = await api(`/messages?contact_id=${activeContactRef.current.contact_id}${q}`);
          if (alive) setMsgs(m.messages);
        }
      } catch { /* offline */ }
    };
    const iv = setInterval(poll, 6000);
    return () => { alive = false; clearInterval(iv); };
  }, [token]);

  const chatWatermarksRef = React.useRef(chatWatermarks);
  chatWatermarksRef.current = chatWatermarks;
  const activeConvRef = React.useRef(activeConv);
  activeConvRef.current = activeConv;
  const totalChatUnread = Object.values(chatUnread).reduce((s, n) => s + n, 0);

  const markConvSeen = async (convId, lastMessageId) => {
    const seen = { ...chatWatermarks, [convId]: lastMessageId };
    setChatWatermarks(seen);
    localStorage.setItem('omnicrm_chat_seen', JSON.stringify(seen));
    setChatUnread((u) => { const n = { ...u }; delete n[convId]; return n; });
  };

  useEffect(() => {
    if (token && view === 'wallet') {
      (async () => { try { setWalletData(await api('/wallet')); } catch { /* n/a */ } })();
    }
    if (token && view === 'production') {
      (async () => { try { setProdData(await api('/production')); } catch { setProdData(null); } })();
    }
    if (token && view === 'customers') {
      (async () => { try { setLeadSummary(await api('/leads/summary')); } catch { setLeadSummary(null); } })();
    }
    if (token && view === 'dashboard') {
      (async () => { try { setForecast(await api('/reports/forecast')); } catch { setForecast(null); } })();
    }
    if (token && (view === 'inventory' || view === 'dashboard')) {
      (async () => { try { setAlerts((await api('/low-stock-alerts')).alerts || []); } catch { setAlerts([]); } })();
    }
    if (token && view === 'ads') {
      (async () => { try { setAdsData(await api('/ads')); } catch { setAdsData(null); } })();
    }
    if (token && view === 'followups') {
      (async () => {
        try { setBcTemplates((await api('/broadcast-templates')).templates || []); } catch { setBcTemplates([]); }
        try { setBroadcasts((await api('/broadcasts')).broadcasts || []); } catch { setBroadcasts([]); }
      })();
    }
    if (token && view === 'dashboard' && jwtPayload()?.id === 1) {
      (async () => { try { setZuriFeed((await api('/inbound/zuri-feed')).rows || []); } catch { setZuriFeed(null); } })();
    }
    if (token && view === 'reports') {
      (async () => {
        try { setSavedReports((await api('/reports/ai-reports')).reports || []); } catch { setSavedReports([]); }
        try { setTeamActivity(await api('/reports/team-activity')); } catch { setTeamActivity(null); }
      })();
    }
  }, [view, token]);

  const login = async (email, password) => {
    if (sessionStorage.getItem('omnicrm_demo') && email !== 'guest@zoriaaccess.com') {
      throw new Error('This demo link is guest-only. Sign in with guest@zoriaaccess.com / guest-demo, or open the app without the demo link to sign in as an admin.');
    }
    const d = await api('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    localStorage.setItem(tokenKey, d.token);
    setAuthMode('landing');
    setView('dashboard');
    setMe(d.user);
    setToken(d.token);
  };
  const register = async (email, password, name, business_name, address, phone, account_number, bank_name, logo_data_url) => {
    const d = await api('/auth/register', { method: 'POST', body: JSON.stringify({ email, password, name, business_name, address, phone, account_number, bank_name, logo_data_url }) });
    return d;
  };
  const logout = () => { localStorage.removeItem(tokenKey); setToken(null); setAuthMode('landing'); setDash(null); setContacts([]); };

  const fmt = (n) => '₦' + Number(n).toLocaleString();
  const CURS = { NGN: '₦', USD: '$', EUR: '€', GBP: '£' };
  const fmtCur = (n, cur) => (CURS[cur || 'NGN'] || '₦') + Number(n).toLocaleString(undefined, cur && cur !== 'NGN' ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {});
  // preview conversion: naira prices become the chosen currency before saving (server does the same)
  const convPreview = (n, cur) => {
    if (!cur || cur === 'NGN') return Math.round(n);
    const rate = fx?.rates?.[cur];
    return rate ? Math.round((n / rate) * 100) / 100 : n;
  };

  const FRONT_ACCESS = {
    sales: ['dashboard', 'sales', 'customers', 'inbox', 'invoices', 'orders', 'mail', 'followups', 'feedback', 'reports', 'pipeline'],
    support: ['dashboard', 'support', 'inbox', 'mail', 'feedback', 'reports'],
    inventory: ['dashboard', 'inventory', 'product', 'mail', 'reports'],
    hr: ['dashboard', 'hr', 'mail', 'reports', 'books'],
    account: ['dashboard', 'invoices', 'orders', 'mail', 'reports', 'wallet', 'expenses', 'books'],
  };
  const greeting = () => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  };
  const allowed = (section) => {
    if (section === 'portal') return !!(me?.staff_id || me?.staff);
    if (orgFeats && orgFeats[section] === false) return false;
    if (!me || !me.dept) return true;
    return (FRONT_ACCESS[me.dept] || []).includes(section);
  };
  const isGuest = !!me?.guest; // read-only demo session, hide admin/mutating controls
  const opsMode = !me?.dept || me?.dept === 'account' || me?.dept === 'hr'; // can approve orders & post payments

  if (loading) return <div className="center">Loading…</div>;

  if (token && jwtPayload()?.platform_only) return <SuperAdminApp />;

  if (!token) {
    if (authMode === 'landing') return <Landing onLogin={() => setAuthMode('login')} onStart={() => setAuthMode('register')} theme={theme} onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')} />;
    return (
      <Login
        mode={authMode}
        onSwitch={(m) => setAuthMode(m)}
        onBack={() => setAuthMode('landing')}
        onLogin={login}
        onRegister={register}
      />
    );
  }

  const refreshInbox = async () => {
    try {
      const [t, ch] = await Promise.all([api('/inbox'), api('/inbox/channels')]);
      setThreads(t.threads); setInboxChannels(ch.channels || []);
    } catch { /* offline */ }
  };
  const openThread = async (t) => {
    setActiveContact(t);
    setDraft('');
    const q = inboxChannel !== 'whatsapp' ? `&channel=${inboxChannel}` : '';
    const d = await api(`/messages?contact_id=${t.contact_id}${q}`);
    setMsgs(d.messages);
    try {
      await api(`/messages/contact/${t.contact_id}/read`, { method: 'POST', body: '{}' });
      refreshInbox();
    } catch { /* guest */ }
  };
  const getDraft = async () => {
    const d = await api(`/ai/draft?contact_id=${activeContact.contact_id}`);
    setDraft(d.draft);
  };
  const sendMsg = async () => {
    const body = (draft || composer).trim();
    if (!body) return;
    const ch = activeContact?.source === 'zuri' ? 'web' : inboxChannel;
    await api('/messages', { method: 'POST', body: JSON.stringify({ contact_id: activeContact.contact_id, body, channel: ch }) });
    setDraft(''); setComposer('');
    const [m, t] = await Promise.all([
      api(`/messages?contact_id=${activeContact.contact_id}${inboxChannel !== 'whatsapp' ? `&channel=${inboxChannel}` : ''}`),
      api('/inbox'),
    ]);
    setMsgs(m.messages); setThreads(t.threads);
  };
  const backToThreads = () => { setActiveContact(null); setMsgs([]); setDraft(''); };

  const openInvoice = async (i) => {
    const d = await api(`/invoices/${i.id}`);
    setActiveInv(d.invoice); setInvItems(d.items); setPayLink(d.pay_link || ''); setInvView('detail');
    api(`/invoices/${i.id}/payments`).then(setInvPays).catch(() => setInvPays(null));
  };
  const sendInvoice = async () => {
    await api(`/invoices/${activeInv.id}/send`, { method: 'POST' });
    const d = await api('/invoices');
    setInvoices(d.invoices); setInvCounts(d.counts); setReceivables(d.receivables);
    setActiveInv({ ...activeInv, status: 'sent' });
  };
  const payInvoice = async () => {
    await api(`/invoices/${activeInv.id}/paid`, { method: 'POST' });
    const d = await api('/invoices');
    setInvoices(d.invoices); setInvCounts(d.counts); setReceivables(d.receivables);
    setActiveInv({ ...activeInv, status: 'paid' });
  };
  const newInvoice = () => {
    setInvView('new');
    setNewInv({ contact_id: '', due_date: '', currency: 'NGN', apply_vat: true, items: [{ description: '', qty: 1, unit_price: '' }] });
    api('/fx').then(setFx).catch(() => {});
  };
  const shareWhatsApp = () => {
    const intl = String(activeInv.phone || '').replace(/^0/, '234');
    const link = `${location.origin}${payLink}`;
    const lines = invItems.map((it) => `• ${it.description} × ${it.qty}, ${fmtCur(it.amount, activeInv.currency)}`).join('\n');
    const equiv = activeInv.currency !== 'NGN' ? `\n(≈ ${fmt(activeInv.ngn_total)})` : '';
    const msg = `Hello, here is your invoice ${activeInv.number} from Bescon Paints.\n\n${lines}\n\nTotal: ${fmtCur(activeInv.total, activeInv.currency)} (incl. 7.5% VAT)${equiv}\nDue: ${activeInv.due_date}\n\nPay securely online here:\n${link}`;
    window.open(`https://wa.me/${intl}?text=${encodeURIComponent(msg)}`, '_blank');
  };
  const copyPayLink = () => {
    const link = `${location.origin}${payLink}`;
    navigator.clipboard.writeText(link);
    alert(`Pay link copied:\n${link}`);
  };
  const downloadPdf = async () => {
    const res = await fetch(`${API}/invoices/${activeInv.id}/pdf`, { headers: { Authorization: `Bearer ${localStorage.getItem(tokenKey)}` } });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeInv.number}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };
  const downloadCsv = async (path) => {
    const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${localStorage.getItem(tokenKey)}` } });
    if (!res.ok) { alert('Could not download. Try again.'); return; }
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = path.split('/').pop();
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const emailInvoice = () => {
    const link = `${location.origin}${payLink}`;
    const lines = invItems.map((it) => `• ${it.description} × ${it.qty}, ${fmtCur(it.amount, activeInv.currency)}`).join('\n');
    const equiv = activeInv.currency !== 'NGN' ? `\n(≈ ${fmt(activeInv.ngn_total)})` : '';
    const subject = `Invoice ${activeInv.number} from ${activeInv.company || 'us'}`;
    const body = `Hello,\n\nPlease find invoice ${activeInv.number} below.\n\n${lines}\n\nSubtotal: ${fmtCur(activeInv.subtotal, activeInv.currency)}\nVAT (7.5%): ${fmtCur(activeInv.tax, activeInv.currency)}\nTotal due: ${fmtCur(activeInv.total, activeInv.currency)}${equiv}\nDue: ${activeInv.due_date}\n\nPay securely online:\n${link}`;
    window.location.href = `mailto:${activeInv.email || ''}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };
  const saveInvoice = async () => {
    if (!newInv.contact_id) { alert('Select a customer first.'); return; }
    if (newInv.items.length === 0 || newInv.items.some((it) => !it.description || !(Number(it.qty) > 0) || Number(it.unit_price) < 0)) {
      alert('Add at least one item with a description, quantity and unit price.'); return;
    }
    try {
      await api('/invoices', { method: 'POST', body: JSON.stringify({ ...newInv, apply_vat: newInv.apply_vat !== false }) });
      const d = await api('/invoices');
      setInvoices(d.invoices); setInvCounts(d.counts); setReceivables(d.receivables);
      setNewInv(null); setInvView('list');
    } catch (e) { alert(e.message || 'Could not save the invoice'); }
  };
  const refreshProducts = async () => {
    const p = await api('/products');
    setProducts(p.products); setStockValue(p.stock_value); setLowCount(p.low_count); setRawValue(p.raw_value); setSellValue(p.sell_value);
  };
  const openNewProduct = (type = 'finished') => {
    setProdForm({ id: null, name: '', sku: '', category: type === 'raw_material' ? 'Raw material' : 'Emulsion', stock: 0, low_stock_at: 5, unit_cost: 0, unit_price: 0, type, unit_of_measure: type === 'raw_material' ? 'liter' : 'piece' });
    setProdView('form');
  };
  const openEditProduct = (p) => {
    setProdForm({ id: p.id, name: p.name, sku: p.sku || '', category: p.category, stock: p.stock, low_stock_at: p.low_stock_at, unit_cost: p.unit_cost, unit_price: p.unit_price, type: p.type || 'finished', unit_of_measure: p.unit_of_measure || '' });
    setProdView('form');
  };
  const saveProduct = async () => {
    const { id, ...fields } = prodForm;
    const body = JSON.stringify(fields);
    if (id) await api(`/products/${id}`, { method: 'PUT', body });
    else await api('/products', { method: 'POST', body });
    await refreshProducts();
    setProdView('list'); setProdForm(null);
  };
  const deleteProduct = async () => {
    if (!window.confirm(`Delete ${prodForm.name} from the catalog?`)) return;
    await api(`/products/${prodForm.id}`, { method: 'DELETE' });
    await refreshProducts();
    setProdView('list'); setProdForm(null);
  };
  const refreshContacts = async () => {
    const c = await api('/contacts');
    setContacts(c.contacts);
  };
  const refreshAccount = async () => { try { setAccount(await api('/account')); } catch { /* n/a */ } };
  const openNewCustomer = () => {
    setCustForm({ id: null, name: '', company: '', phone: '', email: '', tags: 'lead', status: 'lead', deal_value_ngn: 0, debt_ngn: 0, debt_note: '', staff_id: null });
    setCustView('form');
  };
  const openEditCustomer = (c) => {
    setCustForm({ id: c.id, name: c.name, company: c.company || '', phone: c.phone || '', email: c.email || '', tags: c.tags || '', status: c.status || 'lead', deal_value_ngn: c.deal_value_ngn || 0, debt_ngn: c.debt_ngn || 0, debt_note: '', staff_id: c.staff_id || null });
    setCustView('form');
  };
  const openLedger = async (c) => {
    try {
      const d = await api(`/contacts/${c.id}/ledger`);
      setCustLedger({ ...d, contact: c });
      const ia = await api(`/contacts/${c.id}/interactions`);
      setInteractions(ia.interactions || []);
    } catch (e) { alert(e.message); }
  };
  const sendZuri = async (text) => {
    if (!text || !text.trim()) return;
    setZuriOrg((z) => [...z, { who: 'me', text }]);
    try {
      const d = await api('/zuri/org/chat', { method: 'POST', body: JSON.stringify({ message: text, view: view || null, dept: dept || null }) });
      setZuriOrg((z) => [...z, { who: 'zuri', text: d.reply }]);
    } catch (e) {
      setZuriOrg((z) => [...z, { who: 'zuri', text: 'I had trouble answering that. Try again or say "talk to a human".' }]);
    }
  };
  const saveCustomer = async () => {
    const { id, ...fields } = custForm;
    if (!fields.name && !fields.company) return;
    const body = JSON.stringify(fields);
    if (id) await api(`/contacts/${id}`, { method: 'PUT', body });
    else await api('/contacts', { method: 'POST', body });
    await refreshContacts();
    setCustView('list'); setCustForm(null);
  };
  const deleteCustomer = async () => {
    if (!window.confirm(`Delete ${custForm.company || custForm.name}? Their messages and invoices will remain but be orphaned.`)) return;
    await api(`/contacts/${custForm.id}`, { method: 'DELETE' });
    await refreshContacts();
    setCustView('list'); setCustForm(null);
  };
  const refreshTickets = async () => {
    const t = await api('/tickets');
    setTickets(t.tickets); setTicketCounts(t.counts);
  };
  const openNewTicket = () => {
    setTktForm({ id: null, subject: '', contact_id: '', priority: 'medium', status: 'open' });
    setTktView('form');
  };
  const openEditTicket = (t) => {
    setTktForm({ id: t.id, subject: t.subject, contact_id: t.contact_id || '', priority: t.priority, status: t.status });
    setTktView('form');
  };
  const saveTicket = async () => {
    if (!tktForm.subject) return;
    const { id, ...fields } = tktForm;
    const body = JSON.stringify({ ...fields, contact_id: fields.contact_id || null });
    if (id) await api(`/tickets/${id}`, { method: 'PUT', body });
    else await api('/tickets', { method: 'POST', body });
    await refreshTickets();
    setTktView('list'); setTktForm(null);
  };
  const deleteTicket = async () => {
    if (!window.confirm(`Delete ticket "${tktForm.subject}"?`)) return;
    await api(`/tickets/${tktForm.id}`, { method: 'DELETE' });
    await refreshTickets();
    setTktView('list'); setTktForm(null);
  };
  const refreshFeedback = async () => {
    const f = await api('/feedback');
    setFeedback(f.feedback);
  };
  const saveFeedback = async () => {
    if (!fbForm.body.trim()) return;
    await api('/feedback', { method: 'POST', body: JSON.stringify({ contact_id: fbForm.contact_id || null, body: fbForm.body }) });
    setFbForm({ contact_id: '', body: '' });
    await refreshFeedback();
  };
  const deleteFeedback = async (id) => {
    if (!window.confirm('Delete this feedback note?')) return;
    await api(`/feedback/${id}`, { method: 'DELETE' });
    await refreshFeedback();
  };
  const moveStage = async (c, dir) => {
    const order = ['lead', 'contacted', 'qualified', 'proposal_sent', 'negotiation', 'won', 'lost'];
    const idx = order.indexOf(c.status);
    const next = order[Math.max(0, Math.min(order.length - 1, idx + dir))];
    await api(`/contacts/${c.id}`, { method: 'PUT', body: JSON.stringify({ status: next }) });
    const [pl, cs] = await Promise.all([api('/pipeline'), api('/contacts')]);
    setPipeline(pl); setContacts(cs.contacts);
  };
  const generateReport = async () => {
    setReportLoading(true);
    try {
      const r = await api(`/ai/report?period=${reportPeriod}`);
      setReport(r);
    } finally {
      setReportLoading(false);
    }
  };
  const generateDeptReport = async (scope) => {
    const apiScope = scope === 'product' ? 'inventory' : scope;
    const r = await api(`/ai/report?period=${reportPeriod}&scope=${apiScope}`);
    setDeptReport({ scope, sections: r.sections, generated_at: r.generated_at });
  };
  const openInvEdit = (inv, items) => {
    setInvEdit({
      id: inv.id,
      due_date: inv.due_date,
      currency: inv.currency,
      items: items.map((it) => ({ description: it.description, qty: it.qty, unit_price: it.unit_price })),
    });
  };
  const loadInvUpdates = async () => {
    try {
      const r = await api('/inventory-updates');
      setInvUpdates(r.rows);
    } catch { /* older api */ }
  };
  const invUnread = invUpdates.filter((n) => !n.read).length;
  const saveInvEdit = async () => {
    await api(`/invoices/${invEdit.id}`, { method: 'PUT', body: JSON.stringify({ due_date: invEdit.due_date, currency: invEdit.currency, items: invEdit.items }) });
    const [iv, det] = await Promise.all([api('/invoices'), api(`/invoices/${invEdit.id}`)]);
    setInvoices(iv.invoices); setInvCounts(iv.counts); setReceivables(iv.receivables);
    setActiveInv(det.invoice); setInvItems(det.items);
    setInvEdit(null);
  };

  const nav = [
    ['dashboard', 'home', 'Dashboard'],
    ['customers', 'users', 'Customers'],
    ['pipeline', 'kanban', 'Pipeline'],
    ['inbox', 'chat', 'Inbox'],
    ['invoices', 'receipt', 'Invoicing'],
    ['orders', 'package', 'Orders'],
    ['mail', 'mail', 'Team Chat'],
    ['production', 'factory', 'Production'],
    ['followups', 'phone', 'Follow-ups'],
    ['feedback', 'file', 'Feedback'],
    ['reports', 'chart', 'Reports'],
    ['portal', 'user', 'My Portal'],
    ['ads', 'megaphone', 'Ads Studio'],
    ['wallet', 'wallet', 'Wallet'],
    ['expenses', 'receipt', 'Expenses'],
    ['books', 'book', 'Books'],
    ['profile', 'user', 'Profile'],
    ['settings', 'sliders', 'Settings'],
  ];

  // visual grouping for the sidebar (flat nav stays the source of truth)
  const NAV_GROUPS = [
    { label: null, keys: ['dashboard'] },
    { label: 'Sell', keys: ['customers', 'pipeline', 'invoices', 'orders'] },
    { label: 'Serve', keys: ['inbox', 'mail', 'followups', 'feedback'] },
    { label: 'Grow', keys: ['reports', 'ads', 'wallet', 'expenses', 'books', 'production'] },
    { label: 'You', keys: ['portal', 'profile', 'settings'] },
  ];

  // one-line role explainers for first-time staff
  const ROLE_EXPLAINERS = {
    sales: ['You are in Sales', 'Raise orders for your customers from the Orders section; once approved they become invoices automatically. Follow-ups, the inbox and your pipeline are in the sidebar, and your commissions show under My Portal.'],
    support: ['You are in Support', 'Customer enquiries arrive in the Inbox: claim a thread, reply, and mark conversations you are handling. Feedback and reports are in the sidebar.'],
    inventory: ['You are in Inventory', 'Record stock in and out from the Inventory section and keep the product catalog current. Sales and accounts see your stock levels automatically.'],
    hr: ['You are in HR', 'Manage staff, salaries, advances, leave and shifts from the HR section. Attendance and payroll runs live there too.'],
    account: ['You are in Accounts', 'Raise invoices, confirm payments and watch the wallet from the sidebar. Receipts from reps wait for your confirmation.'],
  };

  // section onboarding guides: every account gets direction in every section it can see
  // [icon, title, what it does, required info / data / uploads]
  const SECTION_GUIDES = {
    dashboard: ['home', 'Your dashboard', 'Everything your department owns, at a glance. The pills here switch departments; the sidebar opens every section. Zuri (bottom right) answers questions about your data.', 'No setup needed. The figures update automatically as the team works.'],
    customers: ['users', 'Customer Book', 'Every customer your business deals with. Add them with their details and tags, then open a Ledger on any customer to see their running balance and history.', 'Required to add a customer: name or company, phone, email, tags. Optional: an opening balance with a note. CSV import accepts: name, company, phone, email, tags, debt_ngn, debt_note.'],
    pipeline: ['kanban', 'Sales Pipeline', 'Deals move through stages here: lead, engaged, proposal, negotiation, won. Advance a customer as the deal progresses.', 'No uploads needed. Set a customer\u2019s pipeline stage from the customer form; the deal value is optional.'],
    inbox: ['chat', 'Inbox', 'All your channels in one place: WhatsApp, Instagram, Messenger, TikTok and Email tabs. Claim a conversation, reply, and keep it moving.', 'To connect a channel you need: a WhatsApp number, Instagram or Facebook page ID, TikTok account ID, or email mailbox address. Channels activate after business verification.'],
    invoices: ['receipt', 'Invoicing', 'Create invoices from your product catalog, add VAT optionally, and share the payment link. Payments land in the wallet and the customer ledger.', 'Required per invoice: a customer and at least one item (product, quantity, unit price). VAT is optional. Your Profile supplies the logo, address and bank details that print on it.'],
    orders: ['package', 'Orders', 'Reps raise orders here, management approves them, and approved orders become invoices automatically.', 'Required: customer, payment terms, delivery notes, and items picked from the catalog (prices auto-fill).'],
    mail: ['mail', 'Team Chat', 'Internal messaging for the whole team. # General is company-wide, your department has its own channel, and you can DM colleagues directly.', 'Nothing to upload. Channels are seeded automatically; DMs and mentions need only the person\u2019s name.'],
    followups: ['phone', 'Follow-ups', 'Customers waiting to hear back, with due dates and times. Red means overdue, act on those first.', 'Follow-ups come from contacts with a due date and time. Log an interaction from a customer\u2019s Ledger to schedule one.'],
    feedback: ['file', 'Feedback', 'Customer feedback collected by the team. Review what people are saying and respond from here.', 'No setup. Entries come from team members and linked inbox conversations.'],
    reports: ['chart', 'Reports', 'The business numbers in one view: sales, receivables, stock and performance by period.', 'No uploads. Reports pull live from invoices, orders, stock and expenses.'],
    portal: ['user', 'My Portal', 'Your personal workspace: your activity, payslips, commissions and tasks.', 'No setup. Your activity, payslips and commissions flow in automatically from your department.'],
    ads: ['megaphone', 'Ads Studio', 'AI-assisted advertising for Meta and Google, managed for you. Spend analytics and recommendations included.', 'Required to launch a campaign: business name, target audience, budget, and ad content (copy plus an image or video).'],
    wallet: ['wallet', 'Wallet', 'The company money trail: every payment in and out, with the full transaction history.', 'No uploads. Balances come from payments; top-ups and payouts are recorded with a reason.'],
    expenses: ['receipt', 'Expenses', 'Log business expenses with categories and dates. Accounts and HR see the full picture; you see your own entries.', 'Required per entry: category, description, amount and date.'],
    books: ['book', 'Books', 'Your bookkeeping in one place: a cash book for every naira in and out, bank statement import that matches itself against your records, and financial statements you can download.', 'Required to log an entry: date, type, amount, category. Bank sync needs a statement CSV with Date, Description and Amount columns (Money In / Money Out and Debit / Credit layouts work too).'],
    profile: ['user', 'Profile', 'Your company details, logo and bank information. These print on your invoices, so keep them current.', 'Required for invoices: business name, address, phone, bank name and account number, plus a logo (PNG/JPG/WebP, any shape or size; 500\u00d7500 or larger looks sharpest, and it is never distorted).'],
    settings: ['sliders', 'Settings', 'Integrations, staff, feature access and your data exports. Owner territory.', 'Adding staff needs: name, email, department, title and password. Data exports need nothing extra.'],
  };
  const dismissGuide = (v) => {
    const email = jwtPayload()?.email || 'anon';
    const store = JSON.parse(localStorage.getItem('omnicrm_guides_done') || '{}');
    store[`${email}:${v}`] = 1;
    localStorage.setItem('omnicrm_guides_done', JSON.stringify(store));
    setGuidesTick((t) => t + 1);
  };
  const guideDone = (v) => {
    try { return !!JSON.parse(localStorage.getItem('omnicrm_guides_done') || '{}')[`${jwtPayload()?.email || 'anon'}:${v}`]; } catch { return false; }
  };
  const GuideCard = ({ v }) => {
    const g = SECTION_GUIDES[v];
    if (!g) return null;
    return (
      <div className="guide-card">
        <div className="guide-ico"><Icon name={g[0]} size={16} /></div>
        <div className="guide-body"><b>{g[1]}</b><p>{g[2]}</p>{g[3] && <p className="guide-req"><b>You'll need:</b> {g[3]}</p>}</div>
        <button className="btn-ghost sm" onClick={() => dismissGuide(v)}>Got it</button>
      </div>
    );
  };

  const depts = [
    ['sales', 'trend', 'Sales'],
    ['support', 'buoy', 'Support'],
    ['inventory', 'package', 'Inventory'],
    ['product', 'tag', 'Product'],
    ['hr', 'briefcase', 'HR'],
  ];

  // ---- Books helpers ----
  const refreshBooks = async (month) => {
    const m = month ?? booksMonth;
    try {
      const q = m ? `?month=${m}` : '';
      const [d, all] = await Promise.all([api(`/books/transactions${q}`), api('/books/transactions')]);
      setBooksData(d); setAllBooksTx(all.transactions || []);
    } catch { setBooksData(null); }
    try { setBooksSnapshot(await api('/books/snapshot')); } catch { /* n/a */ }
  };
  const refreshBankImports = async (status) => {
    const s = status ?? bankStatus;
    try { setBankImports(await api(`/books/bank-imports${s && s !== 'all' ? `?status=${s}` : ''}`)); } catch { /* n/a */ }
  };
  const loadBooksStmt = async (kind, from, to) => {
    const q = [`kind=${kind}`];
    if (from) q.push(`from=${from}`);
    if (to) q.push(`to=${to}`);
    try { setBooksStmt(await api(`/books/statements?${q.join('&')}`)); } catch (e) { alert(e.message || 'Could not load the statement'); }
  };
  const downloadBooksCsv = async (kind, from, to) => {
    const q = [`kind=${kind}`];
    if (from) q.push(`from=${from}`);
    if (to) q.push(`to=${to}`);
    const token = localStorage.getItem(tokenKey);
    const res = await fetch(`${API}/books/statements/export?${q.join('&')}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) { alert('Could not download the CSV'); return; }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `books-${kind}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const STMT_KINDS = [
    ['pl', 'P&L'],
    ['cashflow', 'Cash flow'],
    ['receivables', 'Receivables'],
    ['payables', 'Payables'],
    ['stock', 'Stock'],
  ];

  // grouped sidebar: flat nav filtered by tier/department, rendered under section labels
  const groupedNav = (closeDrawer) => NAV_GROUPS.map((g) => {
    const items = nav.filter(([k]) => g.keys.includes(k) && (allowed(k) || k === 'production'));
    if (!items.length) return null;
    return (
      <div key={g.label || 'top'} className="nav-group">
        {g.label && <div className="nav-group-label">{g.label}</div>}
        {items.map(([k, icon, label]) => (
          <div key={k} className={`nav-item ${view === k ? 'active' : ''}`} onClick={() => { setView(k); if (closeDrawer) setDrawerOpen(false); }}>
            <span className="nav-ic"><Icon name={icon} size={17} /></span>{label}
            {k === 'mail' && totalChatUnread > 0 && <b className="unread-badge nav-unread">{totalChatUnread}</b>}
          </div>
        ))}
      </div>
    );
  });

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="logo clickable" onClick={() => { setAuthMode('landing'); setView('dashboard'); }}>{orgProfile?.logo_url ? <img className="logo-mark-img" src={orgLogoSrc(orgProfile.logo_url)} alt="logo" /> : <BrandMark className="logo-mark-img" />}<div><b><span className="wm-omni">Zoria Access</span><span className="wm-crm">CRM</span></b><span>beta</span></div></div>
        {groupedNav(false)}
        <div className="nav-item logout-item" onClick={logout}><span className="nav-ic"><Icon name="logout" size={17} /></span>Log out</div>
      </aside>

      {/* mobile drawer: every destination behind the hamburger */}
      <div className={`drawer-backdrop ${drawerOpen ? 'open' : ''}`} onClick={() => setDrawerOpen(false)} />
      <aside className={`drawer ${drawerOpen ? 'open' : ''}`}>
        <div className="logo clickable" onClick={() => { setAuthMode('landing'); setView('dashboard'); }}>{orgProfile?.logo_url ? <img className="logo-mark-img" src={orgLogoSrc(orgProfile.logo_url)} alt="logo" /> : <BrandMark className="logo-mark-img" />}<div><b><span className="wm-omni">Zoria Access</span><span className="wm-crm">CRM</span></b><span>beta</span></div></div>
        {groupedNav(true)}
        <div className="nav-item logout-item" onClick={logout}><span className="nav-ic"><Icon name="logout" size={17} /></span>Log out</div>
      </aside>

      <main className="main">
        <div className="topbar">
          <button className="icon-btn hamburger" onClick={() => setDrawerOpen(true)} aria-label="Open menu"><Icon name="menu" size={22} /></button>
          <div className="logo topbar-logo clickable" onClick={() => { setAuthMode('landing'); setView('dashboard'); }}>{orgProfile?.logo_url ? <img className="logo-mark-img" src={orgLogoSrc(orgProfile.logo_url)} alt="logo" /> : <BrandMark className="logo-mark-img" />}<div><b><span className="wm-omni">Zoria Access</span><span className="wm-crm">CRM</span></b><span>beta</span></div></div>
          <div className="topbar-actions">
            <button className="icon-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label="Toggle dark mode">
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={19} />
            </button>
            <button className="icon-btn" onClick={() => { setInvUpdOpen(!invUpdOpen); setNotifOpen(false); if (!invUpdOpen) loadInvUpdates(); }} aria-label="Inventory updates">
              <Icon name="archive" size={20} />
              {invUnread > 0 && <b className="notif-badge">{invUnread}</b>}
            </button>
            <button className="icon-btn" onClick={() => { setNotifOpen(!notifOpen); setInvUpdOpen(false); }} aria-label="Notifications">
              <Icon name="bell" size={20} />
              {!notifOpen && notifs.filter((n) => !n.read && n.kind !== 'inventory_digest').length > 0 && <b className="notif-badge">{notifs.filter((n) => !n.read && n.kind !== 'inventory_digest').length}</b>}
              {notifOpen && <b className="notif-badge"><Icon name="x" size={10} /></b>}
            </button>
            {invUpdOpen && <div className="notif-backdrop" onClick={() => setInvUpdOpen(false)} />}
            {invUpdOpen && (
              <div className="notif-panel">
                <div className="inv-head" style={{ marginBottom: 6 }}>
                  <b><Icon name="archive" size={14} /> Inventory Updates</b>
                  <button className="btn-ghost sm" style={{ color: '#c0392b' }} onClick={() => setInvUpdOpen(false)}>Close</button>
                </div>
                {invUpdates.length === 0 && <p className="muted" style={{ fontSize: 13 }}>No inventory updates yet. The daily digest arrives at 8am.</p>}
                {invUpdates.map((n) => (
                  <div key={n.id} className="notif-line" style={{ opacity: n.read ? 0.55 : 1, cursor: 'pointer' }}
                    onClick={async () => {
                      await api('/notifications/read', { method: 'POST', body: JSON.stringify({ id: n.id }) });
                      const p = n.link?.period || 'daily';
                      setInvUpdOpen(false);
                      setView('dashboard'); setDept('inventory'); setInvTab('digest'); setDigestPeriod(p);
                      setDigest((await api(`/ai/inventory-digest?period=${p}`)).digest);
                      loadInvUpdates();
                    }}>
                    <span style={{ fontSize: 13 }}>{n.message} <span className="notif-go"><Icon name="chevR" size={12} /></span></span>
                  </div>
                ))}
              </div>
            )}
            {notifOpen && <div className="notif-backdrop" onClick={() => setNotifOpen(false)} />}
            {notifOpen && (
              <div className="notif-panel">
                <div className="inv-head" style={{ marginBottom: 6 }}>
                  <b>Notifications</b>
                  <button className="btn-ghost sm" onClick={async () => { await api('/notifications/read', { method: 'POST' }); setNotifs((await api('/notifications')).rows); }}>Mark all read</button>
                  <button className="btn-ghost sm" style={{ color: '#c0392b' }} onClick={() => setNotifOpen(false)}>Close</button>
                </div>
                {notifs.filter((n) => n.kind !== 'inventory_digest').map((n) => (
                  <div key={n.id} className="notif-line" style={{ opacity: n.read ? 0.55 : 1, cursor: 'pointer' }}
                    onClick={async () => {
                      const link = n.link;
                      try {
                        if (link) {
                          if (link.view === 'mail') {
                            setView('mail');
                            if (link.id) setActiveConv(await api(`/chat/conversations/${link.id}`));
                          } else if (link.view === 'orders') {
                            setView('orders');
                          } else if (link.view === 'invoices') {
                            setView('invoices');
                          } else if (link.view === 'dashboard') {
                            setView('dashboard');
                            setDept(link.dept || 'sales');
                          } else if (link.view === 'inventory') {
                            setView('dashboard');
                            setDept('inventory');
                          } else if (link.view === 'wallet') {
                            setView('wallet');
                          }
                        } else if (n.kind === 'mention') {
                          setView('mail');
                        } else {
                          setNotifOpen(false);
                          await api('/notifications/read', { method: 'POST', body: JSON.stringify({ id: n.id }) });
                          setNotifs((await api('/notifications')).rows);
                          return;
                        }
                        setNotifOpen(false);
                        await api('/notifications/read', { method: 'POST', body: JSON.stringify({ id: n.id }) });
                        setNotifs((await api('/notifications')).rows);
                      } catch (e) { console.error(e); }
                    }}>
                    <span className="notif-ic"><Icon name={n.kind === 'payment_received' ? 'banknote' : n.kind === 'order_delivered' ? 'truck' : n.kind === 'order_approved' ? 'check' : n.kind === 'order_rejected' ? 'x' : n.kind === 'mention' ? 'chat' : n.kind === 'stock_update' ? 'package' : n.kind === 'receipt' ? 'camera' : n.kind === 'wallet' ? 'wallet' : 'bell'} size={14} /></span>
                    <span style={{ fontSize: 13 }}>{n.message} {n.link && <span className="notif-go"><Icon name="chevR" size={12} /></span>}</span>
                  </div>
                ))}
                {notifs.filter((n) => n.kind !== 'inventory_digest').length === 0 && <p className="muted" style={{ fontSize: 13 }}>Nothing yet. Order updates will land here.</p>}
              </div>
            )}
          </div>
        </div>
        {jwtPayload()?.imp_by && (
          <div className="imp-banner">
            <span><Icon name="shield" size={14} /> You're viewing an organization as a platform admin.</span>
            <button className="btn-ghost sm" onClick={async () => {
              try {
                const r = await api('/platform/exit', { method: 'POST' });
                localStorage.setItem(tokenKey, r.token);
                location.reload();
              } catch (e) { alert(e.message || 'Could not return to the platform console'); }
            }}><Icon name="left" size={13} /> Return to Platform Console</button>
          </div>
        )}
        {me && !me?.guest && view !== 'dashboard' && !guideDone(view) && SECTION_GUIDES[view] && (
          <GuideCard v={view} />
        )}
        {view === 'dashboard' && dash && (
          <>
            <h1>{greeting()}{me?.name ? `, ${me.name.split(' ')[0]}` : ''}{me?.dept ? <span className="dept-tag">{me.dept}</span> : null}{me?.guest ? <span className="dept-tag guest-tag">read-only</span> : null}</h1>
            {!pwaDone && (
              <div className="pwa-nudge">
                <span>📲 Add Zoria Access CRM to your home screen for one-tap access. Your browser's share menu has an "Add to Home Screen" option.</span>
                <button className="btn-primary sm" onClick={() => { localStorage.setItem('omnicrm_pwa_done', '1'); setPwaDone(true); }}>Got it</button>
              </div>
            )}
            {me && !me?.guest && !guideDone('dashboard') && <GuideCard v="dashboard" />}
            {me?.dept && !staffOnboardDone && !me?.guest && (
              (() => {
                const [title, text] = ROLE_EXPLAINERS[me.dept] || ['Your workspace', 'The sidebar shows only what your department can access. If you need access to something else, ask the owner to change your department.'];
                return (
                  <div className="card onboard-card">
                    <div className="inv-head">
                      <h3><Icon name="flag" size={14} /> {title}</h3>
                      <button className="btn-ghost sm" onClick={() => { localStorage.setItem('omnicrm_staff_onboard_done', '1'); setStaffOnboardDone(true); }}>Dismiss</button>
                    </div>
                    <p className="muted" style={{ fontSize: 13 }}>{text}</p>
                  </div>
                );
              })()
            )}
            {!onboardDone && !me?.dept && !me?.guest && (
              (() => {
                const steps = [
                  { done: contacts.length > 0, label: 'Add your first customer', hint: 'Names, phones and balances live here', act: () => { setView('customers'); openNewCustomer(); } },
                  { done: products.length > 0, label: 'Add a product', hint: 'Stock and prices power your invoices', act: () => { setView('dashboard'); setDept('product'); openNewProduct(); }, show: allowed('product') },
                  { done: invoices.length > 0, label: 'Raise your first invoice', hint: 'Branded, VAT-ready, shareable', act: () => { setView('invoices'); newInvoice(); } },
                  { done: !!orgProfile?.logo_url, label: 'Upload your logo', hint: 'It appears on your invoices and across the app', act: () => setView('profile'), show: allowed('profile') },
                  { done: (hr?.staff || []).length > 0, label: 'Invite your team', hint: 'Give staff their own logins and departments', act: () => setView('settings'), show: allowed('settings') && !isGuest },
                ].filter((s) => s.show !== false);
                const remaining = steps.filter((s) => !s.done).length;
                if (remaining === 0) return null;
                return (
                  <div className="card onboard-card">
                    <div className="inv-head">
                      <h3><Icon name="flag" size={14} /> Set up your workspace</h3>
                      <button className="btn-ghost sm" onClick={() => { localStorage.setItem('omnicrm_onboard_done', '1'); setOnboardDone(true); }}>Dismiss</button>
                    </div>
                    <p className="muted" style={{ fontSize: 12.5 }}>{remaining} of {steps.length} steps left. Each one takes about a minute.</p>
                    <div className="onboard-steps">
                      {steps.map((s, i) => (
                        <div key={i} className={`onboard-step ${s.done ? 'done' : ''}`}>
                          <span className="onboard-check">{s.done ? '✓' : i + 1}</span>
                          <div className="thread-info">
                            <b>{s.label}</b>
                            <span>{s.hint}</span>
                          </div>
                          {!s.done && <button className="btn-ghost sm" onClick={s.act}>Start</button>}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()
            )}
            {account?.profile_checklist && !account.profile_complete && !profileCheckDismissed && !me?.guest && (
              <div className="card onboard-card">
                <div className="inv-head">
                  <h3><Icon name="flag" size={14} /> Business profile checklist</h3>
                  <button className="btn-ghost sm" onClick={() => { localStorage.setItem('omnicrm_profile_check_done', '1'); setProfileCheckDismissed(true); }}>Dismiss</button>
                </div>
                <p className="muted" style={{ fontSize: 12.5 }}>{account.profile_checklist.filter((i) => i.done).length} of {account.profile_checklist.length} done. These details appear on your invoices and tick off as you fill them.</p>
                <div className="onboard-steps">
                  {account.profile_checklist.map((i) => (
                    <div key={i.key} className={`onboard-step ${i.done ? 'done' : ''}`}>
                      <span className="onboard-check">{i.done ? '✓' : '○'}</span>
                      <div className="thread-info"><b>{i.label}</b><span>{i.hint}</span></div>
                      {!i.done && <button className="btn-ghost sm" onClick={() => setView('profile')}>Fill in</button>}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {inbound && (
              <div className="card inbound-card">
                <div className="inv-head">
                  <h3><Icon name="user" size={14} /> Inbound · New registrations</h3>
                  <button className="btn-ghost sm" onClick={async () => setInbound(await api('/inbound/signups'))}><Icon name="refresh" size={13} /> Refresh</button>
                </div>
                <p className="muted" style={{ fontSize: 12 }}>You are the inbound admin. Every hero-page signup lands here instantly, and the accounts sheet syncs in real time. Super admin remains the overhead controller in the platform console.</p>
                <div className="inv-kpis" style={{ marginBottom: 8 }}>
                  <div className="inv-line"><span>Accounts sheet</span><span className={`chip ${inbound.pending_sync > 0 ? 'low' : 'closed'}`}>{inbound.pending_sync > 0 ? `${inbound.pending_sync} waiting to sync` : 'up to date'}</span></div>
                </div>
                {inbound.signups.length === 0 && <p className="muted">No signups yet. They will appear here the moment someone registers on the hero page.</p>}
                {inbound.signups.slice(0, 8).map((s) => (
                  <div key={s.id} className="inv-line">
                    <span><b>{s.business_name}</b> · {s.email}</span>
                    <span className="muted" style={{ fontSize: 11 }}>{String(s.created_at || '').slice(0, 10)} · <span className={`chip ${s.email_verified ? 'closed' : 'low'}`}>{s.email_verified ? 'verified' : 'pending'}</span></span>
                  </div>
                ))}
              </div>
            )}
            {zuriFeed && zuriFeed.length > 0 && (
              <div className="card" style={{ background: 'var(--surface-2)', cursor: 'pointer' }} onClick={() => setZuriFeedOpen(!zuriFeedOpen)}>
                {!zuriFeedOpen ? (
                  <div className="inv-line" style={{ justifyContent: 'space-between' }}>
                    <span><Icon name="sparkles" size={14} /> <b>Zuri</b> · {zuriFeed.filter((r) => r.kind !== 'zuri_escalation').length} conversations · {zuriFeed.filter((r) => r.kind === 'zuri_escalation').length} escalations</span>
                    <span className={`chip ${zuriFeed.some((r) => r.kind === 'zuri_escalation') ? 'warn' : 'closed'}`}>{zuriFeed.some((r) => r.kind === 'zuri_escalation') ? 'needs attention' : 'all clear'}</span>
                  </div>
                ) : (
                  <>
                    <div className="inv-head" onClick={(e) => e.stopPropagation()}>
                      <h3><Icon name="sparkles" size={14} /> Zuri conversations & escalations</h3>
                      <button className="btn-ghost sm" onClick={async (e) => { e.stopPropagation(); setZuriFeed((await api('/inbound/zuri-feed')).rows || []); }}><Icon name="refresh" size={13} /> Refresh</button>
                    </div>
                    {zuriFeed.slice(0, 10).map((r) => (
                      <div key={r.id} className="inv-line" style={{ alignItems: 'flex-start', flexDirection: 'column', gap: 4, ...(r.kind === 'zuri_escalation' ? { background: 'var(--danger-soft, #fdeaea)', borderRadius: 8, padding: 8, cursor: 'pointer' } : {}) }}
                        onClick={r.kind === 'zuri_escalation' ? (e) => { e.stopPropagation(); setView('inbox'); setInboxChannel('zuri'); } : undefined}>
                        <span><b>{r.business_name || r.email}</b> · <span className={`chip ${r.kind === 'zuri_escalation' ? 'warn' : 'closed'}`}>{r.kind === 'zuri_escalation' ? 'asked for a human · reply in inbox' : 'chat'}</span> · <span className="muted" style={{ fontSize: 11 }}>{String(r.created_at || '').slice(0, 16)}</span></span>
                        <span style={{ fontSize: 12.5, whiteSpace: 'pre-wrap' }}>{String(r.body || '').slice(0, 240)}</span>
                      </div>
                    ))}
                    <p className="muted" style={{ fontSize: 11, marginTop: 6 }}>Red rows asked for a human: click one to open the Inbox and reply. Click the card to collapse.</p>
                  </>
                )}
              </div>
            )}
            <div className="dept-pills">
              <span className="dept-pills-label">Departments</span>
              {depts.filter(([k]) => allowed(k)).map(([k, icon, label]) => (
                <button key={k} className={`pill ${dept === k ? 'active' : ''}`} onClick={() => setDept(k)}><Icon name={icon} size={15} /> {label}</button>
              ))}
            </div>
            <div className="quick-actions" style={{ marginTop: 0, marginBottom: 14 }}>
              <button className="btn-ghost sm" onClick={() => generateDeptReport(dept)}><Icon name="chart" size={14} /> {reportPeriod} report for this section</button>
            </div>
            {deptReport && deptReport.scope === dept && (
              <div className="card report">
                {deptReport.sections.map((s) => (
                  <div key={s.scope}>
                    <h3>{s.title}</h3>
                    <ul className="ads-list">
                      {s.summary.map((line, i) => <li key={i}>{line}</li>)}
                    </ul>
                    {s.rows.slice(0, 6).map((r, i) => (
                      <div key={i} className="inv-line muted">
                        <span>{(r.body || '').slice(0, 64)}</span>
                        <span>{r.status || ''}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}

            {allowed('books') && booksSnapshot && (
              <div className="kpis" style={{ marginBottom: 12 }}>
                <div className="kpi"><div className="label">Today's revenue</div><div className="value">{fmt(booksSnapshot.today_revenue)}</div></div>
                <div className="kpi"><div className="label">MTD profit</div><div className="value">{fmt(booksSnapshot.mtd_profit)}</div></div>
                <div className="kpi"><div className="label">Cash at hand</div><div className="value">{fmt(booksSnapshot.cash_position)}</div></div>
                <div className="kpi"><div className="label">Outstanding debts</div><div className="value">{fmt(booksSnapshot.receivables)}</div><div className="sub">{fmt(booksSnapshot.overdue)} overdue</div></div>
                <div className="kpi"><div className="label">Low stock</div><div className="value">{booksSnapshot.low_stock_count}</div></div>
              </div>
            )}
            {dept === 'sales' && (
              <>
                <div className="kpis">
                  <div className="kpi"><div className="label">Contacts</div><div className="value">{dash.contacts}</div></div>
                  <div className="kpi"><div className="label">Outstanding debts</div><div className="value">{fmt(dash.debtors)}</div><div className="sub">{dash.debtor_count} debtors</div></div>
                  <div className="kpi"><div className="label">Follow-ups due today</div><div className="value">{dash.followups_due_today}</div></div>
                </div>
                <div className="kpis">
                  <div className="kpi"><div className="label">My orders (this month)</div><div className="value">{orders.filter((o) => (o.created_at || '').slice(0, 7) === new Date().toISOString().slice(0, 7)).length}</div></div>
                  <div className="kpi"><div className="label">Orders delivered</div><div className="value">{orders.filter((o) => ['delivered', 'paid'].includes(o.status)).length}</div></div>
                  <div className="kpi"><div className="label">Payments received</div><div className="value">{fmt(orders.filter((o) => o.status === 'paid').reduce((s, o) => s + o.total_ngn, 0))}</div></div>
                  <div className="kpi"><div className="label">Awaiting approval</div><div className="value">{orders.filter((o) => o.status === 'pending').length}</div></div>
                </div>
                {forecast && (
                  <div className="kpis">
                    <div className="kpi"><div className="label">Open pipeline</div><div className="value">{fmt(forecast.open_pipeline)}</div></div>
                    <div className="kpi"><div className="label">Forecast (25%)</div><div className="value">{fmt(forecast.forecast)}</div><div className="sub">won {fmt(forecast.won_value)}</div></div>
                    <div className="kpi"><div className="label">Conversion</div><div className="value">{forecast.conversion_pct}%</div></div>
                    <div className="kpi"><div className="label">Open low-stock alerts</div><div className="value">{alerts.filter((a) => !a.ack).length}</div></div>
                  </div>
                )}
                {!isGuest && (
                  <div className="card">
                    <div className="inv-head">
                      <h3><Icon name="bolt" size={14} /> Quick sale (Speak-to-CRM)</h3>
                      {!quickSaleOpen && <button className="btn-primary sm" onClick={() => setQuickSaleOpen(true)}><Icon name="mic" size={13} /> Record a sale</button>}
                    </div>
                    {quickSaleOpen && (
                      <div className="quick-form" style={{ flexWrap: 'wrap' }}>
                        <input placeholder="Customer name" value={qsForm.name} onChange={(e) => setQsForm({ ...qsForm, name: e.target.value })} />
                        <input placeholder="Phone" value={qsForm.phone} onChange={(e) => setQsForm({ ...qsForm, phone: e.target.value })} />
                        <select value={qsForm.product_id} onChange={(e) => setQsForm({ ...qsForm, product_id: e.target.value })}>
                          <option value="">Product</option>
                          {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                        <input type="number" placeholder="Qty" style={{ width: 80 }} value={qsForm.qty} onChange={(e) => setQsForm({ ...qsForm, qty: e.target.value })} />
                        <button className={`btn-ghost sm ${quickListening ? 'listening' : ''}`} onClick={() => {
                          const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
                          if (!SR) { alert('Voice input works in Chrome and Android browsers. Type the sale instead.'); return; }
                          const rec = new SR(); rec.lang = 'en-NG'; setQuickListening(true);
                          rec.onresult = (ev) => {
                            setQuickListening(false);
                            const text = ev.results[0][0].transcript;
                            const qtyM = text.match(/(\d+)/);
                            const prod = products.find((p) => text.toLowerCase().includes(p.name.toLowerCase().split(',')[0].split(' ')[0].toLowerCase()));
                            setQsForm({ ...qsForm, qty: qtyM ? qtyM[1] : 1, product_id: prod ? prod.id : qsForm.product_id, name: text.replace(/\d+.*/g, '').replace(/for|sell|sold|to|of/g, ' ').trim().slice(0, 40) || qsForm.name });
                          };
                          rec.onend = () => setQuickListening(false);
                          rec.start();
                        }}><Icon name="mic" size={13} /> {quickListening ? 'Listening...' : 'Speak'}</button>
                        <button className="btn-primary sm" onClick={async () => {
                          if (!qsForm.name || !qsForm.product_id || !(Number(qsForm.qty) > 0)) { alert('Name, product and quantity are required.'); return; }
                          const d = await api('/quick-sale', { method: 'POST', body: JSON.stringify(qsForm) });
                          alert(`Sale recorded: order #${d.order_id}, ₦${Number(d.total).toLocaleString()}. Approved and ready for invoicing.`);
                          setQsForm({ name: '', phone: '', product_id: '', qty: 1 }); setQuickSaleOpen(false);
                          setOrders((await api('/orders')).rows); refreshContacts();
                        }}><Icon name="check" size={13} /> Save sale</button>
                        <button className="btn-ghost sm" onClick={() => setQuickSaleOpen(false)}>Close</button>
                      </div>
                    )}
                    <p className="muted" style={{ fontSize: 12 }}>Speak or type a sale: "5 Emulsion Paint for Chidi Okafor". Zuri logs the customer, product and quantity as an approved order instantly.</p>
                  </div>
                )}
                {!isGuest && (
                  <div className="card">
                    <div className="inv-head">
                      <h3><Icon name="sparkles" size={14} /> My Day Report (AI)</h3>
                      <div className="quick-actions">
                        <button className="btn-ghost sm" onClick={async () => {
                          const d = await api('/reports/ai-period', { method: 'POST', body: JSON.stringify({ period: 'week' }) });
                          if (d.empty) { alert(d.note); return; }
                          setPeriodReport(d);
                        }}>Week summary</button>
                        <button className="btn-ghost sm" onClick={async () => {
                          const d = await api('/reports/ai-period', { method: 'POST', body: JSON.stringify({ period: 'month' }) });
                          if (d.empty) { alert(d.note); return; }
                          setPeriodReport(d);
                        }}>Month summary</button>
                        <button className="btn-primary sm" onClick={async () => {
                          const d = await api('/reports/ai-day', { method: 'POST', body: JSON.stringify({}) });
                          if (d.empty) { alert(d.note); return; }
                          setDayReport(d);
                        }}><Icon name="check" size={13} /> Generate today's report</button>
                      </div>
                    </div>
                    <p className="muted" style={{ fontSize: 12 }}>One click at the end of the day: Zuri summarizes your conversations (customers, details), orders raised{me.id === 1 ? ', payments received and commission earned' : ' and payments received'}. Week and month compile your daily reports.</p>
                    {dayReport && (
                      <div className="card" style={{ background: 'var(--surface-2)', whiteSpace: 'pre-wrap' }}>
                        <b>Today's report</b>
                        <div style={{ fontSize: 13 }}>{dayReport.summary}</div>
                      </div>
                    )}
                    {periodReport && (
                      <div className="card" style={{ background: 'var(--surface-2)', whiteSpace: 'pre-wrap', marginTop: 8 }}>
                        <b>{periodReport.period === 'week' ? 'Week' : 'Month'} report ({periodReport.key})</b>
                        <div style={{ fontSize: 13 }}>{periodReport.summary}</div>
                      </div>
                    )}
                  </div>
                )}
                {followups.length > 0 && (
                  <div className="card">
                    <h3><Icon name="sparkles" size={14} /> Follow-ups</h3>
                    {followups.map((f) => {
                      const overdue = f.followup_date && f.followup_date < new Date().toISOString().slice(0, 10);
                      return (
                        <div key={f.contact_id} className={`followup ${overdue ? 'overdue' : ''}`}>
                          <b>{f.company || f.name}</b>
                          <span className="muted" style={{ fontSize: 11 }}>{overdue ? '⏰ Overdue' : 'Due today'}{f.followup_date ? ` · ${f.followup_date}${f.followup_time ? ' ' + f.followup_time : ''}` : ''}</span>
                          <p>{f.draft}</p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {dept === 'support' && (tktView === 'form' && tktForm ? (
              <div className="card">
                <h3>{tktForm.id ? 'Edit ticket' : 'New ticket'}</h3>
                <label className="inv-label">Subject</label>
                <input placeholder="e.g. Delivery delay on Lekki Phase 2 site" value={tktForm.subject} onChange={(e) => setTktForm({ ...tktForm, subject: e.target.value })} />
                <label className="inv-label">Customer (optional)</label>
                <select value={tktForm.contact_id} onChange={(e) => setTktForm({ ...tktForm, contact_id: e.target.value })}>
                  <option value="">General</option>
                  {contacts.map((c) => <option key={c.id} value={c.id}>{c.company || c.name}</option>)}
                </select>
                <div className="inv-item-row">
                  <select value={tktForm.priority} onChange={(e) => setTktForm({ ...tktForm, priority: e.target.value })}>
                    <option value="high">High priority</option>
                    <option value="medium">Medium priority</option>
                    <option value="low">Low priority</option>
                  </select>
                  <select value={tktForm.status} onChange={(e) => setTktForm({ ...tktForm, status: e.target.value })}>
                    <option value="open">Open</option>
                    <option value="pending">Pending</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
                <div className="quick-actions">
                  <button className="btn-primary" onClick={saveTicket}>{tktForm.id ? 'Save changes' : 'Create ticket'}</button>
                  <button className="btn-ghost" onClick={() => { setTktView('list'); setTktForm(null); }}>Cancel</button>
                  {tktForm.id && <button className="btn-ghost" style={{ color: '#c0392b' }} onClick={deleteTicket}><Icon name="trash" size={14} /> Delete</button>}
                </div>
              </div>
            ) : (
              <>
                <div className="kpis">
                  <div className="kpi"><div className="label">Open tickets</div><div className="value">{ticketCounts.open || 0}</div></div>
                  <div className="kpi"><div className="label">Pending</div><div className="value">{ticketCounts.pending || 0}</div></div>
                  <div className="kpi"><div className="label">Closed</div><div className="value">{ticketCounts.closed || 0}</div></div>
                  <div className="kpi"><div className="label">Inbox unread</div><div className="value">{threads.reduce((s, t) => s + (t.unread || 0), 0)}</div></div>
                </div>
                <div className="card">
                  <div className="inv-head"><h3><Icon name="buoy" size={14} /> Support Tickets</h3><button className="btn-primary sm" onClick={openNewTicket}>+ New ticket</button></div>
                  {tickets.map((t) => (
                    <div key={t.id} className="ticket">
                      <div className="ticket-info">
                        <b>{t.subject}</b>
                        <span>{t.company || t.name || 'General'} · {t.created_at}</span>
                        {t.body && <span style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>{String(t.body).slice(0, 220)}</span>}
                      </div>
                      <span className={`chip ${t.status}`}>{t.status}</span>
                      <span className={`chip pri-${t.priority}`}>{t.priority}</span>
                      <button className="btn-ghost sm" onClick={() => openEditTicket(t)}><Icon name="pencil" size={14} /></button>
                    </div>
                  ))}
                </div>
              </>
            ))}

            {dept === 'inventory' && (prodView === 'form' && prodForm ? (
              <div className="card">
                <h3>{prodForm.id ? 'Edit product' : (prodForm.type === 'raw_material' ? 'Add raw material' : 'Add product')}</h3>
                <label className="inv-label">Product name</label>
                <input placeholder="e.g. Emulsion Paint, Ocean Blue 20L" value={prodForm.name} onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })} />
                <div className="inv-item-row">
                  <div className="inv-field">
                    <label className="inv-label">Item type</label>
                    <select value={prodForm.type || 'finished'} onChange={(e) => setProdForm({ ...prodForm, type: e.target.value })}>
                      <option value="finished">Finished product</option>
                      <option value="raw_material">Raw material</option>
                    </select>
                  </div>
                  <div className="inv-field">
                    <label className="inv-label">SKU (stock code)</label>
                    <input placeholder="e.g. P-EMU-4L" value={prodForm.sku} onChange={(e) => setProdForm({ ...prodForm, sku: e.target.value })} />
                  </div>
                </div>
                <div className="inv-field">
                  <label className="inv-label">Category</label>
                  <input placeholder="e.g. Emulsion, Gloss, Primer" value={prodForm.category} onChange={(e) => setProdForm({ ...prodForm, category: e.target.value })} />
                </div>
                <div className="inv-item-row">
                  <div className="inv-field">
                    <label className="inv-label">Stock quantity</label>
                    <input type="number" min="0" placeholder="Units in store" value={prodForm.stock} onChange={(e) => setProdForm({ ...prodForm, stock: e.target.value })} />
                  </div>
                  <div className="inv-field">
                    <label className="inv-label">Low-stock alert at</label>
                    <input type="number" min="0" placeholder="Warn me below this" value={prodForm.low_stock_at} onChange={(e) => setProdForm({ ...prodForm, low_stock_at: e.target.value })} />
                  </div>
                </div>
                <div className="inv-item-row">
                  <div className="inv-field">
                    <label className="inv-label">Unit of measure</label>
                    <select value={prodForm.unit_of_measure || ''} onChange={(e) => setProdForm({ ...prodForm, unit_of_measure: e.target.value })}>
                      <option value="">Pick a unit</option>
                      {['piece','pair','set','liter','kg','gram','ton','meter','cm','feet','yard','square meter','drum','bag','carton','box','roll','bucket','can','tin','gallon','pack','tray','sack'].map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </div>
                  <div className="inv-field">
                    <label className="inv-label">Unit cost (₦)</label>
                    <input type="number" min="0" placeholder="What it costs you" value={prodForm.unit_cost} onChange={(e) => setProdForm({ ...prodForm, unit_cost: e.target.value })} />
                  </div>
                  <div className="inv-field">
                    <label className="inv-label">Unit price (₦)</label>
                    <input type="number" min="0" placeholder="What customers pay" value={prodForm.unit_price} onChange={(e) => setProdForm({ ...prodForm, unit_price: e.target.value })} />
                  </div>
                </div>
                <div className="quick-actions">
                  <button className="btn-primary" onClick={saveProduct}>{prodForm.id ? 'Save changes' : 'Add product'}</button>
                  <button className="btn-ghost" onClick={() => { setProdView('list'); setProdForm(null); }}>Cancel</button>
                  {prodForm.id && <button className="btn-ghost" style={{ color: '#c0392b' }} onClick={deleteProduct}><Icon name="trash" size={14} /> Delete</button>}
                </div>
              </div>
            ) : (
              <>
                <div className="kpis">
                  <div className="kpi"><div className="label">Stock value (cost)</div><div className="value">{fmt(stockValue)}</div></div>
                  <div className="kpi"><div className="label">Stock value (price)</div><div className="value">{fmt(sellValue)}</div></div>
                  <div className="kpi"><div className="label">Raw material value (cost)</div><div className="value">{fmt(rawValue)}</div></div>
                  <div className="kpi"><div className="label">Low-stock alerts</div><div className="value">{lowCount}</div></div>
                  <div className="kpi"><div className="label">SKUs tracked</div><div className="value">{products.length}</div></div>
                </div>
                <div className="dept-pills">
                  <button className={`pill ${invTab === 'stock' ? 'active' : ''}`} onClick={() => setInvTab('stock')}>Stock</button>
                  <button className={`pill ${invTab === 'movements' ? 'active' : ''}`} onClick={async () => { setInvTab('movements'); setMovements((await api('/stock/movements?days=30')).rows); }}>Movements</button>
                  <button className={`pill ${invTab === 'digest' ? 'active' : ''}`} onClick={async () => { setInvTab('digest'); setDigest((await api(`/ai/inventory-digest?period=${digestPeriod}`)).digest); }}>AI Digest</button>
                </div>
                {invTab === 'stock' && (stockInForm ? (
                  <div className="card">
                    <h3><Icon name="down" size={14} /> Stock in, new stock received</h3>
                    <label className="inv-label">Product</label>
                    <select value={stockInForm.product_id} onChange={(e) => setStockInForm({ ...stockInForm, product_id: e.target.value })}>
                      <option value="">Select product…</option>
                      {products.map((p) => <option key={p.id} value={p.id}>{p.name} (now: {p.stock})</option>)}
                    </select>
                    <div className="inv-item-row">
                      <div className="inv-field">
                        <label className="inv-label">Quantity added</label>
                        <input type="number" min="1" placeholder="e.g. 20" value={stockInForm.qty} onChange={(e) => setStockInForm({ ...stockInForm, qty: e.target.value })} />
                      </div>
                      <div className="inv-field">
                        <label className="inv-label">Note</label>
                        <input placeholder="Supplier / waybill…" value={stockInForm.note} onChange={(e) => setStockInForm({ ...stockInForm, note: e.target.value })} />
                      </div>
                    </div>
                    <div className="quick-actions">
                      <button className="btn-primary" onClick={async () => {
                        if (!stockInForm.product_id || !(Number(stockInForm.qty) > 0)) { alert('Pick a product and enter a quantity'); return; }
                        await api('/stock/in', { method: 'POST', body: JSON.stringify(stockInForm) });
                        setStockInForm(null);
                        const p = await api('/products'); setProducts(p.products); setStockValue(p.stock_value); setLowCount(p.low_count);
                      }}>Add stock</button>
                      <button className="btn-ghost" onClick={() => setStockInForm(null)}>Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div className="card">
                    <div className="inv-head"><h3><Icon name="package" size={14} /> Inventory</h3><div><button className="btn-ghost sm" onClick={() => setStockInForm({ product_id: '', qty: 1, note: '' })}><Icon name="down" size={14} /> Stock in</button> <button className="btn-primary sm" onClick={() => openNewProduct(invTypeFilter === 'raw_material' ? 'raw_material' : 'finished')}>+ Add {invTypeFilter === 'raw_material' ? 'raw material' : 'product'}</button></div></div>
                    {alerts.filter((a) => !a.ack).length > 0 && (
                      <div className="pay-block" style={{ marginBottom: 10 }}>
                        <b>🚨 Open low-stock alerts ({alerts.filter((a) => !a.ack).length})</b>
                        {alerts.filter((a) => !a.ack).slice(0, 5).map((a) => (
                          <div key={a.id} className="ledger-row">
                            <div className="thread-info"><b>{a.product_name}</b><span>{a.kind === 'raw_material' ? 'raw material' : 'product'} at {a.stock}, minimum {a.threshold}</span></div>
                            <button className="btn-primary sm" onClick={async () => { await api(`/low-stock-alerts/${a.id}/ack`, { method: 'POST', body: JSON.stringify({}) }); refreshAlerts(); }}>Acknowledge</button>
                          </div>
                        ))}
                        <p className="muted">Zuri keeps reminding this department's chat and staff every 3 hours until acknowledged or stock recovers.</p>
                      </div>
                    )}
                    <div className="dept-pills">
                      <button className={`pill ${invTypeFilter === 'all' ? 'active' : ''}`} onClick={() => setInvTypeFilter('all')}>All</button>
                      <button className={`pill ${invTypeFilter === 'finished' ? 'active' : ''}`} onClick={() => setInvTypeFilter('finished')}>Products</button>
                      <button className={`pill ${invTypeFilter === 'raw_material' ? 'active' : ''}`} onClick={() => setInvTypeFilter('raw_material')}>Raw materials</button>
                    </div>
                    {products.filter((p) => invTypeFilter === 'all' || (p.type || 'finished') === invTypeFilter).map((p) => (
                      <div key={p.id} className="inv-row">
                        <div className="thread-ava"><Icon name="package" size={14} /></div>
                        <div className="thread-info">
                          <b>{p.name}{(p.type || 'finished') === 'raw_material' && <span className="chip low" style={{ marginLeft: 6 }}>raw</span>}</b>
                          <span>{p.sku} · {p.category}{p.unit_of_measure ? ` · per ${p.unit_of_measure}` : ''} · alert at {p.low_stock_at}</span>
                        </div>
                        <div className="inv-right">
                          <div className="inv-amt">{p.stock} units</div>
                          {(p.low || Number(p.stock) <= Number(p.low_stock_at)) && <span className="chip low">LOW</span>}
                          <button className="btn-ghost sm" onClick={() => openEditProduct(p)}><Icon name="pencil" size={14} /> Edit</button>
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
                {invTab === 'movements' && (
                  <div className="card">
                    <div className="inv-head"><h3><Icon name="repeat" size={14} /> Stock movements, last 30 days</h3>
                      <div>
                        <button className="btn-ghost sm" onClick={async () => setMovements((await api('/stock/movements?days=30')).rows)}>All</button>
                        <button className="btn-ghost sm" onClick={async () => setMovements((await api('/stock/movements?days=30&direction=in')).rows)}>In only</button>
                        <button className="btn-ghost sm" onClick={async () => setMovements((await api('/stock/movements?days=30&direction=out')).rows)}>Out only</button>
                      </div>
                    </div>
                    {movements.length === 0 && <p className="muted">No movements recorded yet.</p>}
                    {movements.map((m) => (
                      <div key={m.id} className="inv-row">
                        <div className="thread-ava">{m.direction === 'in' ? <Icon name="down" size={16} /> : <Icon name="up" size={16} />}</div>
                        <div className="thread-info">
                          <b>{m.product_name}</b>
                          <span>{m.direction === 'in' ? '+' : '−'}{m.qty} · {m.reason}{m.ref_type && m.ref_id ? ` · ${m.ref_type} #${m.ref_id}` : ''}{m.note ? ' · ' + m.note : ''}</span>
                        </div>
                        <div className="inv-right muted" style={{ fontSize: 12 }}>{(m.created_at || '').slice(0, 16)}{m.by_name ? ' · ' + m.by_name : ''}</div>
                      </div>
                    ))}
                  </div>
                )}
                {invTab === 'digest' && (
                  <div className="card">
                    <h3><Icon name="chart" size={14} /> AI Inventory Digest</h3>
                    <div className="dept-pills">
                      {[['daily', 'Today'], ['weekly', 'Week'], ['monthly', 'Month'], ['quarterly', 'Quarter'], ['biannual', 'Half-year'], ['year', 'Year-end']].map(([k, label]) => (
                        <button key={k} className={`pill ${digestPeriod === k ? 'active' : ''}`} onClick={async () => { setDigestPeriod(k); setDigest((await api(`/ai/inventory-digest?period=${k}`)).digest); }}>{label}</button>
                      ))}
                    </div>
                    {!digest && <button className="btn-primary" onClick={async () => setDigest((await api(`/ai/inventory-digest?period=${digestPeriod}`)).digest)}>Generate digest</button>}
                    {digest && (
                      <div className="report">
                        <h3 style={{ marginTop: 10 }}>{digest.label}: +{digest.added} in · −{digest.sold} out</h3>
                        <ul className="ads-list">
                          <li>{digest.skus} SKUs tracked · stock value {fmt(digest.stock_value)} (cost)</li>
                          <li>{digest.low_count} low-stock item{digest.low_count === 1 ? '' : 's'} needing reorder</li>
                          {digest.negatives.length > 0 && <li style={{ color: '#c0392b' }}><Icon name="alert" size={14} /> Negative stock: {digest.negatives.join(', ')}</li>}
                        </ul>
                        {digest.additions.length > 0 && <b style={{ display: 'block', marginTop: 8 }}><Icon name="down" size={14} /> Added</b>}
                        {digest.additions.map((a, i) => <div key={i} className="inv-line muted"><span>{a.product}</span><span>+{a.qty}</span></div>)}
                        {digest.sold_items.length > 0 && <b style={{ display: 'block', marginTop: 8 }}><Icon name="up" size={14} /> Sold</b>}
                        {digest.sold_items.map((s, i) => <div key={i} className="inv-line muted"><span>{s.product}</span><span>−{s.qty}</span></div>)}
                        {digest.low_items.length > 0 && <b style={{ display: 'block', marginTop: 8 }}><Icon name="alert" size={14} /> Low stock</b>}
                        {digest.low_items.map((l, i) => <div key={i} className="inv-line muted"><span>{l.product}</span><span>{l.stock} left (alert at {l.alert_at})</span></div>)}
                      </div>
                    )}
                  </div>
                )}
              </>
            ))}

            {dept === 'product' && (prodView === 'form' && prodForm ? (
              <div className="card">
                <h3>{prodForm.id ? 'Edit product' : (prodForm.type === 'raw_material' ? 'Add raw material' : 'Add product')}</h3>
                <label className="inv-label">Product name</label>
                <input placeholder="e.g. Emulsion Paint, Ocean Blue 20L" value={prodForm.name} onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })} />
                <div className="inv-item-row">
                  <div className="inv-field">
                    <label className="inv-label">Item type</label>
                    <select value={prodForm.type || 'finished'} onChange={(e) => setProdForm({ ...prodForm, type: e.target.value })}>
                      <option value="finished">Finished product</option>
                      <option value="raw_material">Raw material</option>
                    </select>
                  </div>
                  <div className="inv-field">
                    <label className="inv-label">SKU (stock code)</label>
                    <input placeholder="e.g. P-EMU-4L" value={prodForm.sku} onChange={(e) => setProdForm({ ...prodForm, sku: e.target.value })} />
                  </div>
                </div>
                <div className="inv-field">
                  <label className="inv-label">Category</label>
                  <input placeholder="e.g. Emulsion, Gloss, Primer" value={prodForm.category} onChange={(e) => setProdForm({ ...prodForm, category: e.target.value })} />
                </div>
                <div className="inv-item-row">
                  <div className="inv-field">
                    <label className="inv-label">Stock quantity</label>
                    <input type="number" min="0" placeholder="Units in store" value={prodForm.stock} onChange={(e) => setProdForm({ ...prodForm, stock: e.target.value })} />
                  </div>
                  <div className="inv-field">
                    <label className="inv-label">Low-stock alert at</label>
                    <input type="number" min="0" placeholder="Warn me below this" value={prodForm.low_stock_at} onChange={(e) => setProdForm({ ...prodForm, low_stock_at: e.target.value })} />
                  </div>
                </div>
                <div className="inv-item-row">
                  <div className="inv-field">
                    <label className="inv-label">Unit of measure</label>
                    <select value={prodForm.unit_of_measure || ''} onChange={(e) => setProdForm({ ...prodForm, unit_of_measure: e.target.value })}>
                      <option value="">Pick a unit</option>
                      {['piece','pair','set','liter','kg','gram','ton','meter','cm','feet','yard','square meter','drum','bag','carton','box','roll','bucket','can','tin','gallon','pack','tray','sack'].map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </div>
                  <div className="inv-field">
                    <label className="inv-label">Unit cost (₦)</label>
                    <input type="number" min="0" placeholder="What it costs you" value={prodForm.unit_cost} onChange={(e) => setProdForm({ ...prodForm, unit_cost: e.target.value })} />
                  </div>
                  <div className="inv-field">
                    <label className="inv-label">Unit price (₦)</label>
                    <input type="number" min="0" placeholder="What customers pay" value={prodForm.unit_price} onChange={(e) => setProdForm({ ...prodForm, unit_price: e.target.value })} />
                  </div>
                </div>
                <div className="quick-actions">
                  <button className="btn-primary" onClick={saveProduct}>{prodForm.id ? 'Save changes' : 'Add product'}</button>
                  <button className="btn-ghost" onClick={() => { setProdView('list'); setProdForm(null); }}>Cancel</button>
                  {prodForm.id && <button className="btn-ghost" style={{ color: '#c0392b' }} onClick={deleteProduct}><Icon name="trash" size={14} /> Delete</button>}
                </div>
              </div>
            ) : (
              <div className="card">
                <div className="inv-head"><h3><Icon name="tag" size={14} /> Product Catalog</h3><button className="btn-primary sm" onClick={openNewProduct}>+ Add product</button></div>
                {products.length === 0 && (
                  <div className="empty-coach">
                    <div className="empty-coach-icon">📦</div>
                    <b>No products yet</b>
                    <p className="muted">Products power your invoices and inventory: add a name, price and stock level once, then every invoice picks from this list automatically.</p>
                    <button className="btn-primary sm" onClick={openNewProduct}>+ Add product</button>
                  </div>
                )}
                {products.map((p) => (
                  <div key={p.id} className="prod">
                    <div className="ticket-info"><b>{p.name}</b><span>{p.sku} · {p.category}</span></div>
                    <div className="prod-meta">
                      <div><span className="muted">Stock</span> {p.stock}</div>
                      <div><span className="muted">Price</span> {fmt(p.unit_price)}</div>
                      <div><span className="muted">Margin</span> {p.margin}%</div>
                    </div>
                    <button className="btn-ghost sm" onClick={() => openEditProduct(p)}><Icon name="pencil" size={14} /></button>
                  </div>
                ))}
              </div>
            ))}
            {dept === 'hr' && hr && (
              <>
                <div className="kpis">
                  <div className="kpi"><div className="label">Headcount</div><div className="value">{hr.stats.headcount}</div></div>
                  <div className="kpi"><div className="label">Monthly payroll</div><div className="value">{fmt(hr.stats.monthly_payroll)}</div></div>
                  <div className="kpi"><div className="label">Pension (monthly)</div><div className="value">{fmt(hr.stats.monthly_pension)}</div></div>
                  <div className="kpi"><div className="label">Pending advances</div><div className="value">{fmt(hr.stats.pending_advances)}</div><div className="sub">{hr.stats.pending_advance_count} requests</div></div>
                </div>
                <div className="card">
                  <div className="inv-head">
                    <div className="dept-pills" style={{ marginBottom: 0 }}>
                      {[['staff', `Staff (${hr.staff.length})`], ['advances', `Advances (${hr.advances.length})`], ['leaves', `Leave (${hr.leaves.length})`], ['commissions', 'Commissions'], ['payroll', 'Payroll'], ['attendance', 'Attendance'], ['remit', 'Statutory'], ['roster', 'Roster']].map(([k, label]) => (
                        <button key={k} className={`pill ${hrTab === k ? 'active' : ''}`} onClick={() => setHrTab(k)}>{label}</button>
                      ))}
                    </div>
                    {!isGuest && hrTab === 'staff' && <button className="btn-primary sm" onClick={() => setHrForm({ id: null, name: '', email: '', phone: '', department: 'sales', role: '', salary: 0, bank: '', pension_rate: 8, hmo_plan: '', onboarding: 'invited', next_of_kin: '', password: '' })}>+ Add staff</button>}
                    {!isGuest && hrTab === 'advances' && <button className="btn-primary sm" onClick={() => setAdvForm({ staff_id: '', amount: '', reason: '' })}>+ New advance</button>}
                    {!isGuest && hrTab === 'leaves' && <button className="btn-primary sm" onClick={() => setLeaveForm({ staff_id: '', type: 'annual', start_date: '', end_date: '' })}>+ New leave</button>}
                    {!isGuest && hrTab === 'payroll' && <button className="btn-primary sm" onClick={async () => {
                      const period = new Date().toISOString().slice(0, 7);
                      await api('/payroll/runs', { method: 'POST', body: JSON.stringify({ period }) });
                      setPayrollRuns((await api('/payroll/runs')).runs);
                    }}>Run payroll (this month)</button>}
                  </div>

                  {hrForm && (
                    <div className="hr-form">
                      <h3 style={{ marginTop: 8 }}>{hrForm.id ? '✏️ Edit staff' : '➕ Add staff'}</h3>
                      <div className="inv-item-row">
                        <input placeholder="Full name" value={hrForm.name} onChange={(e) => setHrForm({ ...hrForm, name: e.target.value })} />
                        <input placeholder="Email" value={hrForm.email} onChange={(e) => setHrForm({ ...hrForm, email: e.target.value })} />
                      </div>
                      <div className="inv-item-row">
                        <input placeholder="Phone" value={hrForm.phone} onChange={(e) => setHrForm({ ...hrForm, phone: e.target.value })} />
                        <select value={hrForm.department} onChange={(e) => setHrForm({ ...hrForm, department: e.target.value })}>
                          <option value="sales">Sales</option>
                          <option value="support">Support</option>
                          <option value="inventory">Inventory</option>
                          <option value="hr">HR</option>
                          <option value="account">Account</option>
                        </select>
                      </div>
                      <div className="inv-item-row">
                        <input placeholder="Role" value={hrForm.role} onChange={(e) => setHrForm({ ...hrForm, role: e.target.value })} />
                        <input type="number" placeholder="Salary ₦/month" value={hrForm.salary} onChange={(e) => setHrForm({ ...hrForm, salary: e.target.value })} />
                      </div>
                      <div className="inv-item-row">
                        <input placeholder="Bank" value={hrForm.bank} onChange={(e) => setHrForm({ ...hrForm, bank: e.target.value })} />
                        <input type="number" placeholder="Pension %" value={hrForm.pension_rate} onChange={(e) => setHrForm({ ...hrForm, pension_rate: e.target.value })} />
                      </div>
                      <div className="inv-item-row">
                        <input placeholder="HMO plan" value={hrForm.hmo_plan} onChange={(e) => setHrForm({ ...hrForm, hmo_plan: e.target.value })} />
                        <select value={hrForm.onboarding} onChange={(e) => setHrForm({ ...hrForm, onboarding: e.target.value })}>
                          <option value="invited">Invited</option>
                          <option value="documents">Documents</option>
                          <option value="orientation">Orientation</option>
                          <option value="active">Active</option>
                        </select>
                      </div>
                      <div className="inv-item-row">
                        <input placeholder="Next of kin" value={hrForm.next_of_kin} onChange={(e) => setHrForm({ ...hrForm, next_of_kin: e.target.value })} />
                        <input placeholder="Login password (optional)" value={hrForm.password} onChange={(e) => setHrForm({ ...hrForm, password: e.target.value })} />
                      </div>
                      <div className="quick-actions">
                        <button className="btn-primary" onClick={async () => {
                          const { id, ...fields } = hrForm;
                          const body = JSON.stringify({ ...fields, password: fields.password || undefined });
                          if (id) await api(`/staff/${id}`, { method: 'PUT', body });
                          else await api('/staff', { method: 'POST', body });
                          setHr(await api('/hr-dashboard'));
                          setHrForm(null);
                        }}>{hrForm.id ? 'Save changes' : 'Add staff'}</button>
                        <button className="btn-ghost" onClick={() => setHrForm(null)}>Cancel</button>
                      </div>
                    </div>
                  )}

                  {advForm && (
                    <div className="hr-form">
                      <h3 style={{ marginTop: 8 }}><Icon name="plus" size={14} /> Salary advance</h3>
                      <select value={advForm.staff_id} onChange={(e) => setAdvForm({ ...advForm, staff_id: e.target.value })}>
                        <option value="">Select staff…</option>
                        {hr.staff.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.role}</option>)}
                      </select>
                      <div className="inv-item-row">
                        <input type="number" placeholder="Amount ₦" value={advForm.amount} onChange={(e) => setAdvForm({ ...advForm, amount: e.target.value })} />
                        <input placeholder="Reason" value={advForm.reason} onChange={(e) => setAdvForm({ ...advForm, reason: e.target.value })} />
                      </div>
                      <div className="quick-actions">
                        <button className="btn-primary" onClick={async () => {
                          await api('/salary-advances', { method: 'POST', body: JSON.stringify(advForm) });
                          setHr(await api('/hr-dashboard'));
                          setAdvForm(null);
                        }}>Request advance</button>
                        <button className="btn-ghost" onClick={() => setAdvForm(null)}>Cancel</button>
                      </div>
                    </div>
                  )}

                  {leaveForm && (
                    <div className="hr-form">
                      <h3 style={{ marginTop: 8 }}><Icon name="plus" size={14} /> Leave request</h3>
                      <select value={leaveForm.staff_id} onChange={(e) => setLeaveForm({ ...leaveForm, staff_id: e.target.value })}>
                        <option value="">Select staff…</option>
                        {hr.staff.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.role}</option>)}
                      </select>
                      <div className="inv-item-row">
                        <select value={leaveForm.type} onChange={(e) => setLeaveForm({ ...leaveForm, type: e.target.value })}>
                          <option value="annual">Annual</option>
                          <option value="sick">Sick</option>
                          <option value="maternity">Maternity</option>
                          <option value="paternity">Paternity</option>
                          <option value="unpaid">Unpaid</option>
                        </select>
                      </div>
                      <div className="inv-item-row">
                        <input type="date" value={leaveForm.start_date} onChange={(e) => setLeaveForm({ ...leaveForm, start_date: e.target.value })} />
                        <input type="date" value={leaveForm.end_date} onChange={(e) => setLeaveForm({ ...leaveForm, end_date: e.target.value })} />
                      </div>
                      <div className="quick-actions">
                        <button className="btn-primary" onClick={async () => {
                          await api('/leaves', { method: 'POST', body: JSON.stringify(leaveForm) });
                          setHr(await api('/hr-dashboard'));
                          setLeaveForm(null);
                        }}>Request leave</button>
                        <button className="btn-ghost" onClick={() => setLeaveForm(null)}>Cancel</button>
                      </div>
                    </div>
                  )}

                  {hrTab === 'staff' && hr.staff.map((s) => (
                    <div key={s.id} className="inv-row">
                      <div className={`thread-ava ava-c${s.id % 5}`}>{(s.name || '?')[0]}</div>
                      <div className="thread-info">
                        <b>{s.name} · {s.role}</b>
                        <span>{s.email} · {s.phone}</span>
                      </div>
                      <div className="inv-right">
                        <span className="chip closed">{s.department}</span>
                        <span className="chip draft">{s.onboarding}</span>
                        <div className="inv-amt">{fmt(s.salary)}/mo</div>
                        <button className="btn-ghost sm" onClick={() => setHrForm({ id: s.id, name: s.name, email: s.email || '', phone: s.phone || '', department: s.department, role: s.role, salary: s.salary, bank: s.bank || '', pension_rate: s.pension_rate, hmo_plan: s.hmo_plan || '', onboarding: s.onboarding, next_of_kin: s.next_of_kin || '', password: '' })}><Icon name="pencil" size={14} /></button>
                      </div>
                    </div>
                  ))}

                  {hrTab === 'advances' && hr.advances.map((a) => (
                    <div key={a.id} className="inv-row">
                      <div className="thread-ava"><Icon name="banknote" size={14} /></div>
                      <div className="thread-info">
                        <b>{a.name}</b>
                        <span>{a.reason} · {a.requested_at}</span>
                      </div>
                      <div className="inv-right">
                        <div className="inv-amt">{fmt(a.amount)}</div>
                        <span className={`chip ${a.status === 'pending' ? 'open' : a.status === 'approved' ? 'pending' : 'closed'}`}>{a.status}</span>
                        {a.status === 'pending' && <button className="btn-primary sm" onClick={async () => { await api(`/salary-advances/${a.id}`, { method: 'PUT', body: JSON.stringify({ status: 'approved' }) }); setHr(await api('/hr-dashboard')); }}>Approve</button>}
                        {a.status === 'approved' && <button className="btn-ghost sm" onClick={async () => { await api(`/salary-advances/${a.id}`, { method: 'PUT', body: JSON.stringify({ status: 'repaid' }) }); setHr(await api('/hr-dashboard')); }}>Mark repaid</button>}
                      </div>
                    </div>
                  ))}

                  {hrTab === 'leaves' && hr.leaves.map((l) => (
                    <div key={l.id} className="inv-row">
                      <div className="thread-ava"><Icon name="calendar" size={14} /></div>
                      <div className="thread-info">
                        <b>{l.name}, {l.type} leave</b>
                        <span>{l.start_date} → {l.end_date}</span>
                      </div>
                      <div className="inv-right">
                        <span className={`chip ${l.status === 'pending' ? 'open' : l.status === 'approved' ? 'closed' : 'low'}`}>{l.status}</span>
                        {l.status === 'pending' && (
                          <div className="quick-actions">
                            <button className="btn-primary sm" onClick={async () => { await api(`/leaves/${l.id}`, { method: 'PUT', body: JSON.stringify({ status: 'approved' }) }); setHr(await api('/hr-dashboard')); }}><Icon name="check" size={14} /></button>
                            <button className="btn-ghost sm" onClick={async () => { await api(`/leaves/${l.id}`, { method: 'PUT', body: JSON.stringify({ status: 'rejected' }) }); setHr(await api('/hr-dashboard')); }}><Icon name="x" size={14} /></button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}

                  {hrTab === 'commissions' && (
                    <>
                      <p className="muted">Commission = paid invoice value from each rep's customer accounts × their rate. Flows into payroll runs and payslips automatically.</p>
                      {commissions.map((c) => (
                        <div key={c.staff_id} className="inv-row">
                          <div className={`thread-ava ava-c${c.staff_id % 5}`}>{(c.name || '?')[0]}</div>
                          <div className="thread-info">
                            <b>{c.name} · {c.department}</b>
                            <span>rate</span>
                          </div>
                          <div className="inv-right">
                            <div className="inv-amt">{fmt(c.period.commission)}<span className="muted" style={{ fontSize: 10, fontWeight: 500 }}> this month</span></div>
                            <span className="muted" style={{ fontSize: 11 }}>{c.period.paid_invoices} paid inv · {fmt(c.period.sales_value)} · all-time {fmt(c.all_time.commission)}</span>
                            <div className="quick-actions" style={{ marginTop: 0 }}>
                              <input
                                type="number" min="0" step="0.5"
                                style={{ width: 74, padding: '5px 8px' }}
                                value={c.rate}
                                onChange={async (e) => {
                                  await api(`/staff/${c.staff_id}`, { method: 'PUT', body: JSON.stringify({ commission_rate: Number(e.target.value) }) });
                                  setCommissions((await api('/commissions')).rows);
                                }}
                              />%
                            </div>
                          </div>
                        </div>
                      ))}
                    </>
                  )}

                  {hrTab === 'payroll' && (
                    <>
                      {activeRun ? (
                        <>
                          <div className="convo-head" style={{ marginTop: 10 }}>
                            <button className="btn-ghost" onClick={() => setActiveRun(null)}><Icon name="chevL" size={12} /></button>
                            <div><b>{activeRun.run.period} payroll</b><span className="muted">{activeRun.run.status}</span></div>
                            <span className={`chip ${activeRun.run.status === 'paid' ? 'closed' : activeRun.run.status === 'approved' ? 'pending' : 'draft'}`}>{activeRun.run.status}</span>
                          </div>
                          <div className="kpis">
                            <div className="kpi"><div className="label">Gross</div><div className="value">{fmt(activeRun.run.total_gross)}</div></div>
                            <div className="kpi"><div className="label">Pension</div><div className="value">{fmt(activeRun.run.total_pension)}</div></div>
                            <div className="kpi"><div className="label">PAYE</div><div className="value">{fmt(activeRun.run.total_paye)}</div></div>
                            <div className="kpi"><div className="label">Net</div><div className="value">{fmt(activeRun.run.total_net)}</div></div>
                          </div>
                          {activeRun.payslips.map((p) => (
                            <div key={p.id} className="inv-row">
                              <div className="thread-ava"><Icon name="receipt" size={14} /></div>
                              <div className="thread-info">
                                <b>{p.name} · {p.role}</b>
                                <span>{p.department} · net {fmt(p.net)}</span>
                              </div>
                              <div className="inv-right">
                                <span className="muted" style={{ fontSize: 11 }}>gross {fmt(p.gross)}{p.commission > 0 ? ` + comm ${fmt(p.commission)}` : ''}</span>
                                <span className="muted" style={{ fontSize: 11 }}>pension −{fmt(p.pension)} · PAYE −{fmt(p.paye)}</span>
                                <button className="btn-ghost sm" onClick={async () => {
                                  const res = await fetch(`${API}/payslips/${p.id}/pdf`, { headers: { Authorization: `Bearer ${localStorage.getItem(tokenKey)}` } });
                                  const blob = await res.blob();
                                  const url = URL.createObjectURL(blob);
                                  const a = document.createElement('a');
                                  a.href = url; a.download = `Payslip-${p.name}.pdf`;
                                  document.body.appendChild(a); a.click(); a.remove();
                                  URL.revokeObjectURL(url);
                                }}><Icon name="download" size={14} /> PDF</button>
                              </div>
                            </div>
                          ))}
                          <div className="quick-actions">
                            {activeRun.run.status === 'draft' && <button className="btn-primary" onClick={async () => { const d = await api(`/payroll/runs/${activeRun.run.id}`, { method: 'PUT', body: JSON.stringify({ status: 'approved' }) }); setActiveRun({ ...activeRun, run: d.run }); setPayrollRuns((await api('/payroll/runs')).runs); }}>Approve payroll</button>}
                            {activeRun.run.status === 'approved' && <button className="btn-primary" onClick={async () => { const d = await api(`/payroll/runs/${activeRun.run.id}`, { method: 'PUT', body: JSON.stringify({ status: 'paid' }) }); setActiveRun({ ...activeRun, run: d.run }); setPayrollRuns((await api('/payroll/runs')).runs); setRemit(await api('/remittances')); }}>Mark as paid <Icon name="check" size={14} /></button>}
                            <button className="btn-ghost" onClick={async () => {
                              const res = await fetch(`${API}/payroll/runs/${activeRun.run.id}/journal.csv`, { headers: { Authorization: `Bearer ${localStorage.getItem(tokenKey)}` } });
                              const blob = await res.blob();
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement('a');
                              a.href = url; a.download = `payroll-journal-${activeRun.run.period}.csv`;
                              document.body.appendChild(a); a.click(); a.remove();
                              URL.revokeObjectURL(url);
                            }}><Icon name="download" size={14} /> Journal CSV (accountant)</button>
                          </div>
                        </>
                      ) : (
                        <>
                          {payrollRuns.length === 0 && <p className="muted">No payroll runs yet, run this month's payroll to generate payslips.</p>}
                          {payrollRuns.map((r) => (
                            <div key={r.id} className="inv-row" onClick={async () => setActiveRun(await api(`/payroll/runs/${r.id}`))}>
                              <div className="thread-ava"><Icon name="banknote" size={14} /></div>
                              <div className="thread-info">
                                <b>{r.period} payroll run</b>
                                <span>net {fmt(r.total_net)} · created {r.created_at.slice(0, 10)}</span>
                              </div>
                              <div className="inv-right">
                                <span className={`chip ${r.status === 'paid' ? 'closed' : r.status === 'approved' ? 'pending' : 'draft'}`}>{r.status}</span>
                              </div>
                            </div>
                          ))}
                        </>
                      )}
                    </>
                  )}

                  {hrTab === 'attendance' && (
                    <>
                      <p className="muted">Today's attendance, staff clock in from their portal or you can do it for them.</p>
                      {hr.staff.map((s) => {
                        const row = attendance.find((a) => a.staff_id === s.id);
                        return (
                          <div key={s.id} className="inv-row">
                            <div className={`thread-ava ava-c${s.id % 5}`}>{(s.name || '?')[0]}</div>
                            <div className="thread-info">
                              <b>{s.name}</b>
                              <span>{row?.clock_in ? `In: ${row.clock_in}${row?.clock_out ? ` · Out: ${row.clock_out}` : ''}` : 'Not clocked in'}</span>
                            </div>
                            <div className="inv-right">
                              {!row?.clock_in ? (
                                <button className="btn-primary sm" onClick={async () => { await api('/attendance/clock-in', { method: 'POST', body: JSON.stringify({ staff_id: s.id }) }); setAttendance((await api('/attendance')).attendance); }}>Clock in</button>
                              ) : !row.clock_out ? (
                                <button className="btn-ghost sm" onClick={async () => { await api('/attendance/clock-out', { method: 'POST', body: JSON.stringify({ staff_id: s.id }) }); setAttendance((await api('/attendance')).attendance); }}>Clock out</button>
                              ) : (
                                <span className="chip closed">done</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </>
                  )}
                  {hrTab === 'remit' && remit && (
                    <>
                      <div className="kpis">
                        <div className="kpi"><div className="label">Pending obligations</div><div className="value">{remit.pending_count}</div></div>
                        <div className="kpi"><div className="label">Pending total</div><div className="value">{fmt(remit.pending_total)}</div></div>
                        <div className="kpi"><div className="label">Next due</div><div className="value" style={{ fontSize: 16 }}>{remit.next_due ? `${remit.next_due.type.toUpperCase()} · ${remit.next_due.due_date}` : ', '}</div></div>
                      </div>
                      <p className="muted">Filing calendar: PAYE due by the 10th of the following month · pension (staff 8% + employer 10%) due ~7 days after salary payment.</p>
                      {remit.remittances.map((r) => (
                        <div key={r.id} className="inv-row">
                          <div className="thread-ava">{r.type === 'paye' ? <Icon name="building" size={16} /> : <Icon name="shield" size={16} />}</div>
                          <div className="thread-info">
                            <b>{r.type.toUpperCase()}, {r.period}</b>
                            <span>due {r.due_date}{r.due_date < new Date().toISOString().slice(0, 10) && r.status === 'pending' ? ' · OVERDUE' : ''}</span>
                          </div>
                          <div className="inv-right">
                            <div className="inv-amt">{fmt(r.amount)}</div>
                            {r.status === 'pending' ? (
                              <button className="btn-primary sm" onClick={async () => { await api(`/remittances/${r.id}`, { method: 'PUT', body: JSON.stringify({ status: 'paid' }) }); setRemit(await api('/remittances')); }}>Mark paid</button>
                            ) : (
                              <span className="chip closed">paid</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </>
                  )}

                  {hrTab === 'roster' && (
                    <>
                      <p className="muted">Next 7 days, pick each staff member's shift.</p>
                      {[0, 1, 2, 3, 4, 5, 6].map((d) => {
                        const date = new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
                        const label = new Date(Date.now() + d * 864e5).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
                        return (
                          <div key={date} className="roster-day">
                            <b className="roster-date">{label}</b>
                            {hr.staff.map((s) => {
                              const row = shifts.find((sh) => sh.staff_id === s.id && sh.date === date);
                              return (
                                <div key={s.id} className="roster-row">
                                  <span>{s.name.split(' ')[0]}</span>
                                  <select
                                    value={row?.shift || 'morning'}
                                    onChange={async (e) => {
                                      await api('/shifts', { method: 'PUT', body: JSON.stringify({ staff_id: s.id, date, shift: e.target.value }) });
                                      setShifts((await api('/shifts')).shifts);
                                    }}
                                  >
                                    <option value="morning"><Icon name="clock" size={14} /> Morning</option>
                                    <option value="afternoon"><Icon name="clock" size={14} /> Afternoon</option>
                                    <option value="night"><Icon name="clock" size={14} /> Night</option>
                                    <option value="off"><Icon name="clock" size={14} /> Off</option>
                                  </select>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })}
                    </>
                  )}
                  {hr.staff.length === 0 && <p className="muted">No staff yet, add your first team member.</p>}
                </div>
              </>
            )}

          </>
        )}

            {view === 'profile' && account && (
              <div className="card">
                <h3><Icon name="user" size={14} /> Profile</h3>
                {account.profile_checklist && !account.profile_complete && (
                  <div className="tier-box" style={{ marginBottom: 10 }}>
                    <b>Business profile checklist ({account.profile_checklist.filter((i) => i.done).length} of {account.profile_checklist.length})</b>
                    <p className="muted" style={{ fontSize: 12 }}>These details appear on your invoices. Fill them in and each one ticks off as you save.</p>
                    {account.profile_checklist.map((i) => (
                      <div key={i.key} className={`onboard-step ${i.done ? 'done' : ''}`} style={{ marginTop: 6 }}>
                        <span className="onboard-check">{i.done ? '✓' : '○'}</span>
                        <div className="thread-info"><b>{i.label}</b><span>{i.hint}</span></div>
                      </div>
                    ))}
                  </div>
                )}
                {!isGuest && !me?.dept ? (
                  <div className="inv-item-row">
                    <div className="inv-field">
                      <label className="inv-label">Company name</label>
                      <input placeholder="e.g. Prime Facilities Ltd" defaultValue={account.user.business_name} onBlur={async (e) => { await api('/org/profile', { method: 'PUT', body: JSON.stringify({ business_name: e.target.value }) }); refreshAccount(); }} />
                    </div>
                  </div>
                ) : (
                  <div className="inv-line"><span>Business</span><span>{account.user.business_name || ', '}</span></div>
                )}
                <div className="inv-line"><span>Owner</span><span>{account.user.name}</span></div>
                <div className="inv-line"><span>Email</span><span>{account.user.email}</span></div>
                {orgProfile && (
                  <div className="tier-box">
                    <div className="profile-logo-row">
                      {orgProfile.logo_url ? <img className="profile-logo" src={orgLogoSrc(orgProfile.logo_url)} alt="logo" /> : <div className="profile-logo empty">Logo</div>}
                      <div style={{ flex: 1 }}>
                        <b>Company logo</b>
                        <p className="muted" style={{ margin: '2px 0 0' }}>Shows on your invoices and across the app.</p>
                      </div>
                      {!isGuest && !me?.dept && (
                        <label className="logo-upload sm">
                          <Icon name="file" size={12} /> {orgProfile.logo_url ? 'Change' : 'Upload'}
                          <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            const fr = new FileReader();
                            fr.onload = () => setLogoPicked({ url: fr.result, name: f.name });
                            fr.readAsDataURL(f);
                          }} />
                        </label>
                      )}
                    </div>
                    {!isGuest && !me?.dept && (
                      <p className="muted" style={{ fontSize: 11, margin: '6px 0 0' }}>PNG, JPG or WebP · any shape or size · 500×500 or larger looks sharpest · your logo keeps its own shape, never distorted or stretched</p>
                    )}
                    {logoPicked && !isGuest && !me?.dept && (
                      <div className="logo-preview-wrap">
                        <div className="logo-preview-box">
                          <span className="muted" style={{ fontSize: 10 }}>In the app</span>
                          <img className="logo-mark-img big" src={logoPicked.url} alt="preview" />
                        </div>
                        <div className="logo-preview-box">
                          <span className="muted" style={{ fontSize: 10 }}>On your invoice</span>
                          <div className="invoice-pill-preview"><img src={logoPicked.url} alt="preview" /></div>
                        </div>
                        <div className="logo-preview-actions">
                          <button className="btn-primary sm" onClick={async () => {
                            await api('/org/logo', { method: 'POST', body: JSON.stringify({ logo_data_url: logoPicked.url }) });
                            setOrgProfile((await api('/org/profile')).profile);
                            setLogoPicked(null);
                            refreshAccount();
                          }}><Icon name="check" size={13} /> Use this logo</button>
                          <button className="btn-ghost sm" onClick={() => setLogoPicked(null)}>Cancel</button>
                        </div>
                      </div>
                    )}
                    {!isGuest && !me?.dept ? (
                      <div className="quick-form" style={{ paddingTop: 8 }}>
                        <input placeholder="Address" defaultValue={orgProfile.address} onBlur={async (e) => { await api('/org/profile', { method: 'PUT', body: JSON.stringify({ address: e.target.value }) }); refreshAccount(); }} />
                        <input placeholder="Phone" defaultValue={orgProfile.phone} onBlur={async (e) => { await api('/org/profile', { method: 'PUT', body: JSON.stringify({ phone: e.target.value }) }); refreshAccount(); }} />
                        <input placeholder="Bank name" defaultValue={orgProfile.bank_name} onBlur={async (e) => { await api('/org/profile', { method: 'PUT', body: JSON.stringify({ bank_name: e.target.value }) }); refreshAccount(); }} />
                        <input placeholder="Account number" defaultValue={orgProfile.account_number} onBlur={async (e) => { await api('/org/profile', { method: 'PUT', body: JSON.stringify({ account_number: e.target.value }) }); refreshAccount(); }} />
                        <span className="muted" style={{ fontSize: 11 }}>Edits save when you leave each field.</span>
                      </div>
                    ) : (
                      <div className="inv-line"><span>Address</span><span>{orgProfile.address || ', '}</span></div>
                    )}
                  </div>
                )}
                <div className="inv-line"><span>Plan</span><span className="chip closed">{tierData ? `${tierData.label} · ${tierData.price}` : account.plan}</span></div>
                {tierData && (
                  <div className="tier-box">
                    <div className="inv-line"><span>Staff</span><span>{tierData.usage.staff}{tierData.staff_cap > 0 ? ` of ${tierData.staff_cap}` : ' · unlimited'}</span></div>
                    <div className="inv-line"><span>Contacts</span><span>{tierData.usage.contacts}{tierData.contact_cap > 0 ? ` of ${tierData.contact_cap.toLocaleString()}` : ' · unlimited'}</span></div>
                    <div className="inv-line"><span>Inbox channels</span><span>{(tierData.channels || []).map((c) => c === 'whatsapp' ? 'WhatsApp' : c === 'instagram' ? 'Instagram' : c === 'messenger' ? 'Messenger' : c === 'tiktok' ? 'TikTok' : 'Email').join(', ')}</span></div>
                    {tierData.tier !== 'scale' && <p className="muted">Need more? Upgrade to unlock extra channels, inventory, wallet and more seats.</p>}
                  </div>
                )}
                <h3 style={{ marginTop: 14 }}><Icon name="banknote" size={14} /> Billing</h3>
                {me.id === 1 && <div className="inv-line"><span>Conversion fees earned</span><span>{fmt(account.billing.fees_earned_ngn)}</span></div>}
                <div className="inv-line"><span>Receivables outstanding</span><span>{fmt(account.billing.receivables_ngn)}</span></div>
                <div className="inv-line"><span>Paid invoices (all time)</span><span>{fmt(account.billing.paid_total_ngn)}</span></div>
                <div className="inv-line"><span>Foreign-currency invoices</span><span>{account.billing.foreign_invoices}</span></div>
              </div>
            )}

            {view === 'settings' && (
              <div className="card">
                <h3><Icon name="sliders" size={16} /> Settings</h3>
                <h3 style={{ marginTop: 14 }}><Icon name="sliders" size={14} /> Storefront</h3>
                <p className="muted" style={{ fontSize: 12.5 }}>Share your public store link. Customers pick products, and a payment link is generated instantly.</p>
                <div className="quick-actions">
                  <button className="btn-ghost sm" onClick={() => { const url = `${window.location.origin}/store/${me.id}`; navigator.clipboard?.writeText(url); window.open(url, '_blank'); }}><Icon name="external" size={13} /> Open my store</button>
                </div>
                <h3 style={{ marginTop: 14 }}><Icon name="download" size={14} /> Data</h3>
                <p className="muted" style={{ fontSize: 12.5 }}>Your data is yours. Download it anytime.</p>
                <div className="quick-actions">
                  <button className="btn-ghost sm" onClick={() => downloadCsv('/export/contacts.csv')}><Icon name="download" size={13} /> Contacts CSV</button>
                  <button className="btn-ghost sm" onClick={() => downloadCsv('/export/invoices.csv')}><Icon name="download" size={13} /> Invoices CSV</button>
                  <button className="btn-ghost sm" onClick={() => downloadCsv('/export/ledger.csv')}><Icon name="download" size={13} /> Ledger CSV</button>
                </div>
                <h3 style={{ marginTop: 14 }}><Icon name="settings" size={14} /> Integrations</h3>
                <div className="inv-line">
                  <span>Paystack</span>
                  <span className={`chip ${account.integrations.paystack ? 'closed' : 'draft'}`}>{account.integrations.paystack ? 'live' : 'demo mode'}</span>
                </div>
                <div className="inv-line">
                  <span>WhatsApp Cloud API</span>
                  <span className={`chip ${account.integrations.whatsapp_cloud_api ? 'closed' : 'draft'}`}>{account.integrations.whatsapp_cloud_api ? 'connected' : 'not connected'}</span>
                </div>
                <div className="inv-line"><span>FX rates</span><span>{account.integrations.fx_source}</span></div>
                <div className="inv-line"><span>Conversion fee</span><span>{(account.integrations.currency_fee_rate * 100).toFixed(1)}% of foreign-currency payments</span></div>
                {[['whatsapp', 'WhatsApp Cloud API'], ['instagram', 'Instagram DMs'], ['messenger', 'Facebook Messenger'], ['tiktok', 'TikTok DMs']].map(([k, label]) => {
                  const st = k === 'whatsapp'
                    ? (account.integrations.whatsapp_cloud_api ? 'connected' : ((account.integrations.inbox_channels || []).find((c) => c.channel === k)?.status || 'disconnected'))
                    : (account.integrations.inbox_channels || []).find((c) => c.channel === k)?.status || 'disconnected';
                  return <div key={k} className="inv-line"><span>{label}</span><span className={`chip ${st === 'connected' ? 'low' : ''}`}>{st}</span></div>;
                })}
                {!isGuest && !me?.dept && (
                  <>
                    <h3 style={{ marginTop: 14 }}><Icon name="plus" size={14} /> Add staff</h3>
                    <p className="muted">Create a login for a new team member. The account lands in the live accounts sheet automatically.</p>
                    {staffAdd ? (
                      <div className="quick-form" style={{ flexWrap: 'wrap' }}>
                        <input placeholder="Full name" value={staffAdd.name} onChange={(e) => setStaffAdd({ ...staffAdd, name: e.target.value })} />
                        <input placeholder="Email" value={staffAdd.email} onChange={(e) => setStaffAdd({ ...staffAdd, email: e.target.value })} />
                        <select value={staffAdd.department} onChange={(e) => setStaffAdd({ ...staffAdd, department: e.target.value })}>
                          {['sales', 'support', 'inventory', 'hr', 'account'].map((d) => <option key={d} value={d}>{d}</option>)}
                        </select>
                        <input placeholder="Title (e.g. Field Rep)" value={staffAdd.role} onChange={(e) => setStaffAdd({ ...staffAdd, role: e.target.value })} />
                        <input placeholder="Password (min 8)" value={staffAdd.password} onChange={(e) => setStaffAdd({ ...staffAdd, password: e.target.value })} />
                        <button className="btn-primary sm" onClick={async () => {
                          if (!staffAdd.name || !staffAdd.email || !staffAdd.password || staffAdd.password.length < 8) { alert('Name, email and a password of 8+ characters are required.'); return; }
                          await api('/staff', { method: 'POST', body: JSON.stringify({ ...staffAdd, role: staffAdd.role || 'Staff' }) });
                          setStaffAdd(null);
                          alert(`Staff created.\nLogin: ${staffAdd.email}\nDepartment: ${staffAdd.department}\n\nThe account syncs to the live accounts sheet within 15 minutes.`);
                          setHr(await api('/hr-dashboard'));
                        }}><Icon name="check" size={13} /> Create staff</button>
                        <button className="btn-ghost sm" onClick={() => setStaffAdd(null)}>Cancel</button>
                      </div>
                    ) : (
                      <button className="btn-primary sm" onClick={() => setStaffAdd({ name: '', email: '', department: 'sales', role: '', password: '' })}><Icon name="plus" size={13} /> Add staff</button>
                    )}
                  </>
                )}
                {jwtPayload()?.platform_only && (
                  <>
                    <h3 style={{ marginTop: 14 }}><Icon name="shield" size={14} /> Platform console</h3>
                    <p className="muted">You sit above every organization: enter any org, reset passwords, control features. Every action is logged.</p>
                    <button className="btn-ghost sm" onClick={async () => setPlatformOrgs((await api('/platform/orgs')).orgs)}><Icon name="refresh" size={13} /> Load organizations</button>
                    {platformOrgs.map((o) => (
                      <div key={o.id} className="inv-line" style={{ alignItems: 'flex-start', flexDirection: 'column', gap: 6 }}>
                        <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between' }}>
                          <span><b>{o.business_name || o.email}</b> {o.is_guest ? <span className="chip draft">guest</span> : null}{o.id === jwtPayload()?.id ? <span className="chip closed">you</span> : null}</span>
                          <span className="muted" style={{ fontSize: 11 }}>{o.staff} staff · {o.contacts} contacts · {o.invoices} invoices</span>
                        </div>
                        <div className="quick-actions" style={{ marginTop: 0 }}>
                          {o.id !== jwtPayload()?.id && (
                            <button className="btn-ghost sm" onClick={async () => {
                              if (!window.confirm(`Sign in as ${o.business_name || o.email}? Your session switches to their account (2h). Audit logged.`)) return;
                              const r = await api('/platform/impersonate', { method: 'POST', body: JSON.stringify({ user_id: o.id }) });
                              localStorage.setItem(tokenKey, r.token);
                              location.reload();
                            }}><Icon name="right" size={13} /> Log in as this org</button>
                          )}
                          <button className="btn-ghost sm" onClick={async () => {
                            const np = window.prompt(`New password for ${o.business_name || o.email} (min 8 chars):`);
                            if (!np) return;
                            await api(`/platform/orgs/${o.id}/password`, { method: 'POST', body: JSON.stringify({ new_password: np }) });
                            alert('Password reset and audit-logged.');
                          }}><Icon name="settings" size={13} /> Reset password</button>
                          <button className="btn-ghost sm" onClick={async () => {
                            const feats = o.features || {};
                            const all = !Object.values(feats).some((v) => v === false);
                            const next = {};
                            for (const k of ['customers', 'inbox', 'invoices', 'followups', 'feedback', 'reports', 'ads', 'hr', 'pipeline', 'orders', 'chat']) next[k] = !all;
                            await api(`/platform/orgs/${o.id}/features`, { method: 'PUT', body: JSON.stringify({ features: { ...feats, ...next } }) });
                            setPlatformOrgs((await api('/platform/orgs')).orgs);
                          }}><Icon name="trend" size={13} /> {Object.values(o.features || {}).some((v) => v === false) ? 'Enable all features' : 'Disable all features'}</button>
                        </div>
                      </div>
                    ))}
                  </>
                )}
                <h3 style={{ marginTop: 14 }}><Icon name="settings" size={14} /> Feature access (who sees what)</h3>
                {isGuest ? (
                  <p className="muted">Feature access is managed by the organization owner, not available in guest mode.</p>
                ) : (
                  <>
                <p className="muted">Switch off any section and it disappears from every staff member's app instantly.</p>
                {[['customers', 'Customers'], ['inbox', 'WhatsApp Inbox'], ['invoices', 'Invoicing'], ['followups', 'Follow-ups'], ['feedback', 'Feedback'], ['reports', 'Reports'], ['ads', 'Ads Studio'], ['hr', 'HR'], ['pipeline', 'Pipeline'], ['orders', 'Orders'], ['chat', 'Team Chat'], ['wallet', 'Wallet'], ['expenses', 'Expenses']].map(([k, label]) => (
                  <div key={k} className="inv-line">
                    <span>{label}</span>
                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={orgFeats ? orgFeats[k] !== false : true}
                        onChange={async (e) => {
                          const next = { ...(orgFeats || {}), [k]: e.target.checked };
                          setOrgFeats(next);
                          await api('/org/features', { method: 'PUT', body: JSON.stringify({ features: next }) });
                        }}
                      />
                      <span className="slider" />
                    </label>
                  </div>
                ))}
                {hr && (
                  <>
                    <h3 style={{ marginTop: 14 }}><Icon name="users" size={14} /> Staff & departments</h3>
                    <p className="muted">Assign staff to a department, they only see what that department can access.</p>
                    {hr.staff.map((s) => (
                      <div key={s.id} className="inv-line">
                        <span>{s.name}</span>
                        <select
                          value={s.department}
                          onChange={async (e) => {
                            await api(`/staff/${s.id}`, { method: 'PUT', body: JSON.stringify({ department: e.target.value }) });
                            setHr(await api('/hr-dashboard'));
                          }}
                        >
                          <option value="sales">Sales</option>
                          <option value="support">Support</option>
                          <option value="inventory">Inventory</option>
                          <option value="hr">HR</option>
                          <option value="account">Account</option>
                        </select>
                      </div>
                    ))}
                  </>
                )}
              </>
            )}
              </div>
            )}

        {view === 'production' && (
          <div className="card">
            <div className="inv-head"><h3><Icon name="factory" size={14} /> Production</h3>{orgFeats?.production && !isGuest && <button className="btn-ghost sm" onClick={refreshProd}><Icon name="refresh" size={13} /> Refresh</button>}</div>
            {!orgFeats?.production ? (
              <div className="empty-coach">
                <div className="empty-coach-icon">🏭</div>
                <b>Production module: paid add-on</b>
                <p className="muted">For manufacturers: track raw materials, define recipes, and plan production runs. Orders that exceed stock automatically plan production. This module is available on request for an extra fee. Contact the Zoria Access team to activate it for your organization.</p>
              </div>
            ) : (
              <>
                {prodRunForm ? (
                  <div className="quick-form" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
                    <select value={prodRunForm.product_id || ''} onChange={(e) => setProdRunForm({ ...prodRunForm, product_id: e.target.value })}>
                      <option value="">Pick a finished product</option>
                      {products.filter((p) => (p.type || 'finished') === 'finished').map((p) => <option key={p.id} value={p.id}>{p.name} (stock {p.stock})</option>)}
                    </select>
                    <input type="number" placeholder="Quantity to produce" value={prodRunForm.qty || ''} onChange={(e) => setProdRunForm({ ...prodRunForm, qty: e.target.value })} />
                    <input placeholder="Note (optional)" value={prodRunForm.note || ''} onChange={(e) => setProdRunForm({ ...prodRunForm, note: e.target.value })} />
                    {(() => {
                      const recipe = prodRunForm.product_id ? ((prodData?.recipes || {})[prodRunForm.product_id] || []) : [];
                      const missing = prodRunForm.product_id && recipe.length === 0;
                      return (
                        <>
                          {missing && <span className="chip low" style={{ width: '100%' }}>⚠️ Recipe for this product is not complete. Production cannot run: add the raw materials and quantities below first.</span>}
                          <button className="btn-primary sm" disabled={missing} style={missing ? { opacity: 0.5 } : {}} onClick={async () => {
                            if (!prodRunForm.product_id || !(Number(prodRunForm.qty) > 0)) { alert('Pick a product and a quantity.'); return; }
                            try {
                              await api('/production', { method: 'POST', body: JSON.stringify({ product_id: Number(prodRunForm.product_id), qty: Number(prodRunForm.qty), note: prodRunForm.note }) });
                              setProdRunForm(null); refreshProd();
                            } catch (err) { alert(err.message); }
                          }}><Icon name="check" size={13} /> Plan run</button>
                        </>
                      );
                    })()}
                    <button className="btn-ghost sm" onClick={() => setProdRunForm(null)}>Cancel</button>
                  </div>
                ) : (
                  !isGuest && <button className="btn-primary sm" onClick={() => setProdRunForm({ product_id: '', qty: '', note: '' })}><Icon name="plus" size={13} /> Plan a production run</button>
                )}
                {(prodData?.production || []).length === 0 && <p className="muted" style={{ marginTop: 8 }}>No production runs yet. Planned runs appear here, and orders that exceed stock plan them automatically.</p>}
                {(prodData?.production || []).map((r) => (
                  <div key={r.id} className="ledger-row" style={{ alignItems: 'flex-start' }}>
                    <div className="thread-info">
                      <b>{r.product_name} × {r.qty}</b>
                      <span className={`chip ${r.status === 'done' ? 'closed' : r.status === 'in_progress' ? 'warn' : 'low'}`}>{r.status.replace('_', ' ')}</span>
                      <span>{r.note || ''}{r.components.length > 0 && ` · Recipe: ${r.components.map((c) => `${c.component_name} × ${c.qty * r.qty} (${c.component_stock} in stock)`).join(', ')}`}</span>
                    </div>
                    <div className="inv-right" style={{ flexDirection: 'row', gap: 6 }}>
                      {r.status === 'planned' && <button className="btn-ghost sm" onClick={async () => { await api(`/production/${r.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'in_progress' }) }); refreshProd(); }}>Start</button>}
                      {r.status !== 'done' && <button className="btn-primary sm" onClick={async () => {
                        try { await api(`/production/${r.id}/complete`, { method: 'POST', body: JSON.stringify({}) }); refreshProd(); }
                        catch (e) { alert(e.message); }
                      }}>Complete</button>}
                    </div>
                  </div>
                ))}
                <div className="pay-block" style={{ marginTop: 14 }}>
                  <div className="inv-head">
                    <h3><Icon name="archive" size={14} /> Recipes (what goes into each product)</h3>
                  </div>
                  {recipeFor === null ? (
                    <button className="btn-ghost sm" onClick={() => { setRecipeFor(''); setRecipeRows([]); }}><Icon name="plus" size={13} /> Edit a recipe</button>
                  ) : (
                    <div className="quick-form" style={{ flexWrap: 'wrap' }}>
                      <select value={recipeFor} onChange={(e) => { setRecipeFor(e.target.value); setRecipeRows([]); }}>
                        <option value="">Pick a finished product</option>
                        {products.filter((p) => (p.type || 'finished') === 'finished').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                      {recipeRows.map((row, i) => (
                        <div key={i} className="quick-form" style={{ width: '100%' }}>
                          <select value={row.component_id} onChange={(e) => setRecipeRows(recipeRows.map((x, j) => j === i ? { ...x, component_id: e.target.value } : x))}>
                            <option value="">Raw material</option>
                            {(prodData?.raw_materials || []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                          </select>
                          <input type="number" placeholder="Qty per unit" value={row.qty} onChange={(e) => setRecipeRows(recipeRows.map((x, j) => j === i ? { ...x, qty: e.target.value } : x))} />
                          <button className="btn-ghost sm" onClick={() => setRecipeRows(recipeRows.filter((x, j) => j !== i))}>Remove</button>
                        </div>
                      ))}
                      <button className="btn-ghost sm" onClick={() => setRecipeRows([...recipeRows, { component_id: '', qty: '' }])}>+ Add material</button>
                      <button className="btn-primary sm" onClick={async () => {
                        if (!recipeFor) { alert('Pick a product first.'); return; }
                        const comps = recipeRows.filter((x) => x.component_id && Number(x.qty) > 0).map((x) => ({ component_id: Number(x.component_id), qty: Number(x.qty) }));
                        await api(`/products/${recipeFor}/components`, { method: 'PUT', body: JSON.stringify({ components: comps }) });
                        alert('Recipe saved.');
                        setRecipeFor(null); setRecipeRows([]); refreshProd();
                      }}><Icon name="check" size={13} /> Save recipe</button>
                      <button className="btn-ghost sm" onClick={() => { setRecipeFor(null); setRecipeRows([]); }}>Cancel</button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {view === 'pipeline' && (
          <div className="card">
            <div className="inv-head">
              <h3><Icon name="kanban" size={14} /> Sales Pipeline</h3>
              <span className="muted" style={{ fontSize: 12 }}>Open value {fmt(dash?.pipeline_value_ngn || 0)}</span>
            </div>
            {pipeline ? (
              <>
                <div className="dept-pills">
                  {pipeline.stages.map((s) => (
                    <button key={s.stage} className={`pill ${pipeStage === s.stage ? 'active' : ''}`} onClick={() => setPipeStage(s.stage)}>
                      {s.stage.replace('_', ' ')} · {s.count}
                    </button>
                  ))}
                </div>
                {(pipeline.stages.find((s) => s.stage === pipeStage)?.contacts || []).map((c) => (
                  <div key={c.id}>
                    <div className="inv-row">
                      <div className="thread-ava">{(c.company || c.name || '?')[0]}</div>
                      <div className="thread-info">
                        <b style={{ cursor: 'pointer' }} onClick={async () => {
                          if (timelineFor?.contact?.id === c.id) { setTimelineFor(null); return; }
                          try { setTimelineFor({ contact: c, rows: (await api(`/contacts/${c.id}/timeline`)).rows }); } catch { setTimelineFor({ contact: c, rows: [] }); }
                        }}>{c.company || c.name} <span className="muted" style={{ fontSize: 11 }}>▼ history</span></b>
                        <span>{c.phone} · {c.tags}{c.next_followup_date ? ` · next: ${c.next_followup_date}${c.next_followup_time ? ' ' + c.next_followup_time : ''}` : ''}</span>
                      </div>
                      <div className="inv-right">
                        {c.deal_value_ngn > 0 && <div className="amt">{fmt(c.deal_value_ngn)}</div>}
                        <div className="quick-actions">
                          {!isGuest && <button className="btn-ghost sm" onClick={() => setLogForm({ contact_id: c.id, type: 'call', note: '', followup_date: '', followup_time: '', date: new Date().toISOString().slice(0, 10), time: '' })}><Icon name="phone" size={13} /> Log</button>}
                          {pipeStage !== 'lead' && <button className="btn-ghost sm" onClick={() => moveStage(c, -1)}>◂</button>}
                          {pipeStage !== 'lost' && pipeStage !== 'won' && <button className="btn-primary sm" onClick={() => moveStage(c, 1)}>Advance ▸</button>}
                        </div>
                      </div>
                    </div>
                    {timelineFor?.contact?.id === c.id && (
                      <div className="card" style={{ marginBottom: 10, background: 'var(--surface-2)' }}>
                        <div className="inv-head">
                          <h3><Icon name="chat" size={14} /> Conversation · {c.company || c.name}</h3>
                          <button className="btn-ghost sm" onClick={() => setTimelineFor(null)}>✕</button>
                        </div>
                        {timelineFor.rows.length === 0 && <p className="muted">No interactions or messages yet. Use Log to record the first one.</p>}
                        {timelineFor.rows.map((r, i) => (
                          <div key={i} className="ledger-row">
                            <div className="thread-info">
                              <b>{r.type === 'message' ? (r.by === 'us' ? '📤 Outbound message' : '📥 Inbound message') : r.channel === 'call' ? '📞 Call' : r.channel === 'whatsapp' ? '💬 WhatsApp' : r.channel === 'email' ? '✉️ Email' : '🤝 Meeting'}</b>
                              <span>{String(r.created_at || '').slice(0, 16)}{r.by ? ` · ${r.by}` : ''} · {String(r.body || '').replace(/^\[[a-z]+\]\s?/, '').slice(0, 180)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {logForm?.contact_id === c.id && (
                      <div className="card" style={{ marginBottom: 10, background: 'var(--surface-2)' }}>
                        <div className="inv-head">
                          <h3><Icon name="phone" size={14} /> Log Interaction · {c.company || c.name}</h3>
                          <button className="btn-ghost sm" onClick={() => setLogForm(null)}>✕</button>
                        </div>
                        <div className="quick-form" style={{ flexWrap: 'wrap' }}>
                          <div className="inv-field"><label className="inv-label">Date *</label><input type="date" value={logForm.date} onChange={(e) => setLogForm({ ...logForm, date: e.target.value })} /></div>
                          <div className="inv-field"><label className="inv-label">Time</label><input type="time" value={logForm.time} onChange={(e) => setLogForm({ ...logForm, time: e.target.value })} /></div>
                          <div className="inv-field"><label className="inv-label">Type</label>
                            <select value={logForm.type} onChange={(e) => setLogForm({ ...logForm, type: e.target.value })}>
                              <option value="call">Call</option>
                              <option value="whatsapp">WhatsApp</option>
                              <option value="email">Email</option>
                              <option value="meeting">Meeting</option>
                            </select>
                          </div>
                          <div className="inv-field" style={{ flex: '1 1 100%' }}><label className="inv-label">Notes</label><input placeholder="What was discussed..." value={logForm.note} onChange={(e) => setLogForm({ ...logForm, note: e.target.value })} /></div>
                          <div className="inv-field"><label className="inv-label">Follow-up Date</label><input type="date" value={logForm.followup_date} onChange={(e) => setLogForm({ ...logForm, followup_date: e.target.value })} /></div>
                          <div className="inv-field"><label className="inv-label">Follow-up Time</label><input type="time" value={logForm.followup_time} onChange={(e) => setLogForm({ ...logForm, followup_time: e.target.value })} /></div>
                          <button className="btn-primary sm" onClick={async () => {
                            const stamp = `${logForm.date || ''}${logForm.time ? ' ' + logForm.time : ''}`;
                            await api(`/contacts/${c.id}/interactions`, { method: 'POST', body: JSON.stringify({ type: logForm.type, note: (stamp ? `(${stamp}) ` : '') + (logForm.note || ''), followup_date: logForm.followup_date || null, followup_time: logForm.followup_time || null }) });
                            setLogForm(null);
                            try { const p2 = await api('/pipeline'); setPipeline(p2); } catch { /* n/a */ }
                            try { setFollowups((await api('/ai/followups')).followups); } catch { /* n/a */ }
                          }}><Icon name="check" size={13} /> Save</button>
                          <button className="btn-ghost sm" onClick={() => setLogForm(null)}>Cancel</button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
                {(pipeline.stages.find((s) => s.stage === pipeStage)?.count || 0) === 0 && (
                  <div className="empty-coach">
                    <div className="empty-coach-icon">🛤️</div>
                    <b>No contacts in this stage</b>
                    <p className="muted">Set a contact's pipeline stage from the customer form and move them along here as deals progress: lead → engaged → proposal → negotiation → won.</p>
                  </div>
                )}
              </>
            ) : <p className="muted">Loading pipeline…</p>}
          </div>
        )}

        {view === 'customers' && (custView === 'form' && custForm ? (
          <div className="card">
            <h3>{custForm.id ? 'Edit customer' : 'Add customer'}</h3>
            <div className="inv-item-row">
              <div className="inv-field">
                <label className="inv-label">Contact name</label>
                <input placeholder="e.g. Gloria Okon" value={custForm.name} onChange={(e) => setCustForm({ ...custForm, name: e.target.value })} />
              </div>
              <div className="inv-field">
                <label className="inv-label">Company</label>
                <input placeholder="e.g. Eko Maintenance Ltd" value={custForm.company} onChange={(e) => setCustForm({ ...custForm, company: e.target.value })} />
              </div>
            </div>
            <div className="inv-item-row">
              <div className="inv-field">
                <label className="inv-label">Phone</label>
                <input placeholder="e.g. 08031234567" value={custForm.phone} onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })} />
              </div>
              <div className="inv-field">
                <label className="inv-label">Email</label>
                <input placeholder="e.g. buyer@company.com" value={custForm.email} onChange={(e) => setCustForm({ ...custForm, email: e.target.value })} />
              </div>
            </div>
            <div className="inv-item-row">
              <div className="inv-field">
                <label className="inv-label">Tags (comma-separated)</label>
                <input placeholder="e.g. fm, lekki, tier-1" value={custForm.tags} onChange={(e) => setCustForm({ ...custForm, tags: e.target.value })} />
              </div>
              <div className="inv-field">
                <label className="inv-label">Pipeline stage</label>
                <select value={custForm.status} onChange={(e) => setCustForm({ ...custForm, status: e.target.value })}>
                  <option value="lead">Lead</option>
                  <option value="contacted">Contacted</option>
                  <option value="qualified">Qualified</option>
                  <option value="proposal_sent">Proposal sent</option>
                  <option value="negotiation">Negotiation</option>
                  <option value="won">Won</option>
                  <option value="lost">Lost</option>
                </select>
              </div>
            </div>
            <div className="inv-item-row">
              <div className="inv-field">
                <label className="inv-label">Sales rep (gets the commission)</label>
                <select value={custForm.staff_id || ''} onChange={(e) => setCustForm({ ...custForm, staff_id: e.target.value || null })}>
                  <option value="">Unassigned</option>
                  {(hr?.staff || []).filter((s) => s.department === 'sales').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
            </div>
            <div className="inv-item-row">
              <div className="inv-field">
                <label className="inv-label">Deal value (₦)</label>
                <input type="number" min="0" placeholder="Value of the deal" value={custForm.deal_value_ngn} onChange={(e) => setCustForm({ ...custForm, deal_value_ngn: e.target.value })} />
              </div>
              <div className="inv-field">
                <label className="inv-label">Current debt (₦)</label>
                <input type="number" min="0" placeholder="Outstanding balance" value={custForm.debt_ngn} onChange={(e) => setCustForm({ ...custForm, debt_ngn: e.target.value })} />
              </div>
            </div>
            {Number(custForm.debt_ngn || 0) !== 0 && (
              <div className="inv-field">
                <label className="inv-label">Where does this balance come from?</label>
                <input placeholder='e.g. "carried over from previous records, delivery from March"' value={custForm.debt_note || ''} onChange={(e) => setCustForm({ ...custForm, debt_note: e.target.value })} />
                <p className="muted" style={{ fontSize: 11, marginTop: 4 }}>Recommended now, but not required to save the customer. Without it, the ledger entry is flagged until the note is filled in from the customer's Ledger view.</p>
              </div>
            )}
            <div className="quick-actions">
              <button className="btn-primary" onClick={saveCustomer}>{custForm.id ? 'Save changes' : 'Add customer'}</button>
              <button className="btn-ghost" onClick={() => { setCustView('list'); setCustForm(null); }}>Cancel</button>
              {custForm.id && <button className="btn-ghost" style={{ color: '#c0392b' }} onClick={deleteCustomer}><Icon name="trash" size={14} /> Delete</button>}
            </div>
          </div>
        ) : (
          <div className="card">
            {custLedger ? (
              <>
                <div className="inv-head">
                  <h3>Ledger · {custLedger.contact.company || custLedger.contact.name}</h3>
                  <button className="btn-ghost sm" onClick={() => setCustLedger(null)}>← Back to customers</button>
                </div>
                <div className="inv-kpis" style={{ marginBottom: 10 }}>
                  <div className="inv-line"><span>Current balance</span><span className={custLedger.balance > 0 ? 'debt' : ''}>{fmt(custLedger.balance)}</span></div>
                  <div className="inv-line"><span>Ledger total</span><span>{fmt(custLedger.ledger_total)}</span></div>
                </div>
                {custLedger.entries.length === 0 && <p className="muted">No movements yet. Balances appear here once there is an opening entry, invoice, order or payment.</p>}
                {custLedger.entries.map((e) => (
                  <div key={e.id} className="ledger-row">
                    <div className="thread-info">
                      <b>{e.source === 'opening_balance' ? 'Opening balance' : e.source === 'invoice' ? `Invoice ${e.source_ref || ''}` : e.source === 'order' ? `Order (${e.source_ref || ''})` : e.source === 'payment' ? 'Payment received' : e.source === 'pay_link' ? 'Pay-link payment' : 'Adjustment'}</b>
                      <span>{String(e.created_at || '').slice(0, 16)} · {e.created_by || 'system'}{e.note ? ` · ${e.note}` : ''}</span>
                      {e.needs_note === 1 && !isGuest && (
                        <div className="ledger-note-fix" onClick={(ev) => ev.stopPropagation()}>
                          <span className="chip draft">origin note missing</span>
                          <input placeholder='e.g. "carried over from previous records"' onKeyDown={async (ev) => {
                            if (ev.key !== 'Enter' || !ev.target.value.trim()) return;
                            await api(`/contacts/${custLedger.contact.id}/ledger/${e.id}`, { method: 'PUT', body: JSON.stringify({ note: ev.target.value.trim() }) });
                            openLedger(custLedger.contact);
                          }} />
                        </div>
                      )}
                    </div>
                    <div className="inv-right">
                      <div className={e.direction === 'debit' ? 'debt' : 'amt'}>{e.direction === 'debit' ? '+' : '−'}{fmt(e.amount_ngn)}</div>
                      <div className="muted" style={{ fontSize: 11 }}>balance {fmt(e.balance_after)}</div>
                    </div>
                  </div>
                ))}
                <div className="pay-block" style={{ marginTop: 14 }}>
                  <div className="inv-head">
                    <h3><Icon name="phone" size={14} /> Activity log</h3>
                    {!isGuest && (logForm ? null : <button className="btn-ghost sm" onClick={() => setLogForm({ type: 'call', note: '', followup_date: '', followup_time: '' })}><Icon name="plus" size={13} /> Log interaction</button>)}
                  </div>
                  {logForm && (
                    <div className="quick-form" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
                      <select value={logForm.type} onChange={(e) => setLogForm({ ...logForm, type: e.target.value })}>
                        <option value="call">Call</option>
                        <option value="whatsapp">WhatsApp</option>
                        <option value="email">Email</option>
                        <option value="meeting">Meeting</option>
                      </select>
                      <input placeholder="What was discussed…" value={logForm.note} onChange={(e) => setLogForm({ ...logForm, note: e.target.value })} />
                      <input type="date" value={logForm.followup_date} onChange={(e) => setLogForm({ ...logForm, followup_date: e.target.value })} />
                      <input type="time" value={logForm.followup_time} onChange={(e) => setLogForm({ ...logForm, followup_time: e.target.value })} />
                      <button className="btn-primary sm" onClick={async () => {
                        if (!logForm.note.trim()) { alert('Add a short note about the interaction.'); return; }
                        await api(`/contacts/${custLedger.contact.id}/interactions`, { method: 'POST', body: JSON.stringify({ type: logForm.type, note: logForm.note, followup_date: logForm.followup_date || null, followup_time: logForm.followup_time || null }) });
                        setLogForm(null);
                        openLedger(custLedger.contact);
                        refreshContacts();
                      }}><Icon name="check" size={13} /> Save</button>
                      <button className="btn-ghost sm" onClick={() => setLogForm(null)}>Cancel</button>
                    </div>
                  )}
                  {interactions.length === 0 && <p className="muted">No interactions logged yet. Log calls, WhatsApp chats, emails and meetings here.</p>}
                  {interactions.map((a) => (
                    <div key={a.id} className="ledger-row">
                      <div className="thread-info">
                        <b>{a.channel === 'call' ? '📞 Call' : a.channel === 'whatsapp' ? '💬 WhatsApp' : a.channel === 'email' ? '✉️ Email' : a.channel === 'meeting' ? '🤝 Meeting' : '📝 Note'}</b>
                        <span>{String(a.created_at || '').slice(0, 16)} · {a.body.replace(/^\[[a-z]+\]\s?/, '')}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
            <>
            <div className="inv-head"><h3>Customer Book ({contacts.length})</h3><div className="quick-actions">{!isGuest && <><button className="btn-ghost sm" onClick={() => setImportOpen(!importOpen)}><Icon name="upload" size={13} /> Import</button><button className="btn-primary sm" onClick={openNewCustomer}>+ Add customer</button></>}</div></div>
            {leadSummary && (
              <div className="dept-pills" style={{ justifyContent: 'flex-start', gap: 8 }}>
                <span className="chip closed">🔥 Hot {leadSummary.hot}</span>
                <span className="chip warn">🌤 Warm {leadSummary.warm}</span>
                <span className="chip low">❄ Cold {leadSummary.cold}</span>
                <span className="muted" style={{ fontSize: 12 }}>Lead scoring weighs phone, email, tags, follow-ups and source. Hot leads first.</span>
              </div>
            )}
            {importOpen && !isGuest && (
              <div className="card" style={{ background: 'var(--surface-2)', marginBottom: 10 }}>
                <h3 style={{ marginTop: 0 }}><Icon name="upload" size={14} /> Import contacts (CSV)</h3>
                <p className="muted" style={{ fontSize: 12.5 }}>Paste rows as name,company,phone,email,tags,debt_ngn,debt_note — one per line. Header row optional. Balances imported without a note are flagged in the ledger until explained.</p>
                <textarea rows={5} placeholder={'Chidi Okafor,Prime Care Ltd,08031234567,chidi@primecare.ng,lead,120000,carried over from old book\nAda Obi,Eko Maintenance,,ada@eko.ng,fm,0,'} value={importText} onChange={(e) => setImportText(e.target.value)} />
                <div className="quick-actions">
                  <button className="btn-primary sm" onClick={async () => {
                    if (!importText.trim()) { alert('Paste CSV rows first.'); return; }
                    const r = await api('/contacts/import', { method: 'POST', body: JSON.stringify({ csv_text: importText }) });
                    alert(`Imported ${r.imported} contact(s)${r.skipped ? `, skipped ${r.skipped}` : ''}${r.cap_hit ? `, ${r.cap_hit} blocked by your plan cap` : ''}.`);
                    setImportText(''); setImportOpen(false);
                    refreshContacts();
                  }}><Icon name="check" size={13} /> Import now</button>
                  <button className="btn-ghost sm" onClick={() => setImportOpen(false)}>Cancel</button>
                </div>
              </div>
            )}
            {contacts.length === 0 && (
              <div className="empty-coach">
                <div className="empty-coach-icon">👥</div>
                <b>Your customer book is empty</b>
                <p className="muted">Add your first customer with their name, phone and company. If they already owe you money, you can carry their balance over with a note so every naira stays traceable.</p>
                {!isGuest && <button className="btn-primary sm" onClick={openNewCustomer}>+ Add customer</button>}
              </div>
            )}
            {contacts.map((c) => {
              const lb = (() => { let s = 0; if (c.phone) s += 2; if (c.email) s += 2; if (c.company) s += 1; if (c.tags && /hot|urgent|vip|priority/i.test(String(c.tags))) s += 3; if (c.next_followup_time) s += 2; if (c.source) s += 1; if (c.address) s += 1; return s >= 7 ? 'Hot' : s >= 4 ? 'Warm' : 'Cold'; })();
              return (
              <div key={c.id} className="inv-row">
                <div className="thread-ava">{(c.company || c.name || '?')[0]}</div>
                <div className="thread-info">
                  <b>{c.company || c.name} <span className={`chip ${lb === 'Hot' ? 'closed' : lb === 'Warm' ? 'warn' : 'low'}`}>{lb}</span></b>
                  <span>{c.phone} · {c.status} · {c.tags}</span>
                </div>
                <div className="inv-right">
                  {c.deal_value_ngn > 0 && <div className="amt">{fmt(c.deal_value_ngn)}</div>}
                  {c.debt_ngn > 0 && <div className="debt">{fmt(c.debt_ngn)}</div>}
                  <button className="btn-ghost sm" onClick={() => openLedger(c)}><Icon name="chart" size={14} /> Ledger</button>
                  <button className="btn-ghost sm" onClick={() => openEditCustomer(c)}><Icon name="pencil" size={14} /> Edit</button>
                </div>
              </div>
              );
            })}
            </>
            )}
          </div>
        ))}

        {view === 'inbox' && (
          <div className="card inbox">
            <div className="channel-tabs">
              {jwtPayload()?.id === 1 && (
                <button
                  className={`channel-tab ${inboxChannel === 'zuri' ? 'active' : ''}`}
                  onClick={() => { setInboxChannel('zuri'); setActiveContact(null); setMsgs([]); api('/tickets').then((d) => setTickets(d.tickets)).catch(() => {}); }}
                >
                  Zuri
                  <span className="dot on" />
                  {tickets.filter((t) => t.status === 'open' && String(t.subject || '').startsWith('Zuri')).length > 0 && <span className="tab-badge">{tickets.filter((t) => t.status === 'open' && String(t.subject || '').startsWith('Zuri')).length}</span>}
                </button>
              )}
              {(inboxChannels.length ? inboxChannels : [{ key: 'whatsapp', label: 'WhatsApp', status: 'connected', unread: 0 }, { key: 'instagram', label: 'Instagram', status: 'disconnected', unread: 0 }, { key: 'messenger', label: 'Facebook Messenger', status: 'disconnected', unread: 0 }, { key: 'tiktok', label: 'TikTok', status: 'disconnected', unread: 0 }, { key: 'email', label: 'Email', status: 'disconnected', unread: 0 }]).map((ch) => (
                <button
                  key={ch.key}
                  className={`channel-tab ${inboxChannel === ch.key ? 'active' : ''}`}
                  onClick={() => { setInboxChannel(ch.key); setActiveContact(null); setMsgs([]); }}
                >
                  {ch.label}
                  <span className={`dot ${ch.status === 'connected' ? 'on' : ''}`} />
                  {ch.unread > 0 && <span className="tab-badge">{ch.unread}</span>}
                </button>
              ))}
            </div>
            {inboxChannel === 'zuri' && (
              <div>
                {!zuriTicketId ? (
                  <>
                    <div className="inv-head">
                      <h3><Icon name="sparkles" size={14} /> Zuri Inbox</h3>
                      <button className="btn-ghost sm" onClick={async () => { setTickets((await api('/tickets')).tickets); }}><Icon name="refresh" size={13} /> Refresh</button>
                    </div>
                    {tickets.filter((t) => String(t.subject || '').startsWith('Zuri') && t.status !== 'closed').length === 0 && <p className="muted">No open Zuri escalations. 🎉</p>}
                    {tickets.filter((t) => String(t.subject || '').startsWith('Zuri')).map((t) => (
                      <div key={t.id} className="thread" style={t.status === 'open' ? { background: 'var(--danger-soft, #fdeaea)' } : undefined} onClick={() => setZuriTicketId(t.id)}>
                        <div className="thread-ava"><Icon name="sparkles" size={14} /></div>
                        <div className="thread-info">
                          <b>{t.subject}</b>
                          <span>{String(t.body || '').replace(/\n/g, ' · ').slice(0, 90)}</span>
                        </div>
                        <span className={`chip ${t.status}`}>{t.status}</span>
                      </div>
                    ))}
                  </>
                ) : (
                  (() => {
                    const t = tickets.find((x) => x.id === zuriTicketId);
                    if (!t) return null;
                    const lines = String(t.body || '').split('\n').filter(Boolean);
                    return (
                      <div className="convo">
                        <div className="convo-head">
                          <button className="btn-ghost" onClick={() => setZuriTicketId(null)}><Icon name="chevL" size={12} /></button>
                          <div className="thread-ava"><Icon name="sparkles" size={14} /></div>
                          <div><b>{t.subject}</b><span className="muted">{String(t.created_at || '').slice(0, 16)} · <span className={`chip ${t.status}`}>{t.status}</span> <span className={`chip pri-${t.priority}`}>{t.priority}</span></span></div>
                          <button className="btn-primary sm" style={{ marginLeft: 'auto' }} onClick={async () => {
                            await api(`/tickets/${t.id}`, { method: 'PUT', body: JSON.stringify({ status: 'closed' }) });
                            setTickets((await api('/tickets')).tickets); setZuriTicketId(null);
                          }}>Close</button>
                        </div>
                        <div className="bubbles">
                          {lines.map((l, i) => (
                            <div key={i} className={`bubble ${l.startsWith('[Reply') ? 'out' : 'in'}`}>{l}</div>
                          ))}
                        </div>
                        <div className="composer">
                          <input placeholder="Reply on this escalation..." value={zuriReply} onChange={(e) => setZuriReply(e.target.value)} onKeyDown={async (e) => {
                            if (e.key !== 'Enter' || !zuriReply.trim()) return;
                            await api(`/tickets/${t.id}/reply`, { method: 'POST', body: JSON.stringify({ body: zuriReply }) });
                            setZuriReply(''); setTickets((await api('/tickets')).tickets);
                          }} />
                          <button className="btn-primary sm" onClick={async () => {
                            if (!zuriReply.trim()) return;
                            await api(`/tickets/${t.id}/reply`, { method: 'POST', body: JSON.stringify({ body: zuriReply }) });
                            setZuriReply(''); setTickets((await api('/tickets')).tickets);
                          }}><Icon name="send" size={13} /> Send</button>
                        </div>
                      </div>
                    );
                  })()
                )}
              </div>
            )}
            {inboxChannel !== 'zuri' && inboxChannel !== 'whatsapp' && (() => {
              const ch = inboxChannels.find((c) => c.key === inboxChannel);
              const connected = ch?.status === 'connected';
              const isEmail = inboxChannel === 'email';
              if (connected) return null;
              return (
                <div className="notice" style={{ marginBottom: 8 }}>
                  <b>{ch?.label || inboxChannel} is not connected yet.</b>{' '}{isEmail ? 'Messages appear here once SMTP/IMAP credentials are added.' : `Live messages flow into this chat once business verification clears with ${inboxChannel === 'tiktok' ? 'TikTok Business Messaging' : 'Meta Business Suite'}.`}
                  {!isGuest && !me?.dept && (
                    <div className="quick-actions" style={{ marginTop: 6 }}>
                      <input placeholder={isEmail ? 'Email address' : 'Account / page ID'} value={ch?.account_id || ''} onChange={(e) => setInboxChannels(inboxChannels.map((c) => c.key === inboxChannel ? { ...c, account_id: e.target.value } : c))} />
                      <button className="btn-primary sm" onClick={async () => {
                        const acc = inboxChannels.find((c) => c.key === inboxChannel)?.account_id || '';
                        await api(`/inbox/channels/${inboxChannel}/connect`, { method: 'POST', body: JSON.stringify({ account_id: acc }) });
                        setInboxChannels((await api('/inbox/channels')).channels);
                      }}><Icon name="check" size={13} /> Stage connection</button>
                    </div>
                  )}
                </div>
              );
            })()}
            {inboxChannel !== 'zuri' && (
            !activeContact ? (
              <>
                <h3><Icon name="chat" size={14} /> {inboxChannels.find((c) => c.key === inboxChannel)?.label || 'WhatsApp'} Inbox</h3>
                {threads.length === 0 && <p className="muted">No conversations yet.</p>}
                {threads.map((t) => (
                  <div key={t.contact_id} className="thread" onClick={() => openThread(t)}>
                    <div className="thread-ava">{((t.company || t.name) || '?')[0]}</div>
                    <div className="thread-info">
                      <b>{t.company || t.name}{t.assignee_name ? <span className="chip draft" style={{ marginLeft: 6 }}>with {t.assignee_name.split(' ')[0]}</span> : null}</b>
                      <span>{t.last_message}</span>
                    </div>
                    <span className="quick-actions" style={{ marginTop: 0 }}>
                      {!t.support_assignee && !isGuest && me?.staff_id && (
                        <button className="btn-ghost sm" onClick={async (e) => { e.stopPropagation(); await api('/support/claim', { method: 'POST', body: JSON.stringify({ contact_id: t.contact_id }) }); await refreshInbox(); }}>Claim</button>
                      )}
                      {t.unread > 0 && <div className="unread-badge">{t.unread}</div>}
                    </span>
                  </div>
                ))}
              </>
            ) : (
              <div className="convo">
                <div className="convo-head">
                  <button className="btn-ghost" onClick={backToThreads}><Icon name="chevL" size={12} /></button>
                  <div className="thread-ava">{((activeContact.company || activeContact.name) || '?')[0]}</div>
                  <div><b>{activeContact.company || activeContact.name}</b><span className="muted">{activeContact.phone || (inboxChannels.find((c) => c.key === inboxChannel)?.label || 'WhatsApp')}</span></div>
                </div>
                <div className="bubbles">
                  {msgs.map((m) => (
                    <div key={m.id} className={`bubble ${m.direction === 'in' ? 'in' : 'out'}`}>{m.body}</div>
                  ))}
                  {draft && (
                    <div className="bubble draft">
                      <b><Icon name="sparkles" size={14} /> AI DRAFT, approve to send</b>
                      {draft}
                      <div className="draft-acts">
                        <button className="btn-primary sm" onClick={sendMsg}>Approve & Send</button>
                        <button className="btn-ghost sm" onClick={() => { setComposer(draft); setDraft(''); }}>Edit</button>
                      </div>
                    </div>
                  )}
                </div>
                <div className="composer">
                  {!isGuest && <button className="btn-ghost sm" onClick={getDraft}><Icon name="sparkles" size={14} /> Zuri draft</button>}
                  <input
                    placeholder={isGuest ? 'Read-only guest mode, sending is disabled' : 'Type a message…'}
                    value={composer}
                    onChange={(e) => setComposer(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') sendMsg(); }}
                    disabled={isGuest}
                  />
                  {!isGuest && <button className="btn-primary sm" onClick={sendMsg}>Send</button>}
                </div>
              </div>
            )
            )}
          </div>
        )}

        {view === 'orders' && (
          <div className="card">
            <div className="inv-head">
              <h3><Icon name="package" size={14} /> Orders{opsMode ? '' : ', yours'}</h3>
              {!isGuest && <button className="btn-primary sm" onClick={() => setOrderForm({ contact_id: '', kind: 'catalog', items: [{ product_id: '', qty: 1 }], note: '', payment_terms: '' })}>+ Raise order</button>}
            </div>
            {orderForm && (
              <div className="card" style={{ background: '#f7faf8' }}>
                <h3 style={{ marginTop: 0 }}>New order</h3>
                <div className="inv-item-row">
                  <div className="inv-field">
                    <label className="inv-label">Customer</label>
                    <select value={orderForm.contact_id} onChange={(e) => setOrderForm({ ...orderForm, contact_id: e.target.value })}>
                      <option value="">Select customer…</option>
                      {(opsMode ? contacts : myContacts).map((c) => <option key={c.id} value={c.id}>{c.company || c.name}</option>)}
                    </select>
                  </div>
                  <div className="inv-field">
                    <label className="inv-label">Order type</label>
                    <select value={orderForm.kind || 'catalog'} onChange={(e) => setOrderForm({ ...orderForm, kind: e.target.value })}>
                      <option value="catalog">From catalog (registered products)</option>
                      <option value="custom">Customised order (write what's needed)</option>
                    </select>
                  </div>
                </div>
                {orderForm.kind === 'catalog' ? (
                  <>
                    <label className="inv-label" style={{ marginTop: 10 }}>Order items</label>
                    {orderForm.items.map((it, i) => (
                      <div key={i} className="order-line">
                        <div className="inv-field">
                          <label className="inv-label">Product</label>
                          <select value={it.product_id} onChange={(e) => setOrderForm({ ...orderForm, items: orderForm.items.map((x, j) => j === i ? { ...x, product_id: e.target.value } : x) })}>
                            <option value="">Select product…</option>
                            {products.map((p) => <option key={p.id} value={p.id}>{p.name}{p.category ? ' · ' + p.category : ''}{p.sku ? ' (' + p.sku + ')' : ''}, ₦{p.unit_price}{Number(p.stock) <= Number(p.low_stock_at) ? ' · LOW' : ''}</option>)}
                          </select>
                        </div>
                        <div className="inv-field" style={{ flex: '0 0 96px' }}>
                          <label className="inv-label">Quantity</label>
                          <input type="number" min="1" placeholder="Qty" value={it.qty} onChange={(e) => setOrderForm({ ...orderForm, items: orderForm.items.map((x, j) => j === i ? { ...x, qty: Number(e.target.value) } : x) })} />
                        </div>
                        {(() => {
                          const p = products.find((x) => String(x.id) === String(it.product_id));
                          const over = p && Number(it.qty) > Number(p.stock);
                          return over && <span className="chip low" style={{ marginLeft: 6 }}>Only {p.stock} in stock</span>;
                        })()}
                        <button className="btn-ghost sm remove-line" onClick={() => setOrderForm({ ...orderForm, items: orderForm.items.filter((_, j) => j !== i) })}>Remove</button>
                      </div>
                    ))}
                    <button className="btn-ghost sm" onClick={() => setOrderForm({ ...orderForm, items: [...orderForm.items, { product_id: '', qty: 1 }] })}>+ Add product</button>
                  </>
                ) : (
                  <div className="inv-field" style={{ marginTop: 10 }}>
                    <label className="inv-label">Describe the customised work in detail</label>
                    <textarea rows="3" placeholder="What exactly does the customer require? Include measurements, colours, delivery expectations, etc." value={orderForm.description || ''} onChange={(e) => setOrderForm({ ...orderForm, description: e.target.value })} style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid var(--line)', fontFamily: 'inherit', fontSize: 14 }} />
                    <label className="inv-label" style={{ marginTop: 10 }}>Estimated value (₦, optional)</label>
                    <input type="number" min="0" placeholder="Leave blank if you'll agree the price later" value={orderForm.amount_ngn || ''} onChange={(e) => setOrderForm({ ...orderForm, amount_ngn: Number(e.target.value) })} />
                  </div>
                )}
                <div className="inv-item-row" style={{ marginTop: 10 }}>
                  <div className="inv-field">
                    <label className="inv-label">Payment terms</label>
                    <input placeholder="e.g. Half now, half on delivery" value={orderForm.payment_terms || ''} onChange={(e) => setOrderForm({ ...orderForm, payment_terms: e.target.value })} />
                  </div>
                </div>
                <div className="inv-item-row">
                  <div className="inv-field">
                    <label className="inv-label">Notes (delivery / instructions)</label>
                    <input placeholder="e.g. Deliver within 24 hours to the Lekki site" value={orderForm.note || ''} onChange={(e) => setOrderForm({ ...orderForm, note: e.target.value })} />
                  </div>
                </div>
                <div className="inv-item-row">
                  <button className="btn-primary sm" onClick={async () => {
                    try {
                      const body = { contact_id: Number(orderForm.contact_id), kind: orderForm.kind || 'catalog', note: orderForm.note, payment_terms: orderForm.payment_terms };
                      if ((orderForm.kind || 'catalog') === 'catalog') {
                        body.items = orderForm.items.filter((x) => x.product_id);
                      } else {
                        body.description = orderForm.description;
                        body.amount_ngn = orderForm.amount_ngn;
                      }
                      await api('/orders', { method: 'POST', body: JSON.stringify(body) });
                      setOrderForm(null);
                      setOrders((await api('/orders')).rows);
                      setNotifs((await api('/notifications')).rows);
                    } catch (e) { alert(e.message); }
                  }}>Submit order</button>
                  <button className="btn-ghost sm" onClick={() => setOrderForm(null)}>Cancel</button>
                </div>
              </div>
            )}
            {orders.length === 0 && !orderForm && (
              <div className="empty-coach">
                <div className="empty-coach-icon">📋</div>
                <b>No orders yet</b>
                <p className="muted">Sales reps raise orders here from your catalog; once approved they become invoices automatically. Raise the first one yourself to see the flow.</p>
              </div>
            )}
            {orders.map((o) => (
              <div key={o.id} className="inv-row">
                <div className="thread-ava"><Icon name="package" size={16} /></div>
                <div style={{ flex: 1 }}>
                  <div><b>Order #{o.id}</b>, {o.contact_name} {o.rep_name && <span className="muted">(rep: {o.rep_name})</span>}</div>
                  <div className="muted" style={{ fontSize: 13 }}>
                    {o.total_ngn.toLocaleString()} naira · {JSON.parse(o.items_json || '[]').map((x) => `${x.name} ×${x.qty}`).join(', ') || ', '}
                    {o.invoice_id && <> · <b>Invoice #{o.invoice_id}</b></>}
                    {o.payment_ref && <> · ref {o.payment_ref}</>}
                  </div>
                </div>
                <span className={`inv-tag ${o.status}`}>{o.status}</span>
                {opsMode && (
                  <div className="inv-actions-grid" style={{ marginTop: 0 }}>
                    {o.status === 'pending' && <button className="act-btn" onClick={async () => {
                      let finalPrice = null;
                      if (o.kind === 'custom') {
                        const entered = window.prompt(`Approve custom order #${o.id}. Set the final price (₦):`, o.total_ngn || 0);
                        if (entered === null) return;
                        const v = Number(entered);
                        if (!(v > 0)) { alert('Enter a valid price'); return; }
                        finalPrice = v;
                      }
                      await api(`/orders/${o.id}/approve`, { method: 'POST', body: JSON.stringify(finalPrice ? { final_total_ngn: finalPrice } : {}) });
                      setOrders((await api('/orders')).rows); setNotifs((await api('/notifications')).rows);
                    }}><span><Icon name="check" size={14} /></span>Approve</button>}
                    {o.status === 'pending' && <button className="act-btn" onClick={async () => { await api(`/orders/${o.id}/reject`, { method: 'POST' }); setOrders((await api('/orders')).rows); }}><span><Icon name="x" size={12} /></span>Reject</button>}
                    {o.status === 'approved' && <button className="act-btn" onClick={async () => { await api(`/orders/${o.id}/deliver`, { method: 'POST' }); setOrders((await api('/orders')).rows); setNotifs((await api('/notifications')).rows); }}><span><Icon name="truck" size={14} /></span>Delivered</button>}
                    {o.status === 'delivered' && <button className="act-btn" onClick={async () => { const ref = prompt('Payment reference (optional)') || null; await api(`/orders/${o.id}/payment`, { method: 'POST', body: JSON.stringify({ ref }) }); setOrders((await api('/orders')).rows); setNotifs((await api('/notifications')).rows); }}><span><Icon name="banknote" size={14} /></span>Post payment</button>}
                  </div>
                )}
              </div>
            ))}
            {orders.length === 0 && <p className="muted">No orders yet, raise one above and watch it move through approval → invoice → delivery → payment.</p>}
          </div>
        )}

        {view === 'mail' && (
          <div className="chat-shell">
            <div className="chat-sidebar">
              <div className="inv-head" style={{ padding: '10px 12px' }}>
                <h3 style={{ margin: 0 }}><Icon name="chat" size={14} /> Team Chat</h3>
                <button className="btn-primary sm" onClick={() => setDmPickerOpen(!dmPickerOpen)}>+ New</button>
              </div>
              {dmPickerOpen && (
                <div className="dm-picker">
                  <div className="mention-head">Start a conversation</div>
                  <div className="mention-item" onClick={() => { setDmPickerOpen(false); setChannelPickerOpen(true); }}>
                    <Icon name="user" size={14} /> New chat <span className="muted">, message one person</span>
                  </div>
                  <div className="mention-item" onClick={() => { setDmPickerOpen(false); setNewChannelOpen(true); }}>
                    # New channel <span className="muted">, group chat</span>
                  </div>
                </div>
              )}
              {channelPickerOpen && (
                <div className="dm-picker">
                  <div className="mention-head">New chat, pick a teammate</div>
                  {chatStaff.filter((s) => s.id !== jwtPayload()?.staff_id).map((s) => (
                    <div key={s.id} className="mention-item" onClick={async () => {
                      const r = await api('/chat/conversations', { method: 'POST', body: JSON.stringify({ kind: 'dm', with_staff_id: s.id }) });
                      setChatConvs((await api('/chat/conversations')).conversations);
                      setActiveConv(await api(`/chat/conversations/${r.id}`));
                      setChannelPickerOpen(false);
                    }}>
                      <div className="chat-contact">
                        <span className="thread-ava">{s.name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</span>
                        <span style={{ flex: 1 }}>
                          <b>{s.name}</b>
                          <div className="muted" style={{ fontSize: 12 }}>{s.role || 'Staff'} · {s.department}</div>
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {newChannelOpen && (
                <div className="dm-picker">
                  <div className="mention-head">New channel</div>
                  <div className="mention-item" style={{ padding: 10 }}>
                    <input placeholder="Channel name (e.g. Procurement)" style={{ marginBottom: 8 }} onChange={(e) => { window.__channelName = e.target.value; }} />
                    <button className="btn-primary sm" onClick={async () => {
                      const title = window.__channelName;
                      if (!title) { alert('Enter a channel name'); return; }
                      const members = chatStaff.map((s) => s.id);
                      const r = await api('/chat/conversations', { method: 'POST', body: JSON.stringify({ kind: 'group', title, members }) });
                      setChatConvs((await api('/chat/conversations')).conversations);
                      setActiveConv(await api(`/chat/conversations/${r.id}`));
                      setNewChannelOpen(false);
                    }}>Create channel</button>
                  </div>
                </div>
              )}
              <div className="chat-section-head">Channels</div>
              {chatConvs.filter((c) => c.kind === 'group').map((c) => (
                <div key={c.id} className={`chat-item ${activeConv?.conversation?.id === c.id ? 'active' : ''}`} onClick={async () => {
                  const fresh = await api(`/chat/conversations/${c.id}`);
                  setActiveConv(fresh);
                  const last = fresh.messages.length ? fresh.messages[fresh.messages.length - 1].id : 0;
                  if (last) markConvSeen(c.id, last);
                }}>
                  <div className="thread-ava">#</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <b>{c.title || 'Channel'}{c.dept && <span className="muted" style={{ fontSize: 11 }}> · {c.members.length} members</span>}</b>
                    {c.last && <div className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.last.sender_name ? c.last.sender_name.split(' ')[0] + ': ' : ''}{c.last.body}</div>}
                  </div>
                  {chatUnread[c.id] > 0 && <b className="unread-badge">{chatUnread[c.id]}</b>}
                </div>
              ))}
              <div className="chat-section-head">Direct messages</div>
              {chatConvs.filter((c) => c.kind === 'dm').map((c) => (
                <div key={c.id} className={`chat-item ${activeConv?.conversation?.id === c.id ? 'active' : ''}`} onClick={async () => {
                  const fresh = await api(`/chat/conversations/${c.id}`);
                  setActiveConv(fresh);
                  const last = fresh.messages.length ? fresh.messages[fresh.messages.length - 1].id : 0;
                  if (last) markConvSeen(c.id, last);
                }}>
                  <div className="thread-ava">{c.title ? c.title.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase() : <Icon name="user" size={16} />}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <b>{c.title || 'Direct message'}</b>
                    {c.last && <div className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.last.sender_name ? c.last.sender_name.split(' ')[0] + ': ' : ''}{c.last.body}</div>}
                  </div>
                  {chatUnread[c.id] > 0 && <b className="unread-badge">{chatUnread[c.id]}</b>}
                </div>
              ))}
              <div className="chat-section-head">Contacts</div>
              {chatStaff.filter((s) => s.id !== jwtPayload()?.staff_id).map((s) => (
                <div key={s.id} className="chat-item" onClick={async () => {
                  const r = await api('/chat/conversations', { method: 'POST', body: JSON.stringify({ kind: 'dm', with_staff_id: s.id }) });
                  setChatConvs((await api('/chat/conversations')).conversations);
                  const fresh = await api(`/chat/conversations/${r.id}`);
                  setActiveConv(fresh);
                  const last = fresh.messages.length ? fresh.messages[fresh.messages.length - 1].id : 0;
                  if (last) markConvSeen(r.id, last);
                }}>
                  <div className="thread-ava">{s.name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <b>{s.name}</b>
                    <div className="muted" style={{ fontSize: 12 }}>{s.role || 'Staff'}{s.department ? ' · ' + s.department : ''}</div>
                  </div>
                </div>
              ))}
            </div>
            <div className="chat-window">
              {activeConv ? (
                <>
                  <div className="chat-header">
                    <b>{activeConv.conversation.kind === 'dm' ? <><Icon name="user" size={14} /> {activeConv.conversation.title}</> : <># {activeConv.conversation.title || 'Channel'}</>}</b>
                    {activeConv.conversation.kind === 'group' && <span className="muted">{activeConv.conversation.members.length} members</span>}
                  </div>
                  <div className="chat-messages">
                    {activeConv.messages.map((m) => {
                      const myStaff = jwtPayload()?.staff_id;
                      const mine = myStaff ? m.sender_staff_id === myStaff : m.sender_staff_id === null;
                      return (
                        <div key={m.id} className={`bubble-row ${mine ? 'mine' : ''}`}>
                          <div className="bubble">
                            {!mine && <div className="bubble-sender">{m.sender_name || 'System'}</div>}
                            <div>{m.body}</div>
                          </div>
                        </div>
                      );
                    })}
                    {activeConv.messages.length === 0 && <p className="muted" style={{ padding: 16 }}>No messages yet, say hello</p>}
                  </div>
                  <div className="chat-composer">
                    <div style={{ position: 'relative', flex: 1 }}>
                      <input
                        placeholder="Type a message… @ to mention"
                        value={chatDraft}
                        onChange={(e) => { setChatDraft(e.target.value); setChatMentionOpen(e.target.value.endsWith('@')); }}
                        onKeyDown={async (e) => {
                          if (e.key === 'Enter' && chatDraft.trim() && !chatMentionOpen) {
                            const body = chatDraft.replace(/@$/, '').trim();
                            await api(`/chat/conversations/${activeConv.conversation.id}/messages`, { method: 'POST', body: JSON.stringify({ body, mentions: chatMentioned, groups: chatGroups }) });
                            setChatDraft(''); setChatMentioned([]); setChatGroups([]);
                            setActiveConv(await api(`/chat/conversations/${activeConv.conversation.id}`));
                            setChatConvs((await api('/chat/conversations')).conversations);
                          }
                        }}
                      />
                      {chatMentionOpen && (
                        <div className="mention-pop" style={{ bottom: 44 }}>
                          <div className="mention-head">Tap to mention</div>
                          {['sales', 'support', 'inventory', 'hr', 'account'].map((g) => (
                            <div key={g} className="mention-item" onClick={() => { setChatGroups([...new Set([...chatGroups, g])]); setChatMentionOpen(false); setChatDraft((d) => d.replace(/@$/, '') + '@' + g + ' '); }}>
                              <Icon name="users" size={13} /> @{g} (whole team)
                            </div>
                          ))}
                          {chatStaff.map((s) => (
                            <div key={s.id} className="mention-item" onClick={() => { setChatMentioned([...new Set([...chatMentioned, s.id])]); setChatMentionOpen(false); setChatDraft((d) => d.replace(/@$/, '') + '@' + s.name.split(' ')[0] + ' '); }}>
                              {s.name} <span className="muted">· {s.department}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <button className="btn-primary sm" onClick={async () => {
                      if (!chatDraft.trim()) return;
                      await api(`/chat/conversations/${activeConv.conversation.id}/messages`, { method: 'POST', body: JSON.stringify({ body: chatDraft.trim(), mentions: chatMentioned, groups: chatGroups }) });
                      setChatDraft(''); setChatMentioned([]); setChatGroups([]);
                      setActiveConv(await api(`/chat/conversations/${activeConv.conversation.id}`));
                      setChatConvs((await api('/chat/conversations')).conversations);
                    }}>Send</button>
                  </div>
                </>
              ) : (
                <div className="chat-empty">
                  <div style={{ fontSize: 40 }}><Icon name="chat" size={14} /></div>
                  <p className="muted">Select a conversation, or hit + New to DM a teammate.</p>
                </div>
              )}
            </div>
          </div>
        )}

        {view === 'invoices' && (
          <div className="card">
            {invView === 'list' && (
              <>
                <div className="inv-head">
                  <h3><Icon name="receipt" size={14} /> Invoicing</h3>
                  {!isGuest && opsMode && <button className="btn-primary sm" onClick={newInvoice}>+ New Invoice</button>}
                  {!opsMode && <span className="muted" style={{ fontSize: 12 }}>Invoices are raised by admin/accounts, you raise orders.</span>}
                </div>
                <div className="kpis">
                  <div className="kpi"><div className="label">Receivables</div><div className="value">{fmt(receivables)}</div></div>
                  <div className="kpi"><div className="label">Overdue</div><div className="value">{invCounts.overdue || 0}</div></div>
                  <div className="kpi"><div className="label">Sent</div><div className="value">{invCounts.sent || 0}</div></div>
                  <div className="kpi"><div className="label">Paid</div><div className="value">{invCounts.paid || 0}</div></div>
                </div>
                <div className="channel-tabs" style={{ marginBottom: 10 }}>
                  {[['all', 'All'], ['draft', 'Drafts'], ['sent', 'Sent'], ['partial', 'Partial'], ['overdue', 'Overdue'], ['paid', 'Paid']].map(([k, label]) => (
                    <button key={k} className={`channel-tab ${invFilter === k ? 'active' : ''}`} onClick={() => setInvFilter(k)}>{label}</button>
                  ))}
                </div>
                {invoices.length === 0 && (
                  <div className="empty-coach">
                    <div className="empty-coach-icon">🧾</div>
                    <b>No invoices yet</b>
                    <p className="muted">Raise your first invoice in under a minute: pick a customer, pick products, send the link. Your customer can pay online and the payment lands in your ledger automatically.</p>
                    {!isGuest && opsMode && <button className="btn-primary sm" onClick={newInvoice}>+ New Invoice</button>}
                  </div>
                )}
                {invoices.filter((i) => invFilter === 'all' || i.status === invFilter).map((i) => (
                  <div key={i.id} className="inv-row" onClick={() => openInvoice(i)}>
                    <div className="thread-ava"><Icon name="receipt" size={14} /></div>
                    <div className="thread-info">
                      <b>{i.company || i.name}</b>
                      <span>{i.number} · due {i.due_date}{i.currency !== 'NGN' ? ` · ${i.currency}` : ''}</span>
                    </div>
                    <div className="inv-right">
                      <div className="inv-amt">{fmtCur(i.total, i.currency)}</div>
                      {i.currency !== 'NGN' && <div className="muted inv-equiv">≈ {fmt(i.ngn_total)}</div>}
                      <span className={`chip ${i.status}`}>{i.status}</span>
                    </div>
                  </div>
                ))}
              </>
            )}

            {invView === 'new' && newInv && (
              <>
                <h3>New Invoice</h3>
                <select value={newInv.contact_id} onChange={(e) => setNewInv({ ...newInv, contact_id: e.target.value })}>
                  <option value="">Select customer…</option>
                  {contacts.map((c) => <option key={c.id} value={c.id}>{c.company || c.name}</option>)}
                </select>
                <label className="inv-label">Due date</label>
                <input type="date" value={newInv.due_date} onChange={(e) => setNewInv({ ...newInv, due_date: e.target.value })} />
                <label className="inv-label">Currency</label>
                <select value={newInv.currency} onChange={(e) => setNewInv({ ...newInv, currency: e.target.value })}>
                  <option value="NGN">₦ Naira (NGN)</option>
                  <option value="USD">$ US Dollar (USD)</option>
                  <option value="EUR">€ Euro (EUR)</option>
                  <option value="GBP">£ British Pound (GBP)</option>
                </select>
                {fx && newInv.currency !== 'NGN' && (
                  <p className="muted fx-hint">1 {newInv.currency} ≈ {fmt(fx.rates[newInv.currency])} · prices are entered in naira and convert automatically, books stay in naira</p>
                )}
                <label className="inv-label">Items</label>
                <p className="muted" style={{ margin: '4px 0 8px' }}>Pick from your products, or type a custom line.</p>
                {newInv.items.map((it, idx) => (
                  <div key={idx} className="order-line">
                    <div className="inv-field">
                      <label className="inv-label" style={{ marginTop: 0 }}>Product</label>
                      <select
                        value={it.product_id || ''}
                        onChange={(e) => {
                          const items = [...newInv.items];
                          const p = products.find((x) => x.id === Number(e.target.value));
                          items[idx] = {
                            ...it,
                            product_id: p ? p.id : '',
                            description: p ? p.name : it.description,
                            unit_price: p && p.unit_price ? String(p.unit_price) : it.unit_price,
                          };
                          setNewInv({ ...newInv, items });
                        }}
                      >
                        <option value="">Pick from catalog…</option>
                        {products.map((p) => <option key={p.id} value={p.id}>{p.name} · ₦{p.unit_price}</option>)}
                      </select>
                    </div>
                    <div className="inv-field">
                      <label className="inv-label" style={{ marginTop: 0 }}>Description</label>
                      <input
                        placeholder="Description"
                        value={it.description}
                        onChange={(e) => {
                          const items = [...newInv.items];
                          items[idx] = { ...it, description: e.target.value };
                          setNewInv({ ...newInv, items });
                        }}
                      />
                    </div>
                    <div className="inv-field">
                      <label className="inv-label" style={{ marginTop: 0 }}>Quantity</label>
                      <input
                        type="number" min="1" placeholder="Qty" style={{ width: 90 }}
                        value={it.qty}
                        onChange={(e) => {
                          const items = [...newInv.items];
                          items[idx] = { ...it, qty: e.target.value };
                          setNewInv({ ...newInv, items });
                        }}
                      />
                    </div>
                    <div className="inv-field">
                      <label className="inv-label" style={{ marginTop: 0 }}>Unit price ₦</label>
                      <input
                        type="number" min="0" placeholder="Unit ₦" style={{ width: 130 }}
                        value={it.unit_price}
                        onChange={(e) => {
                          const items = [...newInv.items];
                          items[idx] = { ...it, unit_price: e.target.value };
                          setNewInv({ ...newInv, items });
                        }}
                      />
                    </div>
                    <div className="inv-field line-total-field">
                      <label className="inv-label" style={{ marginTop: 0 }}>Line total</label>
                      <div className="line-total">{fmtCur(convPreview((Number(it.qty) || 0) * (Number(it.unit_price) || 0), newInv.currency), newInv.currency)}</div>
                    </div>
                    <button className="btn-ghost sm remove-line" onClick={() => setNewInv({ ...newInv, items: newInv.items.filter((_, j) => j !== idx) })}>Remove</button>
                  </div>
                ))}
                <button className="btn-ghost sm" onClick={() => setNewInv({ ...newInv, items: [...newInv.items, { description: '', qty: 1, unit_price: '' }] })}>+ Add item</button>
                <div className="inv-line" style={{ marginTop: 12 }}>
                  <span>Add VAT (7.5%)</span>
                  <label className="switch">
                    <input type="checkbox" checked={newInv.apply_vat !== false} onChange={(e) => setNewInv({ ...newInv, apply_vat: e.target.checked })} />
                    <span className="slider" />
                  </label>
                </div>
                <div className="inv-kpis" style={{ marginTop: 12 }}>
                  <div className="inv-line"><span>Subtotal</span><span>{fmtCur(convPreview(newInv.items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unit_price) || 0), 0), newInv.currency), newInv.currency)}</span></div>
                  {newInv.apply_vat !== false && <div className="inv-line"><span>VAT (7.5%)</span><span>{fmtCur(convPreview(Math.round(newInv.items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unit_price) || 0), 0) * 0.075), newInv.currency), newInv.currency)}</span></div>}
                  <div className="inv-line"><b>Total</b><b>{fmtCur(convPreview(newInv.items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unit_price) || 0), 0) + (newInv.apply_vat !== false ? Math.round(newInv.items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unit_price) || 0), 0) * 0.075) : 0), newInv.currency), newInv.currency)}</b></div>
                </div>
                <div className="quick-actions">
                  <button className="btn-primary" onClick={saveInvoice}>{newInv.apply_vat !== false ? 'Save invoice (VAT included)' : 'Save invoice (no VAT)'}</button>
                  <button className="btn-ghost" onClick={() => setInvView('list')}>Cancel</button>
                </div>
              </>
            )}

            {invView === 'detail' && activeInv && (invEdit ? (
              <div>
                <h3><Icon name="pencil" size={14} /> Edit draft invoice {activeInv.number}</h3>
                <label className="inv-label">Due date</label>
                <input type="date" value={invEdit.due_date} onChange={(e) => setInvEdit({ ...invEdit, due_date: e.target.value })} />
                <label className="inv-label">Currency</label>
                <select value={invEdit.currency} onChange={(e) => setInvEdit({ ...invEdit, currency: e.target.value })}>
                  <option value="NGN">₦ Naira (NGN)</option>
                  <option value="USD">$ US Dollar (USD)</option>
                  <option value="EUR">€ Euro (EUR)</option>
                  <option value="GBP">£ British Pound (GBP)</option>
                </select>
                <label className="inv-label">Items</label>
                {invEdit.items.map((it, idx) => (
                  <div key={idx} className="inv-item-row">
                    <input
                      placeholder="Description"
                      value={it.description}
                      onChange={(e) => {
                        const items = [...invEdit.items];
                        items[idx] = { ...it, description: e.target.value };
                        setInvEdit({ ...invEdit, items });
                      }}
                    />
                    <input
                      type="number" min="1" placeholder="Qty" style={{ width: 64 }}
                      value={it.qty}
                      onChange={(e) => {
                        const items = [...invEdit.items];
                        items[idx] = { ...it, qty: e.target.value };
                        setInvEdit({ ...invEdit, items });
                      }}
                    />
                    <input
                      type="number" min="0" placeholder="Unit" style={{ width: 100 }}
                      value={it.unit_price}
                      onChange={(e) => {
                        const items = [...invEdit.items];
                        items[idx] = { ...it, unit_price: e.target.value };
                        setInvEdit({ ...invEdit, items });
                      }}
                    />
                    <button className="btn-ghost sm" onClick={() => setInvEdit({ ...invEdit, items: invEdit.items.filter((_, j) => j !== idx) })}>✕</button>
                  </div>
                ))}
                <button className="btn-ghost sm" onClick={() => setInvEdit({ ...invEdit, items: [...invEdit.items, { description: '', qty: 1, unit_price: '' }] })}>+ Add item</button>
                <div className="quick-actions">
                  <button className="btn-primary" onClick={saveInvEdit}>Save changes (totals recomputed)</button>
                  <button className="btn-ghost" onClick={() => setInvEdit(null)}>Cancel</button>
                </div>
              </div>
            ) : (
              <>
                <div className="convo-head">
                  <button className="btn-ghost" onClick={() => setInvView('list')}><Icon name="chevL" size={12} /></button>
                  <div><b>{activeInv.number}</b><span className="muted">{activeInv.company || activeInv.name} · issued {activeInv.issue_date} · due {activeInv.due_date}</span></div>
                  <span className={`chip ${activeInv.status}`}>{activeInv.status}</span>
                </div>
                <div className="inv-items">
                  {invItems.map((it) => (
                    <div key={it.id} className="inv-line">
                      <span>{it.description} × {it.qty}</span>
                      <span>{fmtCur(it.amount, activeInv.currency)}</span>
                    </div>
                  ))}
                  <div className="inv-line muted"><span>Subtotal</span><span>{fmtCur(activeInv.subtotal, activeInv.currency)}</span></div>
                  <div className="inv-line muted"><span>VAT (7.5%)</span><span>{fmtCur(activeInv.tax, activeInv.currency)}</span></div>
                  <div className="inv-line total"><span>Total</span><span>{fmtCur(activeInv.total, activeInv.currency)}</span></div>
                  {activeInv.currency !== 'NGN' && (
                    <div className="inv-line muted"><span>Naira equivalent @ {Number(activeInv.fx_rate).toLocaleString()}</span><span>{fmt(activeInv.ngn_total)}</span></div>
                  )}
                </div>
                <div className="inv-actions">
                  {!isGuest && opsMode && activeInv.status === 'draft' && <button className="btn-primary act-primary" onClick={sendInvoice}>Mark as sent</button>}
                  {!isGuest && opsMode && (activeInv.status === 'sent' || activeInv.status === 'overdue') && <button className="btn-primary act-primary" onClick={payInvoice}>Mark as paid <Icon name="check" size={14} /></button>}
                  <div className="inv-actions-grid">
                    {!isGuest && opsMode && activeInv.status !== 'paid' && (
                      <>
                        <button className="act-btn" onClick={shareWhatsApp}><span><Icon name="chat" size={14} /></span>WhatsApp</button>
                        <button className="act-btn" onClick={copyPayLink}><span><Icon name="link" size={14} /></span>Copy link</button>
                      </>
                    )}
                    <button className="act-btn" onClick={downloadPdf}><span>⬇️</span>PDF</button>
                    <button className="act-btn" onClick={emailInvoice}><span>✉️</span>Email</button>
                    {!isGuest && opsMode && activeInv.status === 'draft' && <button className="act-btn" onClick={() => openInvEdit(activeInv, invItems)}><span><Icon name="pencil" size={14} /></span>Edit</button>}
                  </div>
                </div>
                {invPays && (
                  <div className="pay-block">
                    <h3 style={{ marginTop: 14, marginBottom: 8 }}><Icon name="banknote" size={14} /> Payments</h3>
                    <div className="pay-progress">
                      <div className="pay-bar"><div className="pay-fill" style={{ width: `${Math.min(100, (invPays.paid_ngn / Math.max(1, invPays.total)) * 100)}%` }} /></div>
                      <span className="muted">{fmt(invPays.paid_ngn)} paid of {fmt(invPays.total)}{invPays.remaining > 0 ? ` · ${fmt(invPays.remaining)} remaining` : ' · fully paid'}</span>
                    </div>
                    {!isGuest && activeInv.status !== 'paid' && (
                      payForm ? (
                        <div className="quick-form" style={{ marginTop: 10, flexWrap: 'wrap' }}>
                          <input type="number" min="1" placeholder="Amount ₦" style={{ width: 130 }} value={payForm.amount_ngn} onChange={(e) => setPayForm({ ...payForm, amount_ngn: e.target.value })} />
                          <input placeholder="Note (e.g. paid 40k of 100k)" value={payForm.note} onChange={(e) => setPayForm({ ...payForm, note: e.target.value })} />
                          <label className="logo-upload sm">
                            <Icon name="file" size={12} /> {payForm.proof ? payForm.proof.name : 'Attach proof (optional)'}
                            <input type="file" accept="image/*" hidden onChange={(e) => setPayForm({ ...payForm, proof: e.target.files?.[0] || null })} />
                          </label>
                          <button className="btn-primary sm" onClick={async () => {
                            const amount = Number(payForm.amount_ngn);
                            if (!(amount > 0)) { alert('Enter the amount received.'); return; }
                            let proof_data_url = null;
                            if (payForm.proof) {
                              proof_data_url = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(payForm.proof); });
                            }
                            await api(`/invoices/${activeInv.id}/payments`, { method: 'POST', body: JSON.stringify({ amount_ngn: amount, note: payForm.note, proof_data_url }) });
                            setPayForm(null);
                            setInvPays(await api(`/invoices/${activeInv.id}/payments`));
                          }}><Icon name="send" size={13} /> Submit for confirmation</button>
                          <button className="btn-ghost sm" onClick={() => setPayForm(null)}>Cancel</button>
                        </div>
                      ) : (
                        <button className="btn-ghost sm" style={{ marginTop: 8 }} onClick={() => setPayForm({ amount_ngn: '', note: '', proof: null })}><Icon name="plus" size={13} /> Record a payment (partial or full)</button>
                      )
                    )}
                    {(invPays.payments || []).map((p) => (
                      <div key={p.id} className="ledger-row">
                        <div className="thread-info">
                          <b>{fmt(p.amount_ngn)} · {p.method}{p.note ? ` · ${p.note}` : ''}</b>
                          <span>{String(p.created_at || '').slice(0, 16)}{p.rep_name ? ` · by ${p.rep_name}` : ''}{p.confirmer_name ? ` · confirmed by ${p.confirmer_name}` : ''}</span>
                        </div>
                        <div className="inv-right">
                          <span className={`chip ${p.status === 'confirmed' ? 'closed' : p.status === 'rejected' ? 'draft' : 'low'}`}>{p.status}</span>
                          {p.proof_file && <a className="btn-ghost sm" href={`${API}/payments/${p.id}/proof`} target="_blank" rel="noreferrer" onClick={(e) => { e.preventDefault(); const w = window.open('', '_blank'); fetch(`${API}/payments/${p.id}/proof`, { headers: { Authorization: `Bearer ${localStorage.getItem(tokenKey)}` } }).then((r) => r.blob()).then((b) => { w.location.href = URL.createObjectURL(b); }); }}>Proof</a>}
                          {opsMode && p.status === 'pending' && (
                            <>
                              <button className="btn-ghost sm" onClick={async () => { await api(`/payments/${p.id}/confirm`, { method: 'POST' }); setInvPays(await api(`/invoices/${activeInv.id}/payments`)); const d = await api('/invoices'); setInvoices(d.invoices); setInvCounts(d.counts); setReceivables(d.receivables); setActiveInv({ ...activeInv, status: (invPays.remaining - p.amount_ngn) <= 0.5 ? 'paid' : 'partial', paid_ngn: (activeInv.paid_ngn || 0) + p.amount_ngn }); }}>✓ Confirm</button>
                              <button className="btn-ghost sm" style={{ color: '#c0392b' }} onClick={async () => { await api(`/payments/${p.id}/reject`, { method: 'POST' }); setInvPays(await api(`/invoices/${activeInv.id}/payments`)); }}>✕ Reject</button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ))}
          </div>
        )}

        {view === 'followups' && (
          <div className="card">
            <div className="dept-pills" style={{ marginBottom: 10 }}>
              <button className={`pill ${bcTab === 'followups' ? 'active' : ''}`} onClick={() => setBcTab('followups')}>Follow-ups</button>
              <button className={`pill ${bcTab === 'templates' ? 'active' : ''}`} onClick={() => setBcTab('templates')}>Broadcast templates</button>
              <button className={`pill ${bcTab === 'queue' ? 'active' : ''}`} onClick={() => setBcTab('queue')}>Broadcast queue</button>
            </div>
            {bcTab === 'followups' && (<>
              <h3>Follow-ups</h3>
              {followups.length === 0 && <p className="muted">Nothing due today. 🎉</p>}
              {followups.map((f) => (
                <div key={f.contact_id} className="followup">
                  <b>{f.company || f.name}</b>, {f.reason}
                  <p>{f.draft}</p>
                </div>
              ))}
            </>)}
            {bcTab === 'templates' && (<>
              <div className="inv-head"><h3>Broadcast templates</h3>{!isGuest && !bcForm && <button className="btn-primary sm" onClick={() => setBcForm({ name: '', body: '' })}><Icon name="plus" size={13} /> New template</button>}</div>
              {bcForm && (
                <div className="quick-form" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
                  <input placeholder="Template name (e.g. New stock alert)" value={bcForm.name} onChange={(e) => setBcForm({ ...bcForm, name: e.target.value })} />
                  <input placeholder="Message body. Use {{name}} for the customer's name" value={bcForm.body} onChange={(e) => setBcForm({ ...bcForm, body: e.target.value })} />
                  <button className="btn-primary sm" onClick={async () => {
                    if (!bcForm.name || !bcForm.body) { alert('Name and body are required.'); return; }
                    await api('/broadcast-templates', { method: 'POST', body: JSON.stringify(bcForm) });
                    setBcForm(null); setBcTemplates((await api('/broadcast-templates')).templates || []);
                  }}><Icon name="check" size={13} /> Save</button>
                  <button className="btn-ghost sm" onClick={() => setBcForm(null)}>Cancel</button>
                </div>
              )}
              {bcTemplates.length === 0 && <p className="muted">No templates yet. Create one, then queue a broadcast to all customers or a tagged segment.</p>}
              {bcTemplates.map((t) => (
                <div key={t.id} className="ledger-row">
                  <div className="thread-info"><b>{t.name}</b><span>{t.body}</span></div>
                </div>
              ))}
            </>)}
            {bcTab === 'queue' && (<>
              <div className="inv-head"><h3>Broadcast queue</h3>{!isGuest && bcTemplates.length > 0 && !bcSendForm && <button className="btn-primary sm" onClick={() => setBcSendForm({ template_id: '', audience: 'all', segment_tag: '' })}><Icon name="send" size={13} /> New broadcast</button>}</div>
              {bcSendForm && (
                <div className="quick-form" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
                  <select value={bcSendForm.template_id} onChange={(e) => setBcSendForm({ ...bcSendForm, template_id: e.target.value })}>
                    <option value="">Template</option>
                    {bcTemplates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                  <select value={bcSendForm.audience} onChange={(e) => setBcSendForm({ ...bcSendForm, audience: e.target.value })}>
                    <option value="all">All customers</option>
                    <option value="segment">Tagged segment</option>
                  </select>
                  {bcSendForm.audience === 'segment' && <input placeholder="Tag (e.g. fm, lead)" value={bcSendForm.segment_tag} onChange={(e) => setBcSendForm({ ...bcSendForm, segment_tag: e.target.value })} />}
                  <button className="btn-primary sm" onClick={async () => {
                    if (!bcSendForm.template_id) { alert('Pick a template.'); return; }
                    const d = await api('/broadcasts', { method: 'POST', body: JSON.stringify(bcSendForm) });
                    alert(d.note);
                    setBcSendForm(null); setBroadcasts((await api('/broadcasts')).broadcasts || []);
                  }}><Icon name="check" size={13} /> Queue</button>
                  <button className="btn-ghost sm" onClick={() => setBcSendForm(null)}>Cancel</button>
                </div>
              )}
              {broadcasts.length === 0 && <p className="muted">No broadcasts yet. Queued broadcasts deliver automatically once your WhatsApp Business account goes live.</p>}
              {broadcasts.map((b) => (
                <div key={b.id} className="ledger-row">
                  <div className="thread-info">
                    <b>{b.template_name || `Broadcast #${b.id}`}</b>
                    <span className={`chip ${b.status === 'sent' ? 'closed' : b.status === 'queued' ? 'warn' : 'low'}`}>{b.status}</span>
                    <span>{b.audience}{b.segment_tag ? `: ${b.segment_tag}` : ''} · sent {b.sent_count} · {String(b.created_at || '').slice(0, 16)}</span>
                  </div>
                </div>
              ))}
            </>)}
          </div>
        )}

        {view === 'feedback' && (
          <div className="card">
            <div className="inv-head"><h3><Icon name="file" size={14} /> Conversation Feedback</h3>{!isGuest && <button className="btn-primary sm" onClick={() => setFbOpen(!fbOpen)}>+ Add feedback</button>}</div>
            <p className="muted">Capture what customers said on calls and visits, the AI reports use it.</p>
            {fbOpen && (
              <>
                <label className="inv-label">Customer (optional)</label>
                <select value={fbForm.contact_id} onChange={(e) => setFbForm({ ...fbForm, contact_id: e.target.value })}>
                  <option value="">General</option>
                  {contacts.map((c) => <option key={c.id} value={c.id}>{c.company || c.name}</option>)}
                </select>
                <textarea
                  className="fb-area"
                  placeholder="e.g. Called GPFI procurement, they said management is reviewing the proposal this week…"
                  value={fbForm.body}
                  onChange={(e) => setFbForm({ ...fbForm, body: e.target.value })}
                />
                <div className="quick-actions">
                  <button className="btn-primary" onClick={saveFeedback}>Save feedback</button>
                </div>
              </>
            )}
            {feedback.length === 0 && !fbOpen && <p className="muted">No feedback captured yet.</p>}
            {feedback.map((f) => (
              <div key={f.id} className="followup">
                <b>{f.company || f.name || 'General'}</b>
                <p>{f.body}</p>
                <div className="quick-actions">
                  <button className="btn-ghost sm" onClick={() => deleteFeedback(f.id)}><Icon name="trash" size={14} /></button>
                </div>
              </div>
            ))}
          </div>
        )}

        {view === 'reports' && (
          <div className="card">
            <h3><Icon name="chart" size={14} /> AI Activity Report</h3>
            <div className="card" style={{ background: 'var(--surface-2)', marginBottom: 12 }}>
              <div className="inv-head">
                <h3><Icon name="users" size={14} /> Team activity & staff reports</h3>
                <button className="btn-primary sm" onClick={async () => {
                  const d = await api('/reports/ai-team-day', { method: 'POST', body: JSON.stringify({}) });
                  if (d.empty) { alert(d.note); return; }
                  setTeamReport(d);
                }}><Icon name="sparkles" size={13} /> AI team summary for today</button>
              </div>
              {teamActivity && (
                <div style={{ marginBottom: 8 }}>
                  <div className="muted" style={{ fontSize: 12 }}>Activity for {teamActivity.date}: conversations, orders, payments and commission per staff member.</div>
                  {teamActivity.rows.map((r) => (
                    <div key={r.staff_id} className="inv-line" style={{ justifyContent: 'space-between' }}>
                      <span><b>{r.name}</b> · {r.interactions.length} conversation(s)</span>
                      <span className="muted" style={{ fontSize: 11 }}>{r.orders.length} orders · ₦{Number(r.payment_total).toLocaleString()} paid{me.id === 1 ? ` · ₦${Number(r.commission).toLocaleString()} commission` : ''}</span>
                    </div>
                  ))}
                </div>
              )}
              {teamReport && (
                <div className="card" style={{ background: 'var(--surface-2)', whiteSpace: 'pre-wrap' }}>
                  <b>Team report</b>
                  <div style={{ fontSize: 13 }}>{teamReport.summary}</div>
                </div>
              )}
              {savedReports.length > 0 && (
                <div style={{ marginTop: 8 }}>
                  <b>Saved AI reports</b>
                  {savedReports.slice(0, 8).map((r) => (
                    <div key={r.id} className="ledger-row">
                      <div className="thread-info">
                        <b>{r.staff_name} · {r.period} ({r.period_key})</b>
                        <span style={{ whiteSpace: 'pre-wrap', fontSize: 12.5 }}>{String(r.summary).slice(0, 240)}{String(r.summary).length > 240 ? '…' : ''}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="dept-pills">
              {[['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['quarterly', 'Quarterly'], ['biannual', 'Biannual'], ['year', 'Year-end']].map(([k, label]) => (
                <button key={k} className={`pill ${reportPeriod === k ? 'active' : ''}`} onClick={() => { setReportPeriod(k); setReport(null); }}>
                  {label}
                </button>
              ))}
            </div>
            <button className="btn-primary" onClick={generateReport} disabled={reportLoading}>
              {reportLoading ? 'Compiling…' : `Generate ${reportPeriod} report`}
            </button>
            {report && (
              <div className="report">
                <p className="muted">Generated {new Date(report.generated_at).toLocaleString()} · covers last {report.period === 'daily' ? '1 day' : report.period === 'weekly' ? '7 days' : report.period === 'monthly' ? '30 days' : report.period === 'quarterly' ? '90 days' : report.period === 'biannual' ? '182 days' : '365 days'}</p>
                {report.sections.map((s) => (
                  <div key={s.scope}>
                    <h3 style={{ marginTop: 14 }}>{s.title}</h3>
                    <ul className="ads-list">
                      {s.summary.map((line, i) => <li key={i}>{line}</li>)}
                    </ul>
                    <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>Recent items:</div>
                    {s.rows.length === 0 && <p className="muted">None in this period.</p>}
                    {s.rows.slice(0, 10).map((r, i) => (
                      <div key={i} className="inv-line muted">
                        <span>{(r.body || '').slice(0, 64)}</span>
                        <span>{r.status || ''}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {view === 'wallet' && (
          <div className="card">
            <div className="inv-head">
              <h3><Icon name="wallet" size={16} /> Wallet</h3>
              {walletData?.demo && <span className="chip draft">demo mode</span>}
            </div>
            <div className="kpis">
              <div className="kpi"><div className="label">Balance</div><div className="value">{fmt(walletData?.wallet?.balance_ngn || 0)}</div></div>
            </div>
            <div className="quick-actions" style={{ marginTop: 0 }}>
              {!isGuest && (
                <>
                  <button className="btn-primary sm" onClick={async () => {
                    const amt = window.prompt('Top-up amount (₦):');
                    if (!amt || !(Number(amt) > 0)) return;
                    await api('/wallet/topup', { method: 'POST', body: JSON.stringify({ amount_ngn: Number(amt), note: 'Top-up' }) });
                    setWalletData(await api('/wallet'));
                  }}><Icon name="down" size={13} /> Add money</button>
                  <button className="btn-ghost sm" onClick={async () => {
                    const amt = window.prompt('Payout amount (₦):');
                    if (!amt || !(Number(amt) > 0)) return;
                    const dest = window.prompt('Destination (bank / account):') || '';
                    try {
                      await api('/wallet/payout', { method: 'POST', body: JSON.stringify({ amount_ngn: Number(amt), destination: dest, note: 'Payout' }) });
                      setWalletData(await api('/wallet'));
                    } catch (e) { alert(e.message || 'Payout failed'); }
                  }}><Icon name="up" size={13} /> Send money out</button>
                </>
              )}
            </div>
            <h3 style={{ marginTop: 16 }}>Transactions</h3>
            {(walletData?.transactions || []).map((t) => (
              <div key={t.id} className="inv-row">
                <div className="thread-ava" style={{ background: t.direction === 'in' ? 'linear-gradient(135deg, #0b8f5c, #12b57b)' : 'linear-gradient(135deg, #8a5a44, #b06f52)' }}>
                  <Icon name={t.direction === 'in' ? 'down' : 'up'} size={15} />
                </div>
                <div className="thread-info">
                  <b>{t.kind === 'payment' ? 'Customer payment' : t.kind === 'topup' ? 'Top-up' : t.kind === 'payout' ? 'Payout' : 'Adjustment'}</b>
                  <span>{t.note}{t.ref_type && t.ref_id ? ` · ${t.ref_type} #${t.ref_id}` : ''} · {(t.created_at || '').slice(0, 16)}{t.by_name ? ' · ' + t.by_name : ''}</span>
                </div>
                <div className="inv-right">
                  <div className="inv-amt" style={{ color: t.direction === 'in' ? '#0b8f5c' : '#c0392b' }}>{t.direction === 'in' ? '+' : '−'}{fmt(t.amount_ngn)}</div>
                  {t.status === 'requested' && <span className="chip pending">requested</span>}
                </div>
              </div>
            ))}
            {(walletData?.transactions || []).length === 0 && <p className="muted">No money has moved yet. Customer payments land here automatically.</p>}
          </div>
        )}

        {view === 'expenses' && (
          <div className="card">
            <div className="inv-head">
              <h3><Icon name="receipt" size={16} /> Expenses</h3>
              {!isGuest && <button className="btn-primary sm" onClick={() => setExpenseForm({ category: 'Utilities', description: '', amount_ngn: '', expense_date: new Date().toISOString().slice(0, 10) })}><Icon name="plus" size={13} /> Log expense</button>}
            </div>
            {expenseForm && (
              <div className="quick-form">
                <select value={expenseForm.category} onChange={(e) => setExpenseForm({ ...expenseForm, category: e.target.value })}>
                  {(expenseData.categories || []).map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <input placeholder="What was it for?" value={expenseForm.description} onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })} />
                <input type="number" placeholder="Amount (₦)" value={expenseForm.amount_ngn} onChange={(e) => setExpenseForm({ ...expenseForm, amount_ngn: e.target.value })} />
                <input type="date" value={expenseForm.expense_date} onChange={(e) => setExpenseForm({ ...expenseForm, expense_date: e.target.value })} />
                <button className="btn-primary sm" onClick={async () => {
                  if (!(Number(expenseForm.amount_ngn) > 0)) { alert('Enter an amount'); return; }
                  await api('/expenses', { method: 'POST', body: JSON.stringify(expenseForm) });
                  setExpenseForm(null);
                  setExpenseData(await api('/expenses'));
                  if (expenseData.see_all) setExpenseReport(await api(`/expenses/report?month=${expenseMonth}`));
                }}>Save</button>
                <button className="btn-ghost sm" onClick={() => setExpenseForm(null)}>Cancel</button>
              </div>
            )}
            {expenseData.see_all && (
              <div className="kpis" style={{ marginTop: 14 }}>
                <div className="kpi">
                  <div className="label">{expenseFrom && expenseTo ? 'Range total' : 'Month total'}</div>
                  <div className="value">{fmt(expenseReport?.total ?? (expenseData.expenses || []).reduce((s, e) => s + (e.amount_ngn || 0), 0))}</div>
                </div>
                <div className="kpi">
                  <div className="label">Entries</div>
                  <div className="value">{(expenseData.expenses || []).length}</div>
                </div>
              </div>
            )}
            <div className="inv-head" style={{ marginTop: 10 }}>
              <span className="muted">Filter by specific dates (up to 12 months)</span>
              <div className="quick-actions" style={{ marginTop: 0 }}>
                <input type="date" value={expenseFrom} max={expenseTo} onChange={(e) => setExpenseFrom(e.target.value)} />
                <span className="muted">to</span>
                <input type="date" value={expenseTo} min={expenseFrom} onChange={(e) => setExpenseTo(e.target.value)} />
                <button className="btn-ghost sm" onClick={async () => {
                  const to = new Date(); const from = new Date(to.getFullYear(), to.getMonth() - 11, 1);
                  const f = from.toISOString().slice(0, 10); const t = to.toISOString().slice(0, 10);
                  setExpenseFrom(f); setExpenseTo(t);
                  setExpenseData(await api(`/expenses?from=${f}&to=${t}`));
                  if (expenseData.see_all) setExpenseReport(await api(`/expenses/report?from=${f}&to=${t}`));
                }}>Last 12 months</button>
                <button className="btn-primary sm" onClick={async () => {
                  if (!expenseFrom || !expenseTo) { alert('Pick both dates'); return; }
                  setExpenseData(await api(`/expenses?from=${expenseFrom}&to=${expenseTo}`));
                  if (expenseData.see_all) setExpenseReport(await api(`/expenses/report?from=${expenseFrom}&to=${expenseTo}`));
                }}>Apply</button>
              </div>
            </div>
            {(expenseData.expenses || []).filter((e) => (!expenseFrom || (e.expense_date || '') >= expenseFrom) && (!expenseTo || (e.expense_date || '') <= expenseTo)).map((e) => (
              <div key={e.id} className="inv-row">
                <div className="thread-ava"><Icon name="receipt" size={15} /></div>
                <div className="thread-info">
                  <b>{e.category}</b>
                  <span>{e.description || ', '}{e.staff_name ? ' · by ' + e.staff_name : ''} · {e.expense_date}</span>
                </div>
                <div className="inv-right">
                  <b>{fmt(e.amount_ngn)}</b>
                  {!isGuest && (e.staff_id === me?.staff_id || expenseData.see_all) && (
                    <button className="btn-ghost sm" onClick={async () => {
                      if (!window.confirm('Delete this expense?')) return;
                      await api(`/expenses/${e.id}`, { method: 'DELETE' });
                      setExpenseData(await api('/expenses'));
                    }}><Icon name="trash" size={13} /></button>
                  )}
                </div>
              </div>
            ))}
            {expenseData.see_all && expenseReport?.by_category?.length > 0 && (
              <>
                <h3 style={{ marginTop: 16 }}><Icon name="chart" size={14} /> {expenseReport.month || expenseMonth} by category</h3>
                {expenseReport.by_category.map((r) => (
                  <div key={r.category} className="inv-line">
                    <span>{r.category} <span className="muted">× {r.n}</span></span>
                    <span>{fmt(r.total)}</span>
                  </div>
                ))}
              </>
            )}
          </div>
        )}

        {view === 'books' && (
          <div className="card">
            <div className="inv-head">
              <h3><Icon name="book" size={16} /> Books</h3>
              <div className="dept-pills" style={{ margin: 0 }}>
                <button className={`pill ${booksTab === 'cashbook' ? 'active' : ''}`} onClick={() => setBooksTab('cashbook')}>Cash book</button>
                <button className={`pill ${booksTab === 'banksync' ? 'active' : ''}`} onClick={() => { setBooksTab('banksync'); refreshBankImports(); }}>Bank sync</button>
                <button className={`pill ${booksTab === 'statements' ? 'active' : ''}`} onClick={() => setBooksTab('statements')}>Statements</button>
              </div>
            </div>
            {booksSnapshot && (
              <div className="kpis" style={{ marginTop: 12 }}>
                <div className="kpi"><div className="label">Today's revenue</div><div className="value">{fmt(booksSnapshot.today_revenue)}</div></div>
                <div className="kpi"><div className="label">MTD profit</div><div className="value">{fmt(booksSnapshot.mtd_profit)}</div></div>
                <div className="kpi"><div className="label">Cash at hand</div><div className="value">{fmt(booksSnapshot.cash_position)}</div></div>
                <div className="kpi"><div className="label">Receivables</div><div className="value">{fmt(booksSnapshot.receivables)}</div><div className="sub">{fmt(booksSnapshot.overdue)} overdue</div></div>
                <div className="kpi"><div className="label">Payables</div><div className="value">{fmt(booksSnapshot.payables)}</div></div>
                <div className="kpi"><div className="label">Stock value</div><div className="value">{fmt(booksSnapshot.stock_value)}</div><div className="sub">{booksSnapshot.low_stock_count} low</div></div>
              </div>
            )}

            {booksTab === 'cashbook' && (
              <>
                <div className="inv-head" style={{ marginTop: 10 }}>
                  <span className="muted">Every naira in and out, by account</span>
                  <div className="quick-actions" style={{ marginTop: 0 }}>
                    <input type="month" value={booksMonth} onChange={(e) => { setBooksMonth(e.target.value); refreshBooks(e.target.value); }} />
                    <button className="btn-ghost sm" onClick={() => { setBooksMonth(''); refreshBooks(''); }}>All</button>
                    {!isGuest && <button className="btn-primary sm" onClick={() => setBooksForm({ date: new Date().toISOString().slice(0, 10), type: 'out', amount: '', category: 'Miscellaneous', description: '', party: '', account: 'cash' })}><Icon name="plus" size={13} /> Add entry</button>}
                  </div>
                </div>
                {booksForm && (
                  <div className="quick-form" style={{ flexWrap: 'wrap' }}>
                    <input type="date" value={booksForm.date} onChange={(e) => setBooksForm({ ...booksForm, date: e.target.value })} />
                    <select value={booksForm.type} onChange={(e) => setBooksForm({ ...booksForm, type: e.target.value })}>
                      <option value="in">Money in</option>
                      <option value="out">Money out</option>
                    </select>
                    <input type="number" placeholder="Amount (₦)" value={booksForm.amount} onChange={(e) => setBooksForm({ ...booksForm, amount: e.target.value })} />
                    <select value={booksForm.category} onChange={(e) => setBooksForm({ ...booksForm, category: e.target.value })}>
                      {(booksData?.categories || []).map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <select value={booksForm.account} onChange={(e) => setBooksForm({ ...booksForm, account: e.target.value })}>
                      <option value="cash">Cash</option>
                      <option value="bank">Bank</option>
                      <option value="momo">MoMo / Transfer</option>
                    </select>
                    <input placeholder="What was it for?" value={booksForm.description} onChange={(e) => setBooksForm({ ...booksForm, description: e.target.value })} />
                    <input placeholder="Party (who?)" value={booksForm.party} onChange={(e) => setBooksForm({ ...booksForm, party: e.target.value })} />
                    <button className="btn-primary sm" onClick={async () => {
                      if (!(Number(booksForm.amount) > 0)) { alert('Enter an amount'); return; }
                      await api('/books/transactions', { method: 'POST', body: JSON.stringify(booksForm) });
                      setBooksForm(null);
                      await refreshBooks();
                    }}>Save</button>
                    <button className="btn-ghost sm" onClick={() => setBooksForm(null)}>Cancel</button>
                  </div>
                )}
                <div className="inv-line" style={{ marginTop: 10 }}>
                  <span>Money in: <b>{fmt(booksData?.total_in || 0)}</b></span>
                  <span>Money out: <b>{fmt(booksData?.total_out || 0)}</b></span>
                  <span>Net: <b>{fmt((booksData?.total_in || 0) - (booksData?.total_out || 0))}</b></span>
                </div>
                {(booksData?.transactions || []).map((t) => (
                  <div key={t.id} className="inv-row">
                    <div className="thread-ava"><Icon name={t.type === 'in' ? 'down' : 'up'} size={15} /></div>
                    <div className="thread-info">
                      <b>{t.description || t.category}</b>
                      <span>{t.category} · {t.party || t.account} · {t.date}</span>
                    </div>
                    <div className="inv-right">
                      <b style={{ color: t.type === 'in' ? 'var(--green, #0b8f5c)' : 'var(--danger, #c0392b)' }}>{t.type === 'in' ? '+' : '−'}{fmt(t.amount)}</b>
                      {!isGuest && (
                        <button className="btn-ghost sm" onClick={async () => {
                          if (!window.confirm('Delete this entry?')) return;
                          await api(`/books/transactions/${t.id}`, { method: 'DELETE' });
                          await refreshBooks();
                        }}><Icon name="trash" size={13} /></button>
                      )}
                    </div>
                  </div>
                ))}
                {(booksData?.transactions || []).length === 0 && <p className="muted">No entries yet. Log the first one with Add entry.</p>}
              </>
            )}

            {booksTab === 'banksync' && (
              <>
                <div className="inv-head" style={{ marginTop: 10 }}>
                  <span className="muted">Upload a bank statement CSV — rows are matched to your records automatically</span>
                </div>
                {!isGuest && (
                  <div className="quick-form">
                    <input type="file" accept=".csv,text/csv" onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const reader = new FileReader();
                      reader.onload = async () => {
                        setBankCsvText(String(reader.result || ''));
                        try {
                          const d = await api('/books/bank-import', { method: 'POST', body: JSON.stringify({ csv: String(reader.result || '') }) });
                          setBankImportMsg(d);
                          await refreshBankImports();
                        } catch (err) { alert(err.message || 'Import failed'); }
                      };
                      reader.readAsText(f);
                    }} />
                    <textarea rows={3} placeholder="…or paste CSV rows here: Date,Description,Amount" value={bankCsvText} onChange={(e) => setBankCsvText(e.target.value)} />
                    <button className="btn-primary sm" onClick={async () => {
                      if (!bankCsvText.trim()) { alert('Pick a CSV file or paste rows'); return; }
                      try {
                        const d = await api('/books/bank-import', { method: 'POST', body: JSON.stringify({ csv: bankCsvText }) });
                        setBankImportMsg(d);
                        setBankCsvText('');
                        await refreshBankImports();
                      } catch (err) { alert(err.message || 'Import failed'); }
                    }}>Import</button>
                  </div>
                )}
                {bankImportMsg && (
                  <p className="muted" style={{ fontSize: 12.5 }}>
                    Imported {bankImportMsg.imported} row(s): {bankImportMsg.matched} matched automatically, {bankImportMsg.unmatched} waiting{bankImportMsg.skipped ? `, ${bankImportMsg.skipped} skipped` : ''}.
                    {(bankImportMsg.suggestions || []).length > 0 && ` ${bankImportMsg.suggestions.length} suggestion(s) listed on the rows below.`}
                  </p>
                )}
                <div className="dept-pills" style={{ marginTop: 8 }}>
                  {[['unmatched', 'Unmatched'], ['matched', 'Matched'], ['ignored', 'Ignored'], ['all', 'All']].map(([k, label]) => (
                    <button key={k} className={`pill ${bankStatus === k ? 'active' : ''}`} onClick={() => { setBankStatus(k); refreshBankImports(k); }}>{label}</button>
                  ))}
                </div>
                {(bankImports?.imports || []).map((r) => (
                  <div key={r.id} className="inv-row" style={{ alignItems: 'flex-start' }}>
                    <div className="thread-ava"><Icon name="banknote" size={15} /></div>
                    <div className="thread-info">
                      <b>{r.description}</b>
                      <span>{r.date} · <span style={{ color: Number(r.amount) >= 0 ? 'var(--green, #0b8f5c)' : 'var(--danger, #c0392b)' }}>{Number(r.amount) >= 0 ? '+' : '−'}{fmt(Math.abs(r.amount))}</span>
                        {r.status === 'matched' && ` · matched to ${r.tx_description || 'entry #' + r.matched_tx_id} (${r.tx_date || ''})`}
                        {r.status === 'ignored' && ' · ignored'}</span>
                    </div>
                    <div className="inv-right">
                      {r.status === 'unmatched' && !isGuest && (
                        <>
                          <select value={matchFor?.id === r.id ? (matchFor.txId || '') : ''} onChange={(e) => setMatchFor({ id: r.id, txId: e.target.value })}
                            onFocus={async () => { if (allBooksTx.length === 0) { try { setAllBooksTx((await api('/books/transactions')).transactions || []); } catch { /* n/a */ } } }}>
                            <option value="">Match to…</option>
                            {allBooksTx.map((t) => (
                              <option key={t.id} value={t.id}>{t.type === 'in' ? 'In' : 'Out'} ₦{Number(t.amount).toLocaleString()} · {t.description || t.category} · {t.date}</option>
                            ))}
                          </select>
                          <button className="btn-primary sm" onClick={async () => {
                            if (!matchFor?.txId) { alert('Pick a cash book entry first'); return; }
                            try {
                              await api(`/books/bank-imports/${r.id}/match`, { method: 'POST', body: JSON.stringify({ transaction_id: Number(matchFor.txId) }) });
                              setMatchFor(null);
                              await refreshBankImports();
                              await refreshBooks();
                            } catch (err) { alert(err.message || 'Match failed'); }
                          }}>Match</button>
                          <button className="btn-ghost sm" onClick={async () => { await api(`/books/bank-imports/${r.id}/ignore`, { method: 'POST' }); await refreshBankImports(); }}>Ignore</button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
                {(bankImports?.imports || []).length === 0 && <p className="muted">No rows here yet. Import a statement and the unmatched ones show up first.</p>}
              </>
            )}

            {booksTab === 'statements' && (
              <>
                <div className="dept-pills" style={{ marginTop: 10 }}>
                  {STMT_KINDS.map(([k, label]) => (
                    <button key={k} className={`pill ${stmtKind === k ? 'active' : ''}`} onClick={() => { setStmtKind(k); loadBooksStmt(k, stmtFrom, stmtTo); }}>{label}</button>
                  ))}
                </div>
                <div className="quick-actions" style={{ marginTop: 8 }}>
                  <input type="date" value={stmtFrom} onChange={(e) => setStmtFrom(e.target.value)} />
                  <span className="muted">to</span>
                  <input type="date" value={stmtTo} onChange={(e) => setStmtTo(e.target.value)} />
                  <button className="btn-primary sm" onClick={() => loadBooksStmt(stmtKind, stmtFrom, stmtTo)}>Apply</button>
                  <button className="btn-ghost sm" onClick={() => { setStmtFrom(''); setStmtTo(''); loadBooksStmt(stmtKind, '', ''); }}>Last 12 months</button>
                  <button className="btn-ghost sm" onClick={() => downloadBooksCsv(stmtKind, stmtFrom, stmtTo)}><Icon name="download" size={13} /> Download CSV</button>
                </div>
                {booksStmt && booksStmt.buckets && (
                  <div className="card" style={{ background: 'var(--surface-2)', marginTop: 10 }}>
                    {booksStmt.buckets.map((b) => (
                      <div key={b.month} className="inv-line">
                        <span>{b.month}</span>
                        {stmtKind === 'pl' && <><span>{fmt(b.revenue)}</span><span style={{ color: 'var(--danger, #c0392b)' }}>{fmt(b.expenses)}</span><b>{fmt(b.profit)}</b></>}
                        {stmtKind === 'cashflow' && <><span>{fmt(b.money_in)}</span><span style={{ color: 'var(--danger, #c0392b)' }}>{fmt(b.money_out)}</span><b>{fmt(b.net)}</b></>}
                      </div>
                    ))}
                    <div className="inv-line" style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                      <b>Total</b>
                      {stmtKind === 'pl' && <><b>{fmt(booksStmt.total_revenue)}</b><b>{fmt(booksStmt.total_expenses)}</b><b>{fmt(booksStmt.total_profit)}</b></>}
                      {stmtKind === 'cashflow' && <><b>{fmt(booksStmt.total_in)}</b><b>{fmt(booksStmt.total_out)}</b><b>{fmt(booksStmt.net)}</b></>}
                    </div>
                  </div>
                )}
                {booksStmt && booksStmt.rows && (
                  <div className="card" style={{ background: 'var(--surface-2)', marginTop: 10 }}>
                    {booksStmt.rows.slice(0, 50).map((r) => (
                      <div key={r.id ?? r.name ?? r.number} className="inv-line">
                        {stmtKind === 'receivables' && <><span><b>{r.number}</b> · {r.contact}</span><span>{r.due_date} · {r.status}</span><b>{fmt(r.balance)}</b></>}
                        {stmtKind === 'payables' && <><span><b>{r.category}</b> · {r.description}</span><span>{r.expense_date}</span><b>{fmt(r.amount)}</b></>}
                        {stmtKind === 'stock' && <><span><b>{r.name}</b> {r.sku ? `· ${r.sku}` : ''}</span><span>{r.stock} × {fmt(r.unit_cost)}</span><b>{fmt(r.value)}</b></>}
                      </div>
                    ))}
                    {booksStmt.rows.length === 0 && <p className="muted">Nothing in this period.</p>}
                    <div className="inv-line" style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                      <b>Total</b><b>{fmt(booksStmt.total)}</b>
                    </div>
                  </div>
                )}
                <div className="inv-head" style={{ marginTop: 16 }}>
                  <h3><Icon name="user" size={14} /> Customer statement</h3>
                </div>
                <div className="quick-actions" style={{ marginTop: 0 }}>
                  <select value={custStmtId} onChange={(e) => setCustStmtId(e.target.value)}>
                    <option value="">Pick a customer</option>
                    {contacts.map((c) => <option key={c.id} value={c.id}>{c.company || c.name}</option>)}
                  </select>
                  <button className="btn-primary sm" onClick={async () => {
                    if (!custStmtId) { alert('Pick a customer first'); return; }
                    try { setCustStmt(await api(`/books/customer-statement/${custStmtId}`)); } catch (e) { alert(e.message || 'Could not load the statement'); }
                  }}>Open statement</button>
                </div>
                {custStmt && (
                  <div className="card" style={{ background: 'var(--surface-2)', marginTop: 10 }}>
                    <div className="inv-line"><b>{custStmt.contact.company || custStmt.contact.name}</b><span className="muted">{custStmt.contact.phone || custStmt.contact.email || ''}</span></div>
                    <div className="inv-line"><span>Balance</span><b>{fmt(custStmt.balance)}</b></div>
                    {custStmt.invoices.length > 0 && (
                      <>
                        <div className="inv-line muted" style={{ fontSize: 12 }}><span>Invoices</span><span>Paid / Total</span></div>
                        {custStmt.invoices.map((i) => (
                          <div key={i.id} className="inv-line"><span>{i.number} · {i.status}</span><span>{fmt(i.paid_ngn || 0)} / {fmt(i.ngn_total || i.total)}</span></div>
                        ))}
                      </>
                    )}
                    {(custStmt.ledger || []).length > 0 && (
                      <>
                        <div className="inv-line muted" style={{ fontSize: 12, marginTop: 8 }}><span>Ledger</span><span>Balance after</span></div>
                        {custStmt.ledger.slice(-30).map((l) => (
                          <div key={l.id} className="inv-line">
                            <span style={{ fontSize: 12.5 }}>{String(l.created_at || '').slice(0, 10)} · {l.source}{l.source_ref ? ` ${l.source_ref}` : ''} {l.note ? `· ${l.note}` : ''}</span>
                            <span>{l.direction === 'debit' ? 'Dr' : 'Cr'} {fmt(l.amount_ngn)} → <b>{fmt(l.balance_after)}</b></span>
                          </div>
                        ))}
                      </>
                    )}
                    {!custStmt.ledger?.length && <p className="muted">No ledger entries yet.</p>}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {view === 'portal' && portal && (
          <div className="card">
            <h3><Icon name="user" size={14} /> My Portal, {portal.staff.name}</h3>
            <div className="inv-line"><span>Role</span><span>{portal.staff.role} · {portal.staff.department}</span></div>
            <div className="inv-line"><span>Salary</span><span>{fmt(portal.staff.salary)}/mo</span></div>
            <div className="inv-line"><span>HMO</span><span>{portal.staff.hmo_plan || ', '}</span></div>
            <div className="inv-line"><span>Bank</span><span>{portal.staff.bank || ', '}</span></div>

            <h3 style={{ marginTop: 14 }}>⏰ Attendance today</h3>
            {portal.today_attendance[0]?.clock_in ? (
              <div className="inv-line">
                <span>Clocked in {portal.today_attendance[0].clock_in}</span>
                <span>{portal.today_attendance[0].clock_out ? `out ${portal.today_attendance[0].clock_out}` : 'still in'}</span>
              </div>
            ) : <p className="muted">Not clocked in yet.</p>}
            <div className="quick-actions">
              {!portal.today_attendance[0]?.clock_in ? (
                <button className="btn-primary" onClick={async () => { await api('/attendance/clock-in', { method: 'POST', body: '{}' }); setPortal(await api('/me/portal')); }}>⏰ Clock in</button>
              ) : !portal.today_attendance[0].clock_out ? (
                <button className="btn-primary" onClick={async () => { await api('/attendance/clock-out', { method: 'POST', body: '{}' }); setPortal(await api('/me/portal')); }}><Icon name="clock" size={14} /> Clock out</button>
              ) : null}
            </div>

            <h3 style={{ marginTop: 14 }}><Icon name="receipt" size={14} /> My payslips</h3>
            {portal.payslips.length === 0 && <p className="muted">No payslips yet.</p>}
            {portal.payslips.map((p) => (
              <div key={p.id} className="inv-row">
                <div className="thread-ava"><Icon name="receipt" size={14} /></div>
                <div className="thread-info">
                  <b>{p.period} payslip</b>
                  <span>gross {fmt(p.gross)}{p.commission > 0 ? ` + commission ${fmt(p.commission)}` : ''} · pension −{fmt(p.pension)} · PAYE −{fmt(p.paye)}</span>
                </div>
                <div className="inv-right">
                  <div className="inv-amt">{fmt(p.net)}</div>
                  <button className="btn-ghost sm" onClick={async () => {
                    const res = await fetch(`${API}/payslips/${p.id}/pdf`, { headers: { Authorization: `Bearer ${localStorage.getItem(tokenKey)}` } });
                    const blob = await res.blob();
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url; a.download = `Payslip-${p.period}.pdf`;
                    document.body.appendChild(a); a.click(); a.remove();
                    URL.revokeObjectURL(url);
                  }}><Icon name="download" size={14} /> PDF</button>
                </div>
              </div>
            ))}

            <h3 style={{ marginTop: 14 }}><Icon name="banknote" size={14} /> My salary advances</h3>
            {portal.advances.length === 0 && <p className="muted">No advances requested.</p>}
            {portal.advances.map((a) => (
              <div key={a.id} className="inv-line">
                <span>{fmt(a.amount)}, {a.reason}</span>
                <span className={`chip ${a.status === 'pending' ? 'open' : a.status === 'approved' ? 'pending' : 'closed'}`}>{a.status}</span>
              </div>
            ))}
            <div className="quick-actions">
              <button className="btn-primary sm" onClick={async () => {
                const amount = prompt('Advance amount (₦):');
                if (!amount) return;
                const reason = prompt('Reason (optional):') || '';
                await api('/me/advances', { method: 'POST', body: JSON.stringify({ amount: Number(amount), reason }) });
                setPortal(await api('/me/portal'));
              }}>Request advance</button>
            </div>

            <h3 style={{ marginTop: 14 }}><Icon name="calendar" size={14} /> My leave</h3>
            {portal.leaves.length === 0 && <p className="muted">No leave requested.</p>}
            {portal.leaves.map((l) => (
              <div key={l.id} className="inv-line">
                <span>{l.type} · {l.start_date} → {l.end_date}</span>
                <span className={`chip ${l.status === 'pending' ? 'open' : l.status === 'approved' ? 'closed' : 'low'}`}>{l.status}</span>
              </div>
            ))}
            <div className="quick-actions">
              <button className="btn-primary sm" onClick={async () => {
                const start = prompt('Start date (YYYY-MM-DD):');
                const end = prompt('End date (YYYY-MM-DD):');
                if (!start || !end) return;
                await api('/me/leaves', { method: 'POST', body: JSON.stringify({ type: 'annual', start_date: start, end_date: end }) });
                setPortal(await api('/me/portal'));
              }}>Request leave</button>
            </div>

            <h3 style={{ marginTop: 14 }}><Icon name="calendar" size={14} /> My shifts (next 7 days)</h3>
            {portalShifts.length === 0 && <p className="muted">No shifts assigned yet.</p>}
            {portalShifts.map((sh) => (
              <div key={sh.id} className="inv-line">
                <span>{sh.date}</span>
                <span className="chip draft">{sh.shift}</span>
              </div>
            ))}

            <h3 style={{ marginTop: 14 }}><Icon name="banknote" size={14} /> My commissions</h3>
            {commissions.filter((c) => c.staff_id === jwtPayload()?.staff_id).map((c) => (
              <div key={c.staff_id}>
                <div className="inv-line"><span>Rate</span><span>{c.rate}%</span></div>
                <div className="inv-line"><span>This month ({c.period.paid_invoices} paid invoices · {fmt(c.period.sales_value)})</span><span className="inv-amt">{fmt(c.period.commission)}</span></div>
                <div className="inv-line"><span>All-time commission</span><span>{fmt(c.all_time.commission)}</span></div>
              </div>
            ))}
            {commissions.filter((c) => c.staff_id === jwtPayload()?.staff_id).length === 0 && <p className="muted">No commission data yet, your rate is set by HR.</p>}
          </div>
        )}

        {view === 'ads' && (
          <div className="card">
            <div className="inv-head"><h3><Icon name="megaphone" size={14} /> Ads Studio</h3>{adsForm ? null : !isGuest && <button className="btn-primary sm" onClick={() => setAdsForm({ name: '', objective: 'awareness', budget_ngn: '' })}><Icon name="plus" size={13} /> New campaign</button>}</div>
            {!adsData?.meta_live && <div className="notice"><b>Meta connection pending.</b> Your WhatsApp Business verification unlocks live ad delivery. Until then, plan campaigns and budgets here.</div>}
            {adsForm && (
              <div className="quick-form" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
                <input placeholder="Campaign name" value={adsForm.name} onChange={(e) => setAdsForm({ ...adsForm, name: e.target.value })} />
                <select value={adsForm.objective} onChange={(e) => setAdsForm({ ...adsForm, objective: e.target.value })}>
                  <option value="awareness">Awareness</option>
                  <option value="leads">Leads</option>
                  <option value="sales">Sales</option>
                </select>
                <input type="number" placeholder="Budget (₦)" value={adsForm.budget_ngn} onChange={(e) => setAdsForm({ ...adsForm, budget_ngn: e.target.value })} />
                <button className="btn-primary sm" onClick={async () => {
                  const d = await api('/ads', { method: 'POST', body: JSON.stringify(adsForm) });
                  alert(`Campaign saved. Zoria fee at 10%: ₦${d.fee.toLocaleString()} (deducted from your ad spend).`);
                  setAdsForm(null); setAdsData(await api('/ads'));
                }}><Icon name="check" size={13} /> Save</button>
                <button className="btn-ghost sm" onClick={() => setAdsForm(null)}>Cancel</button>
              </div>
            )}
            {(adsData?.campaigns || []).length === 0 && !adsForm && <p className="muted">No campaigns yet. Plan your first one above: budget goes to Meta, our fee is a simple 10% of ad spend.</p>}
            {(adsData?.campaigns || []).map((c) => (
              <div key={c.id} className="ledger-row">
                <div className="thread-info">
                  <b>{c.name}</b>
                  <span className={`chip ${c.status === 'active' ? 'closed' : c.status === 'paused' ? 'warn' : 'low'}`}>{c.status}</span>
                  <span>{c.objective} · budget ₦{Number(c.budget_ngn).toLocaleString()} · fee ₦{Math.round(Number(c.budget_ngn) * (c.fee_rate / 100)).toLocaleString()} · spend ₦{Number(c.spend_ngn).toLocaleString()}</span>
                </div>
                <div className="inv-right" style={{ flexDirection: 'row', gap: 6 }}>
                  {c.status !== 'active' && <button className="btn-ghost sm" onClick={async () => { await api(`/ads/${c.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'active' }) }); setAdsData(await api('/ads')); }}>Activate</button>}
                  {c.status === 'active' && <button className="btn-ghost sm" onClick={async () => { await api(`/ads/${c.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'paused' }) }); setAdsData(await api('/ads')); }}>Pause</button>}
                </div>
              </div>
            ))}
            <p className="muted" style={{ marginTop: 8 }}>AI copy and audience suggestions, live analytics, and ROI matching arrive with the Meta connection.</p>
          </div>
        )}

        {!me?.guest && (
          <div className="zuri-org">
            {zuriOpen && (
              <div className="zuri-panel">
                <div className="zuri-head"><b><Icon name="sparkles" size={14} /> Zuri, your AI assistant</b><button className="btn-ghost sm" onClick={() => setZuriOpen(false)}>✕</button></div>
                <div className="zuri-body">
                  {zuriOrg.length === 0 && <p className="muted">Ask me: who owes you, unpaid invoices, low stock, follow-ups, or how to do anything in the CRM.</p>}
                  {zuriOrg.map((m2, i) => <div key={i} className={`zuri-bubble ${m2.who}`}>{m2.text}</div>)}
                </div>
                <form className="zuri-send" onSubmit={(e) => { e.preventDefault(); const t = e.target.msg.value; e.target.msg.value = ''; sendZuri(t); }}>
                  <input name="msg" placeholder="Ask Zuri…" autoComplete="off" />
                  <button type="submit" className="btn-primary sm">Send</button>
                </form>
              </div>
            )}
            <button className="zuri-fab" onClick={() => setZuriOpen(!zuriOpen)}><Icon name="sparkles" size={18} /> Zuri</button>
          </div>
        )}
      </main>
    </div>
  );
}

function ReceiptThumb({ id, small }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let alive = true;
    fetch(API + '/receipts/' + id + '/image', { headers: { Authorization: 'Bearer ' + localStorage.getItem(tokenKey) } })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => { if (b && alive) setUrl(URL.createObjectURL(b)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [id]);
  if (!url) return null;
  return <img src={url} alt="receipt" style={{ height: small ? 44 : 120, borderRadius: 8, border: '1px solid var(--line)', cursor: 'zoom-in' }} onClick={(e) => { e.stopPropagation(); window.open(url, '_blank'); }} />;
}

function SuperAdminApp() {
  const [summary, setSummary] = useState(null);
  const [orgs, setOrgs] = useState([]);
  const [auditRows, setAuditRows] = useState([]);
  const [demoLinks, setDemoLinks] = useState([]);
  const [demoOrg, setDemoOrg] = useState('');
  const [demoLabel, setDemoLabel] = useState('');
  const [featureOrg, setFeatureOrg] = useState(null); // org id with the feature panel open
  const [signupEmails, setSignupEmails] = useState(null); // email-verification ledger
  const [zuriChats, setZuriChats] = useState([]); // in-app Zuri conversations across orgs
  const [zuriSessions, setZuriSessions] = useState([]); // hero-page Zuri chat sessions (grouped)
  const [loaded, setLoaded] = useState(false);
  const load = async () => {
    try {
      const [s, o, a, dl] = await Promise.all([api('/platform/summary'), api('/platform/orgs'), api('/platform/audit'), api('/platform/demo-links')]);
      setSummary(s); setOrgs(o.orgs || []); setAuditRows(a.rows || []); setDemoLinks(dl.links || []);
      api('/platform/signup-emails').then(setSignupEmails).catch(() => {});
      api('/platform/zuri-chats').then((d) => setZuriChats(d.rows || [])).catch(() => {});
      api('/zuri/logs').then((d) => {
        const bySess = {};
        for (const l of d.logs || []) { (bySess[l.session_id] = bySess[l.session_id] || []).push(l); }
        setZuriSessions(Object.entries(bySess).map(([sid, rows]) => ({ sid, rows: rows.slice(-6), count: rows.length, last: rows[rows.length - 1] })).slice(0, 20));
      }).catch(() => {});
    } catch (e) { console.error(e); }
    setLoaded(true);
  };
  useEffect(() => { load(); }, []);
  const logout = () => { localStorage.removeItem(tokenKey); location.reload(); };
  const fmt = (n) => '₦' + Number(n || 0).toLocaleString();
  return (
    <div className="platform-shell">
      <header className="platform-top">
        <div className="logo"><BrandMark className="logo-mark-img" /><div><b><span className="wm-omni">Zoria Access</span><span className="wm-crm">CRM</span></b><span>platform console</span></div></div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span className="chip closed">super admin</span>
          <button className="btn-ghost sm" onClick={load}>Refresh</button>
          <button className="btn-ghost sm" onClick={logout}><Icon name="logout" size={14} /> Log out</button>
        </div>
      </header>
      <main className="platform-main">
        <h1>Platform Console</h1>
        <p className="muted" style={{ textAlign: 'left' }}>You sit above every organization. Enter any org, reset passwords, control feature access. Every action is audit-logged.</p>
        {!loaded && <p className="muted">Loading organizations…</p>}
        {loaded && (
          <>
            <div className="kpis">
              <div className="kpi"><div className="label">Organizations</div><div className="value">{summary?.orgs ?? 0}</div></div>
              <div className="kpi"><div className="label">Staff members</div><div className="value">{summary?.staff ?? 0}</div></div>
              <div className="kpi"><div className="label">Contacts</div><div className="value">{summary?.contacts ?? 0}</div></div>
              <div className="kpi"><div className="label">Paid invoices</div><div className="value">{fmt(summary?.invoices_paid_value)}</div></div>
              <div className="kpi"><div className="label">Conversion fees earned</div><div className="value">{fmt(summary?.fees_earned_total)}</div></div>
              <div className="kpi"><div className="label">Wallet balances</div><div className="value">{fmt(summary?.wallet_balances)}</div></div>
              <div className="kpi"><div className="label">AI calls today</div><div className="value">{summary?.ai_calls_today ?? 0}</div></div>
            </div>
            <div className="card">
              <h3><Icon name="mail" size={15} /> Signup emails <span className="chip closed">{signupEmails?.verified_count ?? 0} verified</span> <span className="chip low">{signupEmails?.pending_count ?? 0} pending</span></h3>
              <p className="muted" style={{ fontSize: 12.5 }}>Every signup email and its verification status, fed live to the "Zoria Access - Signup Emails" sheet. Super admin sees everything.</p>
              {(signupEmails?.rows || []).length === 0 && <p className="muted">No signup events yet.</p>}
              {(signupEmails?.rows || []).slice(0, 12).map((r) => (
                <div key={r.id} className="inv-line">
                  <span><b>{r.email}</b> · {r.org}</span>
                  <span className="muted" style={{ fontSize: 11 }}>{r.event} · {String(r.created_at || '').slice(0, 16)} · <span className={`chip ${r.email_verified ? 'closed' : 'low'}`}>{r.email_verified ? 'verified' : 'pending'}</span>{r.synced ? ' · in sheet' : ' · syncing'}</span>
                </div>
              ))}
            </div>
            <div className="card">
              <h3><Icon name="chat" size={15} /> Zuri conversations (in-app)</h3>
              <p className="muted" style={{ fontSize: 12.5 }}>Every in-app Zuri exchange and escalation across all organizations.</p>
              {zuriChats.length === 0 && <p className="muted">No in-app conversations yet.</p>}
              {zuriChats.slice(0, 15).map((r) => (
                <div key={r.id} className="inv-line" style={{ alignItems: 'flex-start', flexDirection: 'column', gap: 4 }}>
                  <span><b>{r.business_name || r.email}</b> · <span className={`chip ${r.kind === 'zuri_escalation' ? 'warn' : 'closed'}`}>{r.kind === 'zuri_escalation' ? 'escalated' : 'chat'}</span> · <span className="muted" style={{ fontSize: 11 }}>{String(r.created_at || '').slice(0, 16)} · {r.source}</span></span>
                  <span style={{ fontSize: 12.5, whiteSpace: 'pre-wrap' }}>{String(r.body || '').slice(0, 280)}</span>
                </div>
              ))}
            </div>
            <div className="card">
              <h3><Icon name="sparkles" size={15} /> Zuri conversations (hero page)</h3>
              <p className="muted" style={{ fontSize: 12.5 }}>Website visitors chatting with Zuri before they sign up.</p>
              {zuriSessions.length === 0 && <p className="muted">No hero-page conversations yet.</p>}
              {zuriSessions.map((s) => (
                <div key={s.sid} className="inv-line" style={{ alignItems: 'flex-start', flexDirection: 'column', gap: 4 }}>
                  <span><b>{s.last?.session_id || s.sid}</b> · <span className="muted" style={{ fontSize: 11 }}>{s.count} messages · {String(s.last?.created_at || '').slice(0, 16)}</span></span>
                  <span style={{ fontSize: 12.5, whiteSpace: 'pre-wrap' }}>{s.rows.slice(-3).map((m) => `${m.who === 'visitor' ? 'Visitor' : m.who === 'human' ? 'Human' : 'Zuri'}: ${m.body}`).join('\n').slice(0, 280)}</span>
                </div>
              ))}
            </div>
            <div className="card">
              <h3><Icon name="building" size={15} /> Organizations</h3>
              {orgs.filter((o) => !o.is_guest).map((o) => (
                <div key={o.id}>
                  <div className="inv-row" style={{ gridTemplateColumns: '1fr auto' }}>
                    <div className="thread-info" style={{ paddingLeft: 8 }}>
                      <b>{o.business_name || o.email}</b>
                      <span>{o.email} · {o.staff} staff · {o.contacts} contacts · {o.invoices} invoices · fees earned {fmt(o.fees_earned_ngn)} · joined {String(o.created_at || '').slice(0, 10)}</span>
                    </div>
                    <div className="inv-right" style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                      <button className="btn-ghost sm" onClick={() => setFeatureOrg(featureOrg === o.id ? null : o.id)}>
                        <Icon name="settings" size={13} /> {featureOrg === o.id ? 'Close features' : 'Manage features'}
                      </button>
                      <button className="btn-ghost sm" onClick={async () => {
                        if (!window.confirm(`Sign in as ${o.business_name || o.email}? Your session switches to their account (2h). Audit logged.`)) return;
                        const r = await api('/platform/impersonate', { method: 'POST', body: JSON.stringify({ user_id: o.id }) });
                        localStorage.setItem(tokenKey, r.token);
                        location.reload();
                      }}><Icon name="right" size={13} /> Enter org</button>
                      <button className="btn-ghost sm" onClick={async () => {
                        const np = window.prompt(`New password for ${o.business_name || o.email} (min 8 chars):`);
                        if (!np) return;
                        await api(`/platform/orgs/${o.id}/password`, { method: 'POST', body: JSON.stringify({ new_password: np }) });
                        alert('Password reset and audit-logged.');
                      }}>Reset password</button>
                    </div>
                  </div>
                  {featureOrg === o.id && (
                    <div className="feat-panel">
                      <div className="feat-panel-head">
                        <b>Features for {o.business_name || o.email}</b>
                        <span className="quick-actions" style={{ marginTop: 0 }}>
                          <button className="btn-ghost sm" onClick={async () => {
                            const next = {};
                            for (const k of FEATURE_KEYS) next[k] = true;
                            await api(`/platform/orgs/${o.id}/features`, { method: 'PUT', body: JSON.stringify({ features: next }) });
                            await load();
                          }}>Enable all</button>
                          <button className="btn-ghost sm" onClick={async () => {
                            const next = {};
                            for (const k of FEATURE_KEYS) next[k] = false;
                            await api(`/platform/orgs/${o.id}/features`, { method: 'PUT', body: JSON.stringify({ features: next }) });
                            await load();
                          }}>Disable all</button>
                        </span>
                      </div>
                      {FEATURE_KEYS.map((k) => {
                        const cur = o.features || {};
                        const on = cur[k] !== false;
                        return (
                          <div key={k} className="feat-toggle">
                            <span>{k === 'inbox' ? 'WhatsApp Inbox' : k.replace(/_/g, ' ')}</span>
                            <label className="switch">
                              <input
                                type="checkbox"
                                checked={on}
                                onChange={async (e) => {
                                  const next = { ...cur, [k]: !on };
                                  await api(`/platform/orgs/${o.id}/features`, { method: 'PUT', body: JSON.stringify({ features: next }) });
                                  await load();
                                }}
                              />
                              <span className="slider" />
                            </label>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="card">
              <h3><Icon name="link" size={15} /> Demo links (shareable, revocable)</h3>
              <p className="muted" style={{ textAlign: 'left' }}>Create guest demo links for any organization. Revoke any link and it stops working instantly.</p>
              <div className="inv-item-row" style={{ alignItems: 'flex-end' }}>
                <div className="inv-field" style={{ maxWidth: 260 }}>
                  <label className="inv-label" style={{ marginTop: 0 }}>Organization</label>
                  <select value={demoOrg} onChange={(e) => setDemoOrg(e.target.value)}>
                    <option value="">Pick organization…</option>
                    {orgs.map((o) => <option key={o.id} value={o.id}>{o.business_name || o.email}</option>)}
                  </select>
                </div>
                <div className="inv-field">
                  <label className="inv-label" style={{ marginTop: 0 }}>Label (optional)</label>
                  <input placeholder="e.g. Investor pitch" value={demoLabel} onChange={(e) => setDemoLabel(e.target.value)} />
                </div>
                <button className="btn-primary sm" onClick={async () => {
                  if (!demoOrg) { alert('Pick an organization first'); return; }
                  const r = await api('/platform/demo-links', { method: 'POST', body: JSON.stringify({ user_id: Number(demoOrg), label: demoLabel }) });
                  setDemoLabel('');
                  await load();
                  window.prompt('Demo link (copy for sharing):', `${window.location.origin}${r.url}`);
                }}><Icon name="plus" size={13} /> Create demo link</button>
              </div>
              {demoLinks.length === 0 && <p className="muted">No demo links yet.</p>}
              {demoLinks.map((l) => (
                <div key={l.id} className="inv-line" style={{ marginTop: 8 }}>
                  <span><b>{l.business_name || l.email}</b> · {l.label || 'no label'} · <span className="muted">{l.active ? 'active' : 'revoked'} · {String(l.created_at || '').slice(0, 10)}</span></span>
                  <span style={{ display: 'flex', gap: 6 }}>
                    {l.active === 1 && <button className="btn-ghost sm" onClick={() => window.prompt('Demo link:', `${window.location.origin}/demo.html?token=${l.token}`)}>Copy link</button>}
                    {l.active === 1 && <button className="btn-ghost sm" style={{ color: '#c0392b' }} onClick={async () => {
                      if (!window.confirm('Revoke this link? Anyone holding it loses access instantly.')) return;
                      await api(`/platform/demo-links/${l.id}/revoke`, { method: 'POST' });
                      await load();
                    }}>Revoke</button>}
                    {l.active !== 1 && <span className="chip low">revoked</span>}
                  </span>
                </div>
              ))}
            </div>
            <div className="card">
              <h3><Icon name="shield" size={15} /> Audit trail</h3>
              {auditRows.length === 0 && <p className="muted">No platform actions recorded yet.</p>}
              {auditRows.map((a) => (
                <div key={a.id} className="inv-line">
                  <span>{a.action} · {a.detail || ''}</span>
                  <span className="muted">{(a.created_at || '').slice(0, 16)} · {a.admin_email}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function Landing({ onLogin, onStart, theme, onToggleTheme }) {
  const [zuriOpen, setZuriOpen] = useState(false);
  const [zuriMsgs, setZuriMsgs] = useState([{ who: 'zuri', text: "Hello! I'm Zuri, Zoria Access's assistant. Ask me about pricing, features, or book a demo, I reply instantly, 24/7." }]);
  const [zuriInput, setZuriInput] = useState('');
  const [zuriBusy, setZuriBusy] = useState(false);
  const zuriSend = async (text) => {
    const msg = (text ?? zuriInput).trim();
    if (!msg || zuriBusy) return;
    setZuriInput('');
    setZuriMsgs((m) => [...m, { who: 'user', text: msg }]);
    setZuriBusy(true);
    try {
      const sid = localStorage.getItem('zuri_session') || '';
      const r = await fetch(`${API}/zuri/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: msg, session_id: sid || undefined }) });
      const d = await r.json();
      if (d.session_id) localStorage.setItem('zuri_session', d.session_id);
      setTimeout(() => {
        setZuriMsgs((m) => [...m, { who: 'zuri', text: d.reply || 'Sorry, I could not process that. Try asking about pricing or a demo.' }]);
        setZuriBusy(false);
      }, 550);
    } catch {
      setTimeout(() => { setZuriMsgs((m) => [...m, { who: 'zuri', text: "I'm having a moment, try again in a few seconds, or start free and explore the app directly." }]); setZuriBusy(false); }, 550);
    }
  };
  const zuriChips = ['Pricing', 'Features', 'Book a demo', 'Talk to a human'];
  // poll for human replies while the panel is open
  useEffect(() => {
    if (!zuriOpen) return;
    let alive = true;
    const poll = async () => {
      const sid = localStorage.getItem('zuri_session');
      if (!sid) return;
      try {
        const r = await fetch(`${API}/zuri/session/${sid}`);
        if (!r.ok) return;
        const d = await r.json();
        if (alive && d.messages?.length) {
          setZuriMsgs((m) => {
            const ids = new Set(m.filter((x) => x.id).map((x) => x.id));
            return [...m, ...d.messages.filter((x) => !ids.has(x.id)).map((x) => ({ who: 'human', text: x.text, id: x.id }))];
          });
        }
      } catch { /* offline */ }
    };
    const iv = setInterval(poll, 5000);
    poll();
    return () => { alive = false; clearInterval(iv); };
  }, [zuriOpen]);


  const features = [
    ['trend', 'Sales CRM', 'Pipeline, follow-ups and Zuri-drafted messages that close deals while you sleep.'],
    ['chat', 'Unified Inbox', 'WhatsApp, Instagram, Messenger, TikTok and email, one thread per customer, unread badges on every channel.'],
    ['users', 'Support Desk', 'Your whole team handles enquiries at once, claim, respond in real time, never collide.'],
    ['package', 'Self-Updating Inventory', 'Stock deductions the moment an order is delivered or an invoice is paid, plus daily digests.'],
    ['receipt', 'Invoicing & Wallet', 'Branded invoices, payment links, a live wallet ledger and expenses with date-range reports.'],
    ['sparkles', 'Zuri AI', 'Your built-in assistant: drafts replies, chases follow-ups and chats with website visitors 24/7.'],
    ['briefcase', 'HR Suite', 'Staff, onboarding, payroll, advances, pension, HMO, leave and attendance in one panel.'],
    ['megaphone', 'Ads Studio', 'AI-planned Meta and Google ads with live ROI, pay only a percentage of ad spend.'],
  ];
  const cats = [
    ['building', 'Nano & Micro', 'Corner shops, side hustles, digital tools at naira prices, nothing to learn.'],
    ['card', 'Small Business', 'Retailers, salons, pharmacies, run sales, stock and WhatsApp in one app.'],
    ['globe', 'Medium & Enterprise', 'Facility managers, distributors, franchises, dashboards for every department.'],
  ];
  const tiers = [
    ['Basic', '₦13,999', '/month', '₦152,869/yr', ['1 user, 100 customer records', 'Products & stock levels', 'Invoice generation', 'Expense tracking'], 'Start with Basic'],
    ['Start', '₦24,999', '/month', '₦272,989/yr', ['3 users, 500 customer records', 'Full customer CRM & pipeline', 'WhatsApp inbox', 'Follow-ups & community support'], 'Start free trial'],
    ['Grow', '₦39,999', '/month', '₦436,789/yr', ['10 users, 5,000 customer records', 'Instagram, Messenger, TikTok & Email inbox', 'Zuri AI drafts + invoicing', 'Inventory, expenses & wallet'], 'Start free trial'],
    ['Scale', '₦59,999', '/month', '₦655,189/yr', ['Unlimited users & customer records', 'HR & payroll suite', 'Ads Studio (pay % of ad spend)', 'Priority support'], 'Talk to us'],
  ];
  return (
    <div className="landing">
      <header className="landing-nav">
        <div className="logo"><BrandMark className="logo-mark-img" /><div><b><span className="wm-omni">Zoria Access</span><span className="wm-crm">CRM</span></b><span>beta</span></div></div>
        <nav className="landing-links">
          <a href="#features">Features</a>
          <a href="#categories">Who it's for</a>
          <a href="#pricing">Pricing</a>
        </nav>
        <button className="btn-ghost" onClick={onLogin}>Log in</button>
        <button className="icon-btn" onClick={onToggleTheme} aria-label="Toggle dark mode" title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
        </button>
      </header>

      <section className="hero">
        {sessionStorage.getItem('omnicrm_demo') && (
          <div className="demo-banner">
            You're in a read-only guest demo, log in with <b>guest@omnicrm.ng</b> / <b>guest-demo</b> to explore. Changes are disabled.
          </div>
        )}
        <h1>One affordable platform for every Nigerian business.</h1>
        <p className="hero-sub">From a one person shop to a multi branch enterprise, Zoria Access CRM gives you the customer intelligence, sales power and automation that only big companies could afford before. AI does the heavy lifting. WhatsApp is the front door.</p>
        <div className="hero-cta">
          <button className="btn-primary big" onClick={onStart}>Start free</button>
          <a className="btn-ghost big" href="#pricing">See pricing</a>
        </div>
      </section>

      <section id="features" className="landing-section">
        <h2>Everything large retailers have, for everyone else</h2>
        <div className="feat-grid">
          {features.map(([icon, title, desc]) => (
            <div key={title} className="feat">
              <div className="feat-icon"><Icon name={icon} size={20} /></div>
              <b>{title}</b>
              <p>{desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="categories" className="landing-section alt">
        <h2>Built for every size of business</h2>
        <div className="cat-grid">
          {cats.map(([icon, title, desc]) => (
            <div key={title} className="feat">
              <div className="feat-icon"><Icon name={icon} size={20} /></div>
              <b>{title}</b>
              <p>{desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="pricing" className="landing-section">
        <h2>Simple pricing, honest money</h2>
        <p className="muted" style={{ marginTop: -8 }}>From <b>₦13,999/month</b>. Pay yearly and save 9%. Basic plan: first month ₦5,999.</p>
        <div className="price-grid">
          {tiers.map(([name, price, per, yearly, perks, cta]) => (
            <div key={name} className="price-card">
              <b className="price-name">{name}</b>
              <div className="price-amt">{price}<span>{per}</span></div>
              {name === 'Basic' && <div className="price-trial">First month ₦5,999</div>}
              <div className="price-yearly">
                <b>{yearly}</b>
                <span>when paid yearly · save 9%</span>
              </div>
              <ul>
                {perks.map((p) => <li key={p}><Icon name="check" size={14} /> {p}</li>)}
              </ul>
              <button className={name === 'Basic' ? 'btn-primary' : 'btn-ghost'} onClick={onStart}>{cta}</button>
            </div>
          ))}
        </div>
        <p className="muted pricing-note">Ads Studio: no fixed fee, you pay a simple percentage of ad spend, and every campaign reports its ROI.</p>
      </section>

      <footer className="landing-footer">
        <div className="logo"><BrandMark className="logo-mark-img" /><div><b><span className="wm-omni">Zoria Access</span><span className="wm-crm">CRM</span></b><span>beta</span></div></div>
        <p className="muted">Made for Nigerian businesses · Lagos, Nigeria</p>
        <p className="muted">© 2026 Zoria Access CRM · <a href="/privacy.html" style={{ color: 'inherit' }}>Privacy & AI Disclosure</a></p>
      </footer>

      {zuriOpen ? (
        <div className="zuri-panel">
          <div className="zuri-head">
            <div className="zuri-ava">Z</div>
            <div>
              <b>Zuri</b>
              <span className="muted">Zoria Access CRM assistant · replies instantly</span>
            </div>
            <button className="icon-btn" onClick={() => setZuriOpen(false)} aria-label="Close chat"><Icon name="x" size={16} /></button>
          </div>
          <div className="zuri-body">
            {zuriMsgs.map((m, i) => (
              <div key={i} className={`zuri-msg ${m.who}`}>{m.text}</div>
            ))}
            {zuriBusy && <div className="zuri-msg zuri typing">Zuri is typing…</div>}
          </div>
          <div className="zuri-chips">
            {zuriChips.map((c) => <button key={c} className="chip" onClick={() => zuriSend(c)}>{c}</button>)}
          </div>
          <div className="zuri-input">
            <input
              placeholder="Type your question…"
              value={zuriInput}
              onChange={(e) => setZuriInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') zuriSend(); }}
            />
            <button className="btn-primary sm" onClick={() => zuriSend()}><Icon name="send" size={14} /></button>
          </div>
        </div>
      ) : (
        <button className="zuri-fab" onClick={() => setZuriOpen(true)} aria-label="Chat with Zuri">
          <span className="zuri-ava">Z</span>
          <span className="zuri-fab-label">Chat with Zuri</span>
        </button>
      )}
    </div>
  );
}

function Login({ mode, onSwitch, onBack, onLogin, onRegister }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [business, setBusiness] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [logo, setLogo] = useState(null);
  const [err, setErr] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [verifyEmail, setVerifyEmail] = useState('');
  const [verifyLink, setVerifyLink] = useState(null);
  const [resendMsg, setResendMsg] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    try {
      if (mode === 'login') await onLogin(email, password);
      else {
        let logo_data_url = null;
        if (logo) {
          logo_data_url = await new Promise((resolve) => {
            const fr = new FileReader();
            fr.onload = () => resolve(fr.result);
            fr.readAsDataURL(logo);
          });
        }
        const d = await onRegister(email, password, name, business, address, phone, accountNumber, bankName, logo_data_url);
        setVerifyEmail(email);
        setVerifyLink(d?.verification_url || null);
      }
    } catch (e2) {
      if (/verify your email/i.test(e2.message)) { setVerifyEmail(email); setResendMsg(''); }
      setErr(e2.message);
    }
  };
  const resendVerify = async () => {
    setResendMsg('');
    try {
      const d = await api('/auth/resend-verification', { method: 'POST', body: JSON.stringify({ email: verifyEmail }) });
      setVerifyLink(d.verification_url || null);
      setResendMsg(d.email_sent ? 'A fresh link is on its way to your inbox.' : 'Fresh link ready below.');
    } catch (e2) { setResendMsg(e2.message); }
  };
  if (verifyEmail) {
    return (
      <div className="center login">
        <div className="card login-card">
          <div className="logo"><BrandMark className="logo-mark-img" /><div><b><span className="wm-omni">Zoria Access</span><span className="wm-crm">CRM</span></b><span>beta</span></div></div>
          <h3>Verify your email</h3>
          <p className="muted">We sent a verification link to <b>{verifyEmail}</b>. Click it to activate your account, then log in.</p>
          {verifyLink && <p className="muted" style={{ wordBreak: 'break-all' }}>No email yet (sending is being wired up): <a href={verifyLink} target="_blank" rel="noreferrer">open your verification link</a></p>}
          <button className="btn-primary" onClick={resendVerify}>Resend verification link</button>
          {resendMsg && <p className="muted">{resendMsg}</p>}
          <button className="btn-ghost" onClick={() => { setVerifyEmail(''); setVerifyLink(null); setResendMsg(''); setErr(''); onSwitch('login'); }}>I have verified my email, take me to login</button>
          <button className="btn-ghost back" onClick={onBack}>← Back</button>
        </div>
      </div>
    );
  }
  return (
    <div className="center login">
      <div className="card login-card">
        <button className="btn-ghost back" onClick={onBack}>← Back</button>
        <div className="logo"><BrandMark className="logo-mark-img" /><div><b><span className="wm-omni">Zoria Access</span><span className="wm-crm">CRM</span></b><span>beta</span></div></div>
        <h3>{mode === 'login' ? 'Welcome back' : 'Create your business'}</h3>
        <form onSubmit={submit}>
          {mode === 'register' && (
            <>
              <input placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} required />
              <input placeholder="Business name" value={business} onChange={(e) => setBusiness(e.target.value)} />
              <input placeholder="Business address" value={address} onChange={(e) => setAddress(e.target.value)} />
              <input placeholder="Business phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
              <div className="bio-row">
                <input placeholder="Bank name" value={bankName} onChange={(e) => setBankName(e.target.value)} />
                <input placeholder="Account number" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} />
              </div>
              <label className="logo-upload">
                <Icon name="file" size={14} /> {logo ? logo.name : 'Upload your logo (optional)'}
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setLogo(e.target.files?.[0] || null)} hidden />
              </label>
              {logo && <p className="muted">Logo shows on your invoices and across the app.</p>}
            </>
          )}
          <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <div className="pw-wrap">
            <input type={showPw ? 'text' : 'password'} placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            <button type="button" className="pw-toggle" onClick={() => setShowPw(!showPw)} aria-label="Toggle password visibility">
              {showPw ? <Icon name="eyeOff" size={15} /> : <Icon name="eye" size={15} />}
            </button>
          </div>
          {err && <p className="err">{err}</p>}
          <button className="btn-primary" type="submit">{mode === 'login' ? 'Log in' : 'Create account'}</button>
        </form>
        <p className="muted switch" onClick={() => onSwitch(mode === 'login' ? 'register' : 'login')}>
          {mode === 'login' ? 'New here? Create an account' : 'Have an account? Log in'}
        </p>
      </div>
    </div>
  );
}
