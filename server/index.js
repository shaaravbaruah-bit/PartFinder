import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  db,
  UPLOADS_DIR,
  runInTransaction,
  getParts,
  getProfile,
  updateProfile,
  getFavourites,
  getVendorsWithQuotes,
  getActiveRequest,
  getRequestById,
  getActiveReturn,
  getOrders,
  getMetrics
} from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PORT = Number(process.env.PORT || 3001);

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use('/uploads', express.static(UPLOADS_DIR));

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function buildBootstrapPayload(requestId = null) {
  const activeRequest = requestId ? getRequestById(requestId) : getActiveRequest();
  const vendors = getVendorsWithQuotes(activeRequest?.id ?? null);
  const activeReturn = activeRequest ? getActiveReturn(activeRequest.id) : null;
  return {
    profile: getProfile(),
    parts: getParts(),
    vendors,
    favourites: getFavourites(),
    activeRequest,
    activeReturn,
    orders: getOrders(),
    metrics: getMetrics()
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, db: 'sqlite', timestamp: new Date().toISOString() });
});

app.get('/api/bootstrap', (_req, res) => {
  res.json(buildBootstrapPayload());
});

app.get('/api/parts', (_req, res) => {
  res.json({ parts: getParts() });
});

app.post('/api/uploads/part-photo', (req, res) => {
  const { dataUrl, filename } = req.body || {};
  if (typeof dataUrl !== 'string') {
    return res.status(400).json({ error: 'Missing image dataUrl.' });
  }
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    return res.status(400).json({ error: 'Unsupported image format. Use PNG, JPEG, WEBP, or GIF.' });
  }
  const mime = match[1].toLowerCase();
  const ext = mime === 'image/jpeg' || mime === 'image/jpg' ? 'jpg' : mime.split('/')[1];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 8 * 1024 * 1024) {
    return res.status(413).json({ error: 'Image exceeds 8 MB limit.' });
  }
  const safeBase = String(filename || 'part-photo')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 32) || 'part-photo';
  const storedName = `${safeBase}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  const targetPath = path.join(UPLOADS_DIR, storedName);
  fs.writeFileSync(targetPath, buffer);
  res.status(201).json({ url: `/uploads/${storedName}`, bytes: buffer.length });
});

app.get('/api/profile', (_req, res) => {
  res.json({ profile: getProfile() });
});

app.put('/api/profile', (req, res) => {
  const profile = updateProfile(req.body || {});
  res.json({ profile });
});

app.get('/api/favourites', (_req, res) => {
  res.json({ favourites: getFavourites() });
});

app.post('/api/favourites/:vendorId/toggle', (req, res) => {
  const { vendorId } = req.params;
  const vendor = db.prepare('SELECT id FROM vendors WHERE id = ?').get(vendorId);
  if (!vendor) return res.status(404).json({ error: 'Vendor not found.' });

  const exists = db.prepare('SELECT vendor_id FROM favourites WHERE vendor_id = ?').get(vendorId);
  if (exists) {
    db.prepare('DELETE FROM favourites WHERE vendor_id = ?').run(vendorId);
  } else {
    db.prepare('INSERT INTO favourites (vendor_id) VALUES (?)').run(vendorId);
  }
  res.json({ favourites: getFavourites(), saved: !exists });
});

app.get('/api/vendors', (_req, res) => {
  const active = getActiveRequest();
  res.json({ vendors: getVendorsWithQuotes(active?.id ?? null) });
});

app.get('/api/metrics', (_req, res) => {
  res.json(getMetrics());
});

app.get('/api/orders', (_req, res) => {
  res.json({ orders: getOrders() });
});

app.delete('/api/orders', (_req, res) => {
  db.prepare('DELETE FROM orders').run();
  res.json({ orders: [], metrics: getMetrics() });
});

function createBroadcastRequest({
  partType,
  partSpec,
  basePrice,
  qty,
  downtimeRate,
  location,
  urgencyHours,
  photoUrl = null,
  excludedVendorIds = []
}) {
  return runInTransaction(() => {
    db.prepare(`
      UPDATE requests
      SET status = 'archived', updated_at = datetime('now')
      WHERE status NOT IN ('completed', 'refunded', 'archived', 'cancelled')
    `).run();

    const seq = db.prepare('SELECT COUNT(*) AS cnt FROM requests').get().cnt + 205;
    const requestId = `REQ-HINGNA-${seq}`;

    db.prepare(`
      INSERT INTO requests (
        id, part_type, part_spec, base_price, qty, downtime_rate, location,
        urgency_hours, photo_url, wave, sim_mins, status
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 'broadcasting')
    `).run(
      requestId,
      String(partType || 'Custom Part').trim(),
      String(partSpec || 'Industrial Spare Part').trim(),
      Math.max(10, Math.round(Number(basePrice) || 320)),
      Math.max(1, Math.round(Number(qty) || 1)),
      Math.max(500, Math.round(Number(downtimeRate) || 18500)),
      String(location || 'Plot J-14, MIDC Hingna').trim(),
      Math.max(1, Math.round(Number(urgencyHours) || 2)),
      photoUrl || null
    );

    const excludedSet = new Set(Array.isArray(excludedVendorIds) ? excludedVendorIds : []);
    const allVendors = db.prepare('SELECT id, wave, price_factor AS priceFactor, default_reply AS defaultReply FROM vendors').all();
    const insertQuote = db.prepare(`
      INSERT INTO vendor_quotes (request_id, vendor_id, status, price, eta, excluded)
      VALUES (?, ?, ?, ?, 0, ?)
    `);

    for (const v of allVendors) {
      const isExcluded = excludedSet.has(v.id);
      const status = isExcluded ? 'excluded' : v.wave === 1 ? 'pinged' : 'idle';
      const initialPrice = !isExcluded && v.defaultReply !== 'no'
        ? Math.max(50, Math.round((Number(basePrice) || 320) * v.priceFactor))
        : 0;
      insertQuote.run(requestId, v.id, status, initialPrice, isExcluded ? 1 : 0);
    }

    return {
      request: getRequestById(requestId),
      vendors: getVendorsWithQuotes(requestId)
    };
  });
}

app.post('/api/requests', (req, res) => {
  const result = createBroadcastRequest(req.body || {});
  res.status(201).json(result);
});

app.post('/api/requests/reset', (_req, res) => {
  runInTransaction(() => {
    db.prepare(`
      UPDATE requests
      SET status = 'archived', updated_at = datetime('now')
      WHERE status NOT IN ('archived', 'cancelled')
    `).run();
  });
  res.json(buildBootstrapPayload());
});

app.get('/api/requests/:id', (req, res) => {
  const request = getRequestById(req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found.' });
  res.json({
    request,
    vendors: getVendorsWithQuotes(request.id),
    activeReturn: getActiveReturn(request.id)
  });
});

app.post('/api/requests/:id/wave1-complete', (req, res) => {
  const request = getRequestById(req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found.' });

  runInTransaction(() => {
    db.prepare(`
      UPDATE requests
      SET sim_mins = MAX(sim_mins, ?), updated_at = datetime('now')
      WHERE id = ?
    `).run(Math.max(4, Number(req.body?.simMins) || 4), request.id);

    db.prepare(`
      UPDATE vendor_quotes
      SET status = 'no', replied_at = COALESCE(replied_at, datetime('now')), updated_at = datetime('now')
      WHERE request_id = ?
        AND excluded = 0
        AND status = 'pinged'
        AND vendor_id IN (SELECT id FROM vendors WHERE wave = 1)
    `).run(request.id);
  });

  res.json({
    request: getRequestById(request.id),
    vendors: getVendorsWithQuotes(request.id)
  });
});

app.post('/api/requests/:id/wave2', (req, res) => {
  const request = getRequestById(req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found.' });

  runInTransaction(() => {
    db.prepare(`
      UPDATE requests
      SET wave = 2,
          sim_mins = MAX(sim_mins, 10),
          status = CASE WHEN status = 'broadcasting' THEN 'quoted' ELSE status END,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(request.id);

    db.prepare(`
      UPDATE vendor_quotes
      SET status = 'no', replied_at = COALESCE(replied_at, datetime('now')), updated_at = datetime('now')
      WHERE request_id = ?
        AND excluded = 0
        AND status = 'pinged'
        AND vendor_id IN (SELECT id FROM vendors WHERE wave = 1)
    `).run(request.id);

    const wave2Vendors = db.prepare(`
      SELECT v.id, v.default_reply AS defaultReply, v.default_eta AS defaultEta, v.price_factor AS priceFactor,
             q.status AS quoteStatus
      FROM vendors v
      JOIN vendor_quotes q ON q.vendor_id = v.id AND q.request_id = ?
      WHERE v.wave = 2 AND q.excluded = 0
    `).all(request.id);

    const updateQuote = db.prepare(`
      UPDATE vendor_quotes
      SET status = ?, price = ?, eta = ?, replied_at = datetime('now'), updated_at = datetime('now')
      WHERE request_id = ? AND vendor_id = ?
    `);

    for (const v of wave2Vendors) {
      if (v.quoteStatus !== 'idle' && v.quoteStatus !== 'pinged') continue;
      const price = v.defaultReply === 'no' ? 0 : Math.max(50, Math.round(request.basePrice * v.priceFactor));
      const eta = v.defaultReply === 'no' ? 0 : v.defaultEta;
      updateQuote.run(v.defaultReply, price, eta, request.id, v.id);
    }
  });

  res.json({
    request: getRequestById(request.id),
    vendors: getVendorsWithQuotes(request.id)
  });
});

app.post('/api/requests/:id/reply', (req, res) => {
  const request = getRequestById(req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found.' });

  const { vendorId, status, price, eta } = req.body || {};
  if (!['have', 'arrange', 'no'].includes(status)) {
    return res.status(400).json({ error: 'Invalid reply status. Must be have, arrange, or no.' });
  }

  const quote = db.prepare('SELECT id, excluded FROM vendor_quotes WHERE request_id = ? AND vendor_id = ?').get(request.id, vendorId);
  if (!quote) return res.status(404).json({ error: 'Vendor quote slot not found.' });
  if (quote.excluded) return res.status(409).json({ error: 'Vendor is excluded from this request.' });

  const finalPrice = status === 'no' ? 0 : Math.max(10, Math.round(Number(price) || request.basePrice));
  const finalEta = status === 'no' ? 0 : Math.max(5, Math.round(Number(eta) || 40));

  runInTransaction(() => {
    db.prepare(`
      UPDATE vendor_quotes
      SET status = ?, price = ?, eta = ?, replied_at = datetime('now'), updated_at = datetime('now')
      WHERE request_id = ? AND vendor_id = ?
    `).run(status, finalPrice, finalEta, request.id, vendorId);

    if (status !== 'no' && request.status === 'broadcasting') {
      db.prepare(`UPDATE requests SET status = 'quoted', updated_at = datetime('now') WHERE id = ?`).run(request.id);
    }
  });

  res.json({
    request: getRequestById(request.id),
    vendors: getVendorsWithQuotes(request.id)
  });
});

app.post('/api/requests/:id/confirm', (req, res) => {
  const request = getRequestById(req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found.' });

  const { vendorId } = req.body || {};
  const vendor = db.prepare(`
    SELECT v.id, v.name, q.status, q.price, q.eta, q.excluded
    FROM vendors v
    JOIN vendor_quotes q ON q.vendor_id = v.id AND q.request_id = ?
    WHERE v.id = ?
  `).get(request.id, vendorId);

  if (!vendor || vendor.excluded || !['have', 'arrange'].includes(vendor.status)) {
    return res.status(400).json({ error: 'Selected vendor does not have an active quote.' });
  }

  const total = vendor.price * request.qty;
  const hoursTaken = vendor.eta / 60;
  const hoursSaved = Number(Math.max(0.5, 48 - hoursTaken).toFixed(2));
  const rupeesSaved = Math.round(hoursSaved * request.downtimeRate);

  runInTransaction(() => {
    db.prepare(`
      UPDATE requests
      SET selected_vendor_id = ?,
          escrow_amount = ?,
          delivery_step = 0,
          hours_saved = ?,
          rupees_saved = ?,
          status = 'escrow_locked',
          updated_at = datetime('now')
      WHERE id = ?
    `).run(vendor.id, total, hoursSaved, rupeesSaved, request.id);

    const existingOrder = db.prepare('SELECT id FROM orders WHERE request_id = ?').get(request.id);
    const orderId = existingOrder?.id || `PF-${Date.now().toString().slice(-8)}`;
    if (existingOrder) {
      db.prepare(`
        UPDATE orders
        SET vendor_id = ?, vendor_name = ?, unit_price = ?, total = ?, escrow_status = 'held',
            status = 'Escrow locked · dispatched', hours_saved = ?, rupees_saved = ?
        WHERE id = ?
      `).run(vendor.id, vendor.name, vendor.price, total, hoursSaved, rupeesSaved, orderId);
    } else {
      db.prepare(`
        INSERT INTO orders (id, request_id, part, qty, vendor_id, vendor_name, unit_price, total, escrow_status, status, hours_saved, rupees_saved)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'held', 'Escrow locked · dispatched', ?, ?)
      `).run(orderId, request.id, request.partSpec, request.qty, vendor.id, vendor.name, vendor.price, total, hoursSaved, rupeesSaved);
    }
  });

  res.json({
    request: getRequestById(request.id),
    vendors: getVendorsWithQuotes(request.id),
    orders: getOrders(),
    metrics: getMetrics()
  });
});

app.post('/api/requests/:id/delivery/advance', (req, res) => {
  const request = getRequestById(req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found.' });
  if (!request.selectedVendorId) return res.status(400).json({ error: 'No vendor confirmed for delivery.' });

  const nextStep = Math.min(2, request.deliveryStep + 1);
  const nextStatus = nextStep === 1 ? 'enroute' : 'delivered';
  const orderStatus = nextStep === 1 ? 'Rider en route to gate' : 'At factory gate · awaiting inspection';

  runInTransaction(() => {
    db.prepare(`
      UPDATE requests
      SET delivery_step = ?, status = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(nextStep, nextStatus, request.id);

    db.prepare(`
      UPDATE orders
      SET status = ?
      WHERE request_id = ?
    `).run(orderStatus, request.id);
  });

  res.json({
    request: getRequestById(request.id),
    orders: getOrders()
  });
});

app.post('/api/requests/:id/inspect/approve', (req, res) => {
  const request = getRequestById(req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found.' });
  if (!request.selectedVendorId) return res.status(400).json({ error: 'No active delivery to approve.' });

  runInTransaction(() => {
    db.prepare(`
      UPDATE requests
      SET delivery_step = 3, status = 'completed', updated_at = datetime('now')
      WHERE id = ?
    `).run(request.id);

    if (request.deliveryStep !== 3) {
      db.prepare(`
        UPDATE vendors
        SET handovers = handovers + 1
        WHERE id = ?
      `).run(request.selectedVendorId);
    }

    db.prepare(`
      UPDATE orders
      SET escrow_status = 'released', status = 'Completed · payment released'
      WHERE request_id = ?
    `).run(request.id);
  });

  res.json({
    request: getRequestById(request.id),
    vendors: getVendorsWithQuotes(request.id),
    orders: getOrders(),
    metrics: getMetrics()
  });
});

app.post('/api/requests/:id/inspect/reject', (req, res) => {
  const request = getRequestById(req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found.' });
  if (!request.selectedVendorId) return res.status(400).json({ error: 'No active delivery to reject.' });

  const vendor = db.prepare('SELECT id, name FROM vendors WHERE id = ?').get(request.selectedVendorId);
  if (!vendor) return res.status(404).json({ error: 'Vendor not found.' });

  const reason = String(req.body?.reason || 'Wrong part number / bore mismatch').trim();
  const returnCode = `RET-MH31-${Math.floor(1000 + Math.random() * 9000)}`;

  runInTransaction(() => {
    db.prepare(`
      INSERT INTO returns (code, request_id, vendor_id, vendor_name, amount, reason, refunded, trust_penalty)
      VALUES (?, ?, ?, ?, ?, ?, 0, 0.6)
    `).run(returnCode, request.id, vendor.id, vendor.name, request.escrowAmount, reason);

    db.prepare(`
      UPDATE requests
      SET status = 'returned', selected_vendor_id = NULL, updated_at = datetime('now')
      WHERE id = ?
    `).run(request.id);

    db.prepare(`
      UPDATE orders
      SET escrow_status = 'frozen', status = 'Wrong part · return opened'
      WHERE request_id = ?
    `).run(request.id);
  });

  res.json({
    request: getRequestById(request.id),
    activeReturn: getActiveReturn(request.id),
    vendors: getVendorsWithQuotes(request.id),
    orders: getOrders(),
    metrics: getMetrics()
  });
});

app.post('/api/returns/:code/rebroadcast', (req, res) => {
  const ret = db.prepare('SELECT * FROM returns WHERE code = ?').get(req.params.code);
  if (!ret) return res.status(404).json({ error: 'Return ticket not found.' });

  const prevReq = getRequestById(ret.request_id);
  const reason = String(req.body?.reason || ret.reason).trim();

  runInTransaction(() => {
    db.prepare('UPDATE returns SET reason = ? WHERE code = ?').run(reason, ret.code);
    db.prepare(`
      UPDATE vendors
      SET trust = MAX(1.0, ROUND(trust - ?, 1))
      WHERE id = ?
    `).run(ret.trust_penalty, ret.vendor_id);
  });

  const previouslyExcluded = db.prepare(`
    SELECT vendor_id FROM vendor_quotes WHERE request_id = ? AND excluded = 1
  `).all(ret.request_id).map((r) => r.vendor_id);

  const next = createBroadcastRequest({
    partType: prevReq?.partType || 'Part',
    partSpec: prevReq?.partSpec || 'Replacement Part',
    basePrice: prevReq?.basePrice || 320,
    qty: prevReq?.qty || 1,
    downtimeRate: prevReq?.downtimeRate || 18500,
    location: prevReq?.location || 'Plot J-14, MIDC Hingna',
    urgencyHours: prevReq?.urgencyHours || 2,
    photoUrl: prevReq?.photoUrl || null,
    excludedVendorIds: [...new Set([...previouslyExcluded, ret.vendor_id])]
  });

  res.json({
    ...next,
    activeReturn: null,
    orders: getOrders(),
    metrics: getMetrics()
  });
});

app.post('/api/returns/:code/refund', (req, res) => {
  const ret = db.prepare('SELECT * FROM returns WHERE code = ?').get(req.params.code);
  if (!ret) return res.status(404).json({ error: 'Return ticket not found.' });

  const reason = String(req.body?.reason || ret.reason).trim();

  runInTransaction(() => {
    if (!ret.refunded) {
      db.prepare(`
        UPDATE vendors
        SET trust = MAX(1.0, ROUND(trust - ?, 1))
        WHERE id = ?
      `).run(ret.trust_penalty, ret.vendor_id);
    }

    db.prepare(`
      UPDATE returns
      SET reason = ?, refunded = 1, refunded_at = datetime('now')
      WHERE code = ?
    `).run(reason, ret.code);

    db.prepare(`
      UPDATE requests
      SET status = 'refunded', updated_at = datetime('now')
      WHERE id = ?
    `).run(ret.request_id);

    db.prepare(`
      UPDATE orders
      SET escrow_status = 'refunded', status = 'Escrow refunded to factory'
      WHERE request_id = ?
    `).run(ret.request_id);
  });

  res.json({
    request: getRequestById(ret.request_id),
    activeReturn: getActiveReturn(ret.request_id),
    vendors: getVendorsWithQuotes(ret.request_id),
    orders: getOrders(),
    metrics: getMetrics()
  });
});

// Standalone WhatsApp / SMS One-Tap Vendor Reply Page
app.get('/vendor-reply/:requestId/:vendorId', (req, res) => {
  const { requestId, vendorId } = req.params;
  const request = getRequestById(requestId);
  const vendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(vendorId);

  if (!request || !vendor) {
    return res.status(404).send('<h1>PartFinder RFQ link expired or not found.</h1>');
  }

  const quote = db.prepare('SELECT * FROM vendor_quotes WHERE request_id = ? AND vendor_id = ?').get(requestId, vendorId);
  const defaultPrice = quote?.price || request.basePrice;
  const defaultEta = quote?.eta || vendor.default_eta || 35;

  res.type('html').send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>PartFinder • Vendor One-Tap Quote (${escapeHtml(vendor.name)})</title>
  <style>
    body { margin: 0; font-family: "IBM Plex Mono", ui-monospace, monospace; background: #0a1f26; color: #FFEEDA; display: grid; place-items: center; min-height: 100vh; padding: 20px; }
    .card { max-width: 480px; width: 100%; background: rgba(16,52,63,.86); border: 1px solid rgba(232,197,163,.35); border-radius: 8px; padding: 24px; box-shadow: 0 24px 64px rgba(0,0,0,.45); }
    .tag { display: inline-block; font-size: 11px; letter-spacing: .12em; text-transform: uppercase; color: #E8C5A3; border: 1px solid #C28652; padding: 4px 10px; border-radius: 4px; margin-bottom: 12px; }
    h1 { margin: 0 0 6px; font-size: 22px; color: #FFEEDA; }
    p { margin: 0 0 14px; font-size: 13px; color: #a8c1c8; line-height: 1.5; }
    .rfq { background: rgba(4,18,23,.7); border: 1px solid rgba(232,197,163,.25); border-radius: 6px; padding: 14px; margin-bottom: 16px; color: #FFEEDA; font-size: 13px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 18px; }
    label { display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: #E8C5A3; }
    input { background: rgba(4,18,23,.85); border: 1px solid rgba(232,197,163,.35); border-radius: 4px; padding: 10px; color: #FFEEDA; font: inherit; }
    .actions { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    button { cursor: pointer; padding: 11px 8px; border-radius: 4px; border: 1px solid rgba(232,197,163,.35); font: inherit; font-weight: 600; }
    .btn-have { background: #C28652; color: #0a1f26; border-color: #C28652; }
    .btn-arr { background: #1B4C5A; color: #FFEEDA; }
    .btn-no { background: transparent; color: #a8c1c8; }
    .status { margin-top: 16px; font-size: 13px; color: #E8C5A3; min-height: 20px; }
  </style>
</head>
<body>
  <main class="card">
    <span class="tag">WhatsApp / SMS One-Tap Quote • No Login</span>
    <h1>${escapeHtml(vendor.name)}</h1>
    <p>${escapeHtml(vendor.area)} • ${escapeHtml(request.id)}</p>
    <div class="rfq">
      <strong>Request:</strong> ${escapeHtml(String(request.qty))} × ${escapeHtml(request.partSpec)}<br />
      <strong>Deliver to:</strong> ${escapeHtml(request.location)} (within ${escapeHtml(String(request.urgencyHours))} hrs)
    </div>
    <div class="grid">
      <label>Unit Price (₹)<input id="price" type="number" min="10" value="${escapeHtml(String(defaultPrice))}" /></label>
      <label>ETA (mins)<input id="eta" type="number" min="5" value="${escapeHtml(String(defaultEta))}" /></label>
    </div>
    <div class="actions">
      <button class="btn-have" onclick="sendReply('have')">Have it</button>
      <button class="btn-arr" onclick="sendReply('arrange')">Can arrange</button>
      <button class="btn-no" onclick="sendReply('no')">No stock</button>
    </div>
    <div id="status" class="status"></div>
  </main>
  <script>
    async function sendReply(status) {
      const box = document.getElementById('status');
      box.textContent = 'Submitting quote...';
      const res = await fetch('/api/requests/${encodeURIComponent(requestId)}/reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vendorId: '${escapeHtml(vendorId)}',
          status,
          price: Number(document.getElementById('price').value),
          eta: Number(document.getElementById('eta').value)
        })
      });
      if (res.ok) {
        box.textContent = 'Quote submitted (' + status + '). The buyer workbench has been updated.';
      } else {
        const err = await res.json().catch(() => ({}));
        box.textContent = err.error || 'Could not submit quote.';
      }
    }
  </script>
</body>
</html>`);
});

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`PartFinder API server listening on http://localhost:${PORT}`);
});
