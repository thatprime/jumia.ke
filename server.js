const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'ndzai2026';
const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY || '';
const META_PIXEL_ID = process.env.META_PIXEL_ID || '2294005824500868';
const META_CAPI_TOKEN = process.env.META_CAPI_TOKEN || 'EAAayFCJfm5oBTKfyn9eLOvlb2CW473cBrWY7SI6ywo9OYhD78rXOZBEEzRO9V6viwrq3kr6lfrZAjV6smyBRGk0E5JFzLYgyq53hmvuWAcHFLosPvQxBGqvQnAa8KYbfgZCIzm4aKoyYZAlbZBZAZAPBd6twIzO6MmEAJwZCUjpVRSkbTgRld1U8v2XWFRMFUAZDZD';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'transactions.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readTransactions() {
  try {
    if (!fs.existsSync(DB_FILE)) return [];
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function writeTransactions(list) {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
}

function upsertTransaction(record) {
  const list = readTransactions();
  const idx = list.findIndex(t => t.reference === record.reference);
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...record, updatedAt: new Date().toISOString() };
  } else {
    list.unshift({
      ...record,
      createdAt: record.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
  }
  writeTransactions(list);
  return idx >= 0 ? list[idx] : list[0];
}

// Capture raw body for Paystack webhook signature verification
app.use(express.json({
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));

// Simple HMAC token auth for /api/admin/*
const TOKEN_SECRET = crypto.createHash('sha256').update(ADMIN_PASSWORD + '_ndzai_salt').digest('hex');

function signToken(payload) {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(data).digest('base64url');
  if (sig !== expected) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function requireAdmin(req, res, next) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const decoded = verifyToken(token);
  if (!decoded) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

// Cached KES -> USD exchange rate
let cachedRate = { kesPerUsd: 129.0, fetchedAt: 0 };
async function getKesPerUsd() {
  if (Date.now() - cachedRate.fetchedAt < 3600 * 1000) {
    return cachedRate.kesPerUsd;
  }
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/USD');
    const json = await r.json();
    if (json && json.rates && json.rates.KES) {
      cachedRate = { kesPerUsd: Number(json.rates.KES), fetchedAt: Date.now() };
    }
  } catch {
    // Keep fallback rate
  }
  return cachedRate.kesPerUsd;
}

async function paystackRequest(endpoint) {
  if (!PAYSTACK_SECRET_KEY) return null;
  const resp = await fetch('https://api.paystack.co' + endpoint, {
    headers: { Authorization: 'Bearer ' + PAYSTACK_SECRET_KEY }
  });
  return resp.json();
}

// Log payment attempt when customer clicks Pay
app.post('/api/attempts', (req, res) => {
  const { reference, itemName, amount, currency, customerName, phone, email, paymentMethod, sourcePage } = req.body || {};
  if (!reference) return res.status(400).json({ error: 'Missing reference' });

  const item = upsertTransaction({
    reference,
    itemName: itemName || 'Product',
    amount: Number(amount) || 0,
    currency: currency || 'KES',
    customerName: customerName || 'Customer',
    phone: phone || '',
    email: email || '',
    paymentMethod: paymentMethod || 'mpesa',
    sourcePage: sourcePage || '/',
    status: 'pending'
  });

  res.json({ ok: true, transaction: item });
});

// Update attempt status from client callback/close
app.post('/api/attempts/update', async (req, res) => {
  const { reference, status, paystackRef } = req.body || {};
  if (!reference) return res.status(400).json({ error: 'Missing reference' });

  let finalStatus = status || 'abandoned';
  let channel = undefined;
  let verifiedAmount = undefined;

  if (PAYSTACK_SECRET_KEY && finalStatus === 'success') {
    try {
      const verify = await paystackRequest('/transaction/verify/' + encodeURIComponent(paystackRef || reference));
      if (verify && verify.status && verify.data) {
        finalStatus = verify.data.status === 'success' ? 'success' : verify.data.status;
        channel = verify.data.channel;
        verifiedAmount = verify.data.amount / 100;
      }
    } catch {
      // Keep client status if Paystack verify temporarily fails
    }
  }

  const updated = upsertTransaction({
    reference,
    paystackRef: paystackRef || reference,
    status: finalStatus,
    ...(channel ? { paymentMethod: channel } : {}),
    ...(verifiedAmount !== undefined ? { amount: verifiedAmount } : {})
  });

  res.json({ ok: true, transaction: updated });
});

// Paystack Webhook endpoint
app.post('/api/webhook/paystack', (req, res) => {
  if (PAYSTACK_SECRET_KEY) {
    const signature = req.headers['x-paystack-signature'];
    const hash = crypto.createHmac('sha512', PAYSTACK_SECRET_KEY).update(req.rawBody || '').digest('hex');
    if (signature !== hash) {
      return res.status(401).send('Invalid signature');
    }
  }

  const event = req.body || {};
  const data = event.data || {};
  if (data.reference) {
    const statusMap = {
      'charge.success': 'success',
      'charge.failed': 'failed'
    };
    const status = statusMap[event.event] || data.status || 'pending';
    const customFields = (data.metadata && Array.isArray(data.metadata.custom_fields)) ? data.metadata.custom_fields : [];
    const findField = (key) => {
      const f = customFields.find(c => c.variable_name === key);
      return f ? f.value : '';
    };

    upsertTransaction({
      reference: data.reference,
      paystackRef: data.reference,
      amount: (Number(data.amount) || 0) / 100,
      currency: data.currency || 'KES',
      customerName: findField('customer_name') || (data.customer && data.customer.first_name) || 'Customer',
      phone: findField('phone') || (data.customer && data.customer.phone) || '',
      email: (data.customer && data.customer.email) || '',
      itemName: findField('product') || 'Paystack Order',
      paymentMethod: data.channel || 'mpesa',
      status,
      createdAt: data.created_at || new Date().toISOString()
    });
  }

  res.sendStatus(200);
});

// Admin Login
app.post('/api/admin/login', (req, res) => {
  const { password } = req.body || {};
  if (password !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Invalid password' });
  }
  const token = signToken({ role: 'admin', exp: Date.now() + 7 * 24 * 3600 * 1000 });
  res.json({ ok: true, token });
});

// Sync historical transactions from Paystack API
app.post('/api/admin/sync-paystack', requireAdmin, async (req, res) => {
  if (!PAYSTACK_SECRET_KEY) {
    return res.status(400).json({ error: 'PAYSTACK_SECRET_KEY not configured on server' });
  }
  try {
    const resp = await paystackRequest('/transaction?perPage=100');
    if (!resp || !resp.status || !Array.isArray(resp.data)) {
      return res.status(502).json({ error: 'Failed to fetch from Paystack' });
    }
    let count = 0;
    for (const tx of resp.data) {
      const customFields = (tx.metadata && Array.isArray(tx.metadata.custom_fields)) ? tx.metadata.custom_fields : [];
      const findField = (key) => {
        const f = customFields.find(c => c.variable_name === key);
        return f ? f.value : '';
      };
      upsertTransaction({
        reference: tx.reference,
        paystackRef: tx.reference,
        amount: (Number(tx.amount) || 0) / 100,
        currency: tx.currency || 'KES',
        customerName: findField('customer_name') || (tx.customer && tx.customer.first_name) || 'Customer',
        phone: findField('phone') || (tx.customer && tx.customer.phone) || '',
        email: (tx.customer && tx.customer.email) || '',
        itemName: findField('product') || 'Paystack Order',
        paymentMethod: tx.channel || 'mpesa',
        status: tx.status || 'pending',
        createdAt: tx.created_at || tx.transaction_date
      });
      count++;
    }
    res.json({ ok: true, synced: count });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin Dashboard Analytics
app.get('/api/admin/dashboard', requireAdmin, async (req, res) => {
  const range = req.query.range || '7d';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let start = null;
  let end = null;

  if (range === 'today') {
    start = startOfToday;
  } else if (range === 'yesterday') {
    start = new Date(startOfToday.getTime() - 24 * 3600 * 1000);
    end = startOfToday;
  } else if (range === '7d') {
    start = new Date(startOfToday.getTime() - 6 * 24 * 3600 * 1000);
  } else if (range === '30d') {
    start = new Date(startOfToday.getTime() - 29 * 24 * 3600 * 1000);
  }

  const all = readTransactions();
  const filtered = all.filter(t => {
    const dt = new Date(t.createdAt || t.updatedAt);
    if (start && dt < start) return false;
    if (end && dt >= end) return false;
    return true;
  });

  const kesPerUsd = await getKesPerUsd();

  let approvedKes = 0;
  let approvedCount = 0;
  let failedCount = 0;
  let abandonedCount = 0;
  let pendingCount = 0;

  const dailyMap = {};

  for (const t of filtered) {
    const amt = Number(t.amount) || 0;
    const dayKey = new Date(t.createdAt || t.updatedAt).toISOString().slice(0, 10);
    if (!dailyMap[dayKey]) {
      dailyMap[dayKey] = { date: dayKey, revenueKes: 0, approved: 0, attempts: 0 };
    }
    dailyMap[dayKey].attempts += 1;

    if (t.status === 'success') {
      approvedCount += 1;
      approvedKes += amt;
      dailyMap[dayKey].revenueKes += amt;
      dailyMap[dayKey].approved += 1;
    } else if (t.status === 'failed') {
      failedCount += 1;
    } else if (t.status === 'abandoned') {
      abandonedCount += 1;
    } else {
      pendingCount += 1;
    }
  }

  const totalAttempts = filtered.length;
  const approvalRate = totalAttempts > 0 ? Number(((approvedCount / totalAttempts) * 100).toFixed(1)) : 0;

  let paystackBalance = null;
  if (PAYSTACK_SECRET_KEY) {
    try {
      const bal = await paystackRequest('/balance');
      if (bal && bal.status && Array.isArray(bal.data)) {
        paystackBalance = bal.data.map(b => ({
          currency: b.currency,
          balance: (Number(b.balance) || 0) / 100
        }));
      }
    } catch {
      paystackBalance = null;
    }
  }

  const chartSeries = Object.values(dailyMap).sort((a, b) => a.date.localeCompare(b.date));

  res.json({
    range,
    kesPerUsd,
    hasPaystackSecret: Boolean(PAYSTACK_SECRET_KEY),
    paystackBalance,
    kpis: {
      approvedKes,
      approvedUsd: Number((approvedKes / kesPerUsd).toFixed(2)),
      totalAttempts,
      approvedCount,
      failedCount,
      abandonedCount,
      pendingCount,
      approvalRate
    },
    chartSeries,
    transactions: filtered.slice(0, 200)
  });
});

function sha256Norm(val) {
  if (!val) return undefined;
  return crypto.createHash('sha256').update(String(val).trim().toLowerCase()).digest('hex');
}

async function sendMetaCapiEvent({ event_name, event_id, event_source_url, client_ip_address, client_user_agent, fbp, fbc, custom_data, user_data }) {
  if (!META_PIXEL_ID || !META_CAPI_TOKEN) return null;
  const ud = {};
  if (user_data && user_data.email) ud.em = [sha256Norm(user_data.email)];
  if (user_data && user_data.phone) ud.ph = [sha256Norm(String(user_data.phone).replace(/\D+/g, ''))];
  if (client_ip_address) ud.client_ip_address = client_ip_address;
  if (client_user_agent) ud.client_user_agent = client_user_agent;
  if (fbp) ud.fbp = fbp;
  if (fbc) ud.fbc = fbc;

  const payload = {
    data: [
      {
        event_name: event_name || 'PageView',
        event_time: Math.floor(Date.now() / 1000),
        event_id: event_id || ('srv_' + Date.now()),
        action_source: 'website',
        event_source_url: event_source_url || 'https://ndzaifamily.tech/',
        user_data: ud,
        ...(custom_data && Object.keys(custom_data).length > 0 ? { custom_data } : {})
      }
    ]
  };

  try {
    const resp = await fetch(
      `https://graph.facebook.com/v21.0/${META_PIXEL_ID}/events?access_token=${encodeURIComponent(META_CAPI_TOKEN)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }
    );
    return await resp.json();
  } catch {
    return null;
  }
}

// Meta Conversions API endpoint
app.post('/api/capi', async (req, res) => {
  const body = req.body || {};
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;
  const result = await sendMetaCapiEvent({
    event_name: body.event_name || 'PageView',
    event_id: body.event_id,
    event_source_url: body.event_source_url,
    client_ip_address: ip,
    client_user_agent: body.client_user_agent || req.headers['user-agent'],
    fbp: body.fbp,
    fbc: body.fbc,
    custom_data: body.custom_data,
    user_data: body.user_data
  });
  res.json({ ok: true, meta: result });
});

// Serve static files & clean URLs
app.use(express.static(__dirname, { extensions: ['html'] }));

const cleanRouteMap = {
  '/combotv': 'tv-combo.html',
  '/kitchencombo': 'kitchen-combo.html',
  '/cookware': 'cookware.html',
  '/panelas': 'cookware.html',
  '/applecombo': 'apple-combo.html',
  '/micro': 'micro.html',
  '/painel': 'admin/index.html',
  '/admin': 'admin/index.html'
};

Object.entries(cleanRouteMap).forEach(([route, file]) => {
  app.get(route, (req, res) => {
    res.sendFile(path.join(__dirname, file));
  });
});

// Ensure nested checkout paths (e.g. /panelas/checkout.html, /combotv/checkout-tv.html) never 404
app.get('/:folder/:checkout(checkout[^/]*\\.html)', (req, res) => {
  res.redirect(302, '/' + req.params.checkout);
});

app.listen(PORT, () => {
  console.log(`NDZAI FAMILY server running on port ${PORT}`);
});
