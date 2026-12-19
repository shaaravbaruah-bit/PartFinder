import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const UPLOADS_DIR = process.env.PARTFINDER_UPLOADS_DIR || path.join(__dirname, 'uploads');
const DB_PATH = process.env.PARTFINDER_DB_PATH || path.join(DATA_DIR, 'partfinder.sqlite');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);
export { UPLOADS_DIR, DB_PATH };

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS parts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL UNIQUE,
    spec TEXT NOT NULL,
    base_price INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS factory_profile (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL DEFAULT '',
    factory TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT 'Plot J-14, MIDC Hingna',
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    gstin TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS vendors (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    area TEXT NOT NULL,
    dist_km REAL NOT NULL,
    wave INTEGER NOT NULL,
    gst INTEGER NOT NULL DEFAULT 1,
    genuine INTEGER NOT NULL DEFAULT 1,
    trust REAL NOT NULL DEFAULT 4.5,
    handovers INTEGER NOT NULL DEFAULT 0,
    delivery TEXT NOT NULL,
    default_reply TEXT NOT NULL DEFAULT 'no',
    default_eta INTEGER NOT NULL DEFAULT 40,
    price_factor REAL NOT NULL DEFAULT 1.0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS favourites (
    vendor_id TEXT PRIMARY KEY REFERENCES vendors(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS requests (
    id TEXT PRIMARY KEY,
    part_type TEXT NOT NULL,
    part_spec TEXT NOT NULL,
    base_price INTEGER NOT NULL,
    qty INTEGER NOT NULL,
    downtime_rate INTEGER NOT NULL,
    location TEXT NOT NULL,
    urgency_hours INTEGER NOT NULL DEFAULT 2,
    photo_url TEXT DEFAULT NULL,
    wave INTEGER NOT NULL DEFAULT 1,
    sim_mins INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'broadcasting',
    selected_vendor_id TEXT REFERENCES vendors(id),
    escrow_amount INTEGER NOT NULL DEFAULT 0,
    delivery_step INTEGER NOT NULL DEFAULT 0,
    hours_saved REAL NOT NULL DEFAULT 0,
    rupees_saved REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS vendor_quotes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
    vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'idle',
    price INTEGER NOT NULL DEFAULT 0,
    eta INTEGER NOT NULL DEFAULT 0,
    excluded INTEGER NOT NULL DEFAULT 0,
    replied_at TEXT DEFAULT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(request_id, vendor_id)
  );

  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    request_id TEXT REFERENCES requests(id) ON DELETE SET NULL,
    part TEXT NOT NULL,
    qty INTEGER NOT NULL,
    vendor_id TEXT REFERENCES vendors(id) ON DELETE SET NULL,
    vendor_name TEXT NOT NULL,
    unit_price INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL,
    escrow_status TEXT NOT NULL DEFAULT 'held',
    status TEXT NOT NULL,
    hours_saved REAL NOT NULL DEFAULT 0,
    rupees_saved REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS returns (
    code TEXT PRIMARY KEY,
    request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
    vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    vendor_name TEXT NOT NULL,
    amount INTEGER NOT NULL,
    reason TEXT NOT NULL DEFAULT 'Wrong part number / bore mismatch',
    refunded INTEGER NOT NULL DEFAULT 0,
    trust_penalty REAL NOT NULL DEFAULT 0.6,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    refunded_at TEXT DEFAULT NULL
  );
`);

const SEED_PARTS = [
  { type: 'Bearing', spec: '6205-2Z SKF Deep Groove Ball Bearing', basePrice: 320 },
  { type: 'Sensor', spec: 'Omron E2E-X5ME1 Inductive Proximity Sensor', basePrice: 1450 },
  { type: 'Belt', spec: 'Fenner SPZ 1250 Wedge V-Belt', basePrice: 480 },
  { type: 'Valve', spec: 'Festo 5/2 Solenoid Valve MFH-5-1/4', basePrice: 2850 },
  { type: 'Gear', spec: 'Module 2 Steel Spur Gear, 40T, 20mm Bore', basePrice: 760 },
  { type: 'Bolt', spec: 'M12 x 60 Hex Bolt Grade 8.8 (Zinc)', basePrice: 45 },
  { type: 'Spring', spec: 'SS Compression Spring 40mm x 12mm', basePrice: 120 }
];

const SEED_VENDORS = [
  { id: 'v1', name: 'Shree Ganesh Bearings', area: 'Hingna Block B', distKm: 1.1, wave: 1, gst: 1, genuine: 1, trust: 4.8, handovers: 42, delivery: 'Express Rider', defaultReply: 'no', defaultEta: 25, priceFactor: 1.02 },
  { id: 'v2', name: 'Hingna Mill Stores', area: 'Hingna T-Point', distKm: 1.6, wave: 1, gst: 1, genuine: 1, trust: 4.6, handovers: 29, delivery: 'Factory Pickup', defaultReply: 'no', defaultEta: 30, priceFactor: 0.98 },
  { id: 'v3', name: 'Nagpur Precision Spares', area: 'MIDC Plot E-8', distKm: 2.1, wave: 1, gst: 1, genuine: 0, trust: 4.3, handovers: 15, delivery: 'Express Rider', defaultReply: 'no', defaultEta: 30, priceFactor: 0.94 },
  { id: 'v4', name: 'Mahalaxmi Engineering', area: 'Wadi Link Rd', distKm: 2.4, wave: 1, gst: 0, genuine: 0, trust: 4.1, handovers: 9, delivery: 'Factory Pickup', defaultReply: 'no', defaultEta: 35, priceFactor: 0.92 },
  { id: 'v5', name: 'Bhandara Road Hardware', area: 'Hingna Gate 2', distKm: 2.8, wave: 1, gst: 1, genuine: 1, trust: 4.7, handovers: 31, delivery: 'Express Rider', defaultReply: 'no', defaultEta: 35, priceFactor: 1.0 },
  { id: 'v6', name: 'Vidarbha Industrial Spares', area: 'MIDC Central Ave', distKm: 3.9, wave: 2, gst: 1, genuine: 1, trust: 4.9, handovers: 64, delivery: 'Express Rider', defaultReply: 'have', defaultEta: 35, priceFactor: 1.0 },
  { id: 'v7', name: 'MIHAN Belt & Seal Co.', area: 'MIHAN Cargo Rd', distKm: 4.8, wave: 2, gst: 1, genuine: 1, trust: 4.7, handovers: 38, delivery: 'Express Rider', defaultReply: 'have', defaultEta: 50, priceFactor: 0.95 },
  { id: 'v8', name: 'Sainath CNC & Valves', area: 'MIDC Phase 2', distKm: 5.5, wave: 2, gst: 1, genuine: 1, trust: 4.5, handovers: 22, delivery: 'Bus Parcel', defaultReply: 'arrange', defaultEta: 65, priceFactor: 1.06 },
  { id: 'v9', name: 'Deccan Bearing House', area: 'Amravati Rd', distKm: 6.4, wave: 2, gst: 1, genuine: 1, trust: 4.4, handovers: 19, delivery: 'Factory Pickup', defaultReply: 'no', defaultEta: 75, priceFactor: 1.04 }
];

function seedDatabase() {
  const partCount = db.prepare('SELECT COUNT(*) AS cnt FROM parts').get().cnt;
  if (partCount === 0) {
    const insertPart = db.prepare('INSERT INTO parts (type, spec, base_price) VALUES (?, ?, ?)');
    for (const p of SEED_PARTS) insertPart.run(p.type, p.spec, p.basePrice);
  }

  const vendorCount = db.prepare('SELECT COUNT(*) AS cnt FROM vendors').get().cnt;
  if (vendorCount === 0) {
    const insertVendor = db.prepare(`
      INSERT INTO vendors (id, name, area, dist_km, wave, gst, genuine, trust, handovers, delivery, default_reply, default_eta, price_factor)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const v of SEED_VENDORS) {
      insertVendor.run(
        v.id, v.name, v.area, v.distKm, v.wave, v.gst, v.genuine,
        v.trust, v.handovers, v.delivery, v.defaultReply, v.defaultEta, v.priceFactor
      );
    }
  }

  const profileCount = db.prepare('SELECT COUNT(*) AS cnt FROM factory_profile WHERE id = 1').get().cnt;
  if (profileCount === 0) {
    db.prepare(`
      INSERT INTO factory_profile (id, name, factory, location, email, phone, gstin)
      VALUES (1, '', '', 'Plot J-14, MIDC Hingna', '', '', '')
    `).run();
  }
}

seedDatabase();

export function runInTransaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function getParts() {
  return db.prepare('SELECT id, type, spec, base_price AS basePrice FROM parts ORDER BY id ASC').all();
}

export function getProfile() {
  return db.prepare('SELECT name, factory, location, email, phone, gstin, updated_at AS updatedAt FROM factory_profile WHERE id = 1').get();
}

export function updateProfile(data) {
  const clean = {
    name: String(data.name ?? '').trim(),
    factory: String(data.factory ?? '').trim(),
    location: String(data.location ?? 'Plot J-14, MIDC Hingna').trim() || 'Plot J-14, MIDC Hingna',
    email: String(data.email ?? '').trim(),
    phone: String(data.phone ?? '').trim(),
    gstin: String(data.gstin ?? '').trim()
  };
  db.prepare(`
    UPDATE factory_profile
    SET name = ?, factory = ?, location = ?, email = ?, phone = ?, gstin = ?, updated_at = datetime('now')
    WHERE id = 1
  `).run(clean.name, clean.factory, clean.location, clean.email, clean.phone, clean.gstin);
  return getProfile();
}

export function getFavourites() {
  return db.prepare('SELECT vendor_id FROM favourites ORDER BY created_at ASC').all().map((r) => r.vendor_id);
}

export function getVendorsWithQuotes(requestId = null) {
  if (!requestId) {
    return db.prepare(`
      SELECT
        v.id, v.name, v.area, v.dist_km AS distKm, v.wave,
        v.gst, v.genuine, v.trust, v.handovers, v.delivery,
        v.default_reply AS simReply, v.default_eta AS defaultEta, v.price_factor AS priceFactor,
        'idle' AS status, 0 AS price, 0 AS eta, 0 AS excluded
      FROM vendors v
      ORDER BY v.wave ASC, v.dist_km ASC
    `).all().map((row) => ({
      ...row,
      gst: Boolean(row.gst),
      genuine: Boolean(row.genuine),
      excluded: Boolean(row.excluded)
    }));
  }

  return db.prepare(`
    SELECT
      v.id, v.name, v.area, v.dist_km AS distKm, v.wave,
      v.gst, v.genuine, v.trust, v.handovers, v.delivery,
      v.default_reply AS simReply, v.default_eta AS defaultEta, v.price_factor AS priceFactor,
      COALESCE(q.status, 'idle') AS status,
      COALESCE(q.price, 0) AS price,
      COALESCE(q.eta, 0) AS eta,
      COALESCE(q.excluded, 0) AS excluded,
      q.replied_at AS repliedAt
    FROM vendors v
    LEFT JOIN vendor_quotes q ON q.vendor_id = v.id AND q.request_id = ?
    ORDER BY v.wave ASC, v.dist_km ASC
  `).all(requestId).map((row) => ({
    ...row,
    gst: Boolean(row.gst),
    genuine: Boolean(row.genuine),
    excluded: Boolean(row.excluded)
  }));
}

export function getActiveRequest() {
  return db.prepare(`
    SELECT
      id, part_type AS partType, part_spec AS partSpec, base_price AS basePrice,
      qty, downtime_rate AS downtimeRate, location, urgency_hours AS urgencyHours,
      photo_url AS photoUrl, wave, sim_mins AS simMins, status,
      selected_vendor_id AS selectedVendorId, escrow_amount AS escrowAmount,
      delivery_step AS deliveryStep, hours_saved AS hoursSaved, rupees_saved AS rupeesSaved,
      created_at AS createdAt, updated_at AS updatedAt
    FROM requests
    WHERE status NOT IN ('cancelled', 'archived')
    ORDER BY created_at DESC, rowid DESC
    LIMIT 1
  `).get() || null;
}

export function getRequestById(requestId) {
  return db.prepare(`
    SELECT
      id, part_type AS partType, part_spec AS partSpec, base_price AS basePrice,
      qty, downtime_rate AS downtimeRate, location, urgency_hours AS urgencyHours,
      photo_url AS photoUrl, wave, sim_mins AS simMins, status,
      selected_vendor_id AS selectedVendorId, escrow_amount AS escrowAmount,
      delivery_step AS deliveryStep, hours_saved AS hoursSaved, rupees_saved AS rupeesSaved,
      created_at AS createdAt, updated_at AS updatedAt
    FROM requests
    WHERE id = ?
  `).get(requestId) || null;
}

export function getActiveReturn(requestId = null) {
  if (requestId) {
    const row = db.prepare(`
      SELECT code, request_id AS requestId, vendor_id AS vendorId, vendor_name AS vendorName,
             amount, reason, refunded, trust_penalty AS trustPenalty, created_at AS createdAt, refunded_at AS refundedAt
      FROM returns
      WHERE request_id = ?
      ORDER BY created_at DESC
      LIMIT 1
    `).get(requestId);
    return row ? { ...row, refunded: Boolean(row.refunded) } : null;
  }
  return null;
}

export function getOrders() {
  return db.prepare(`
    SELECT id, request_id AS requestId, part, qty, vendor_id AS vendorId, vendor_name AS vendor,
           unit_price AS unitPrice, total, escrow_status AS escrowStatus, status,
           hours_saved AS hoursSaved, rupees_saved AS rupeesSaved, created_at AS date
    FROM orders
    ORDER BY created_at DESC, rowid DESC
    LIMIT 50
  `).all();
}

export function getMetrics() {
  const orderStats = db.prepare(`
    SELECT
      COUNT(*) AS totalOrders,
      COALESCE(SUM(CASE WHEN escrow_status = 'released' THEN 1 ELSE 0 END), 0) AS completedOrders,
      COALESCE(SUM(CASE WHEN escrow_status IN ('frozen', 'refunded') THEN 1 ELSE 0 END), 0) AS returnedOrders,
      COALESCE(SUM(CASE WHEN escrow_status = 'released' THEN total ELSE 0 END), 0) AS releasedVolume,
      COALESCE(SUM(CASE WHEN escrow_status = 'held' THEN total ELSE 0 END), 0) AS activeEscrow,
      COALESCE(SUM(CASE WHEN escrow_status = 'released' THEN hours_saved ELSE 0 END), 0) AS totalHoursSaved,
      COALESCE(SUM(CASE WHEN escrow_status = 'released' THEN rupees_saved ELSE 0 END), 0) AS totalRupeesSaved
    FROM orders
  `).get();

  const vendorLeaderboard = db.prepare(`
    SELECT
      v.id, v.name, v.area, v.dist_km AS distKm, v.trust, v.handovers, v.gst, v.genuine, v.delivery,
      (SELECT COUNT(*) FROM returns r WHERE r.vendor_id = v.id) AS returnCount
    FROM vendors v
    ORDER BY v.trust DESC, v.handovers DESC
  `).all().map((v) => ({
    ...v,
    gst: Boolean(v.gst),
    genuine: Boolean(v.genuine)
  }));

  const requestCount = db.prepare('SELECT COUNT(*) AS cnt FROM requests').get().cnt;

  return {
    totalRequests: requestCount,
    ...orderStats,
    vendorLeaderboard
  };
}
