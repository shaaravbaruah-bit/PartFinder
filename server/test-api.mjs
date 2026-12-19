import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_PORT = 3199;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'partfinder-test-'));
const dbPath = path.join(tmpDir, 'test.sqlite');
const uploadsDir = path.join(tmpDir, 'uploads');

let serverProc;

async function waitForHealth() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {
      // Wait for server startup
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Test server failed to start in time');
}

async function jsonFetch(endpoint, options = {}) {
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const body = await res.json();
  return { res, body };
}

describe('PartFinder Backend API', () => {
  before(async () => {
    serverProc = spawn(process.execPath, [path.join(__dirname, 'index.js')], {
      env: {
        ...process.env,
        PORT: String(TEST_PORT),
        PARTFINDER_DB_PATH: dbPath,
        PARTFINDER_UPLOADS_DIR: uploadsDir
      },
      stdio: 'ignore'
    });
    await waitForHealth();
  });

  after(async () => {
    if (serverProc && !serverProc.killed) {
      await new Promise((resolve) => {
        serverProc.once('exit', resolve);
        serverProc.kill('SIGTERM');
        setTimeout(resolve, 1000);
      });
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // Ignore Windows temp file lock cleanup
    }
  });

  it('seeds parts, vendors, and default profile on bootstrap', async () => {
    const { res, body } = await jsonFetch('/api/bootstrap');
    assert.equal(res.status, 200);
    assert.equal(body.parts.length, 7);
    assert.equal(body.vendors.length, 9);
    assert.equal(body.profile.location, 'Plot J-14, MIDC Hingna');
    assert.equal(body.activeRequest, null);
  });

  it('persists factory profile and favourite suppliers', async () => {
    const { res: pRes, body: pBody } = await jsonFetch('/api/profile', {
      method: 'PUT',
      body: JSON.stringify({
        name: 'Rajesh Kulkarni',
        factory: 'Hingna Auto Components',
        location: 'Plot K-22, MIDC Hingna',
        email: 'rajesh@hingnaauto.in',
        phone: '+91 9823011223',
        gstin: '27AAACR5055K1Z5'
      })
    });
    assert.equal(pRes.status, 200);
    assert.equal(pBody.profile.factory, 'Hingna Auto Components');

    const { res: fRes, body: fBody } = await jsonFetch('/api/favourites/v6/toggle', { method: 'POST' });
    assert.equal(fRes.status, 200);
    assert.equal(fBody.saved, true);
    assert.deepEqual(fBody.favourites, ['v6']);
  });

  it('accepts part photo upload and serves it back', async () => {
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const { res, body } = await jsonFetch('/api/uploads/part-photo', {
      method: 'POST',
      body: JSON.stringify({
        filename: 'bearing.png',
        dataUrl: `data:image/png;base64,${pngBase64}`
      })
    });
    assert.equal(res.status, 201);
    assert.ok(body.url.startsWith('/uploads/'));

    const imgRes = await fetch(`${BASE_URL}${body.url}`);
    assert.equal(imgRes.status, 200);
  });

  it('executes full RFQ -> Wave 2 -> Vendor Reply -> Escrow -> Delivery -> Handover flow', async () => {
    const { res: reqRes, body: reqBody } = await jsonFetch('/api/requests', {
      method: 'POST',
      body: JSON.stringify({
        partType: 'Bearing',
        partSpec: '6205-2Z SKF Deep Groove Ball Bearing',
        basePrice: 320,
        qty: 10,
        downtimeRate: 18500,
        location: 'Plot K-22, MIDC Hingna',
        urgencyHours: 2
      })
    });
    assert.equal(reqRes.status, 201);
    const reqId = reqBody.request.id;
    assert.equal(reqBody.request.wave, 1);

    // One-tap vendor reply HTML page renders cleanly
    const htmlRes = await fetch(`${BASE_URL}/vendor-reply/${reqId}/v1`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('Shree Ganesh Bearings'));

    // Submit manual Wave 1 quote
    const { res: repRes, body: repBody } = await jsonFetch(`/api/requests/${reqId}/reply`, {
      method: 'POST',
      body: JSON.stringify({ vendorId: 'v1', status: 'have', price: 310, eta: 20 })
    });
    assert.equal(repRes.status, 200);
    const v1 = repBody.vendors.find((v) => v.id === 'v1');
    assert.equal(v1.status, 'have');
    assert.equal(v1.price, 310);

    // Widen to Wave 2 without clobbering v1's manual quote
    const { res: w2Res, body: w2Body } = await jsonFetch(`/api/requests/${reqId}/wave2`, { method: 'POST' });
    assert.equal(w2Res.status, 200);
    assert.equal(w2Body.request.wave, 2);
    assert.equal(w2Body.vendors.find((v) => v.id === 'v1').status, 'have');
    assert.equal(w2Body.vendors.find((v) => v.id === 'v6').status, 'have');

    // Confirm escrow on v1
    const { res: cRes, body: cBody } = await jsonFetch(`/api/requests/${reqId}/confirm`, {
      method: 'POST',
      body: JSON.stringify({ vendorId: 'v1' })
    });
    assert.equal(cRes.status, 200);
    assert.equal(cBody.request.escrowAmount, 3100);
    assert.equal(cBody.request.deliveryStep, 0);

    // Advance delivery twice -> delivered (step 2)
    await jsonFetch(`/api/requests/${reqId}/delivery/advance`, { method: 'POST' });
    const { body: adv2 } = await jsonFetch(`/api/requests/${reqId}/delivery/advance`, { method: 'POST' });
    assert.equal(adv2.request.deliveryStep, 2);

    // Approve inspection -> releases escrow & increments handovers
    const { res: appRes, body: appBody } = await jsonFetch(`/api/requests/${reqId}/inspect/approve`, { method: 'POST' });
    assert.equal(appRes.status, 200);
    assert.equal(appBody.request.status, 'completed');
    assert.equal(appBody.vendors.find((v) => v.id === 'v1').handovers, 43);
    assert.equal(appBody.orders[0].escrowStatus, 'released');
  });

  it('handles wrong-part return, vendor trust penalty, and escrow refund', async () => {
    const { body: created } = await jsonFetch('/api/requests', {
      method: 'POST',
      body: JSON.stringify({
        partType: 'Sensor',
        partSpec: 'Omron E2E-X5ME1 Inductive Proximity Sensor',
        basePrice: 1450,
        qty: 2,
        downtimeRate: 18500,
        location: 'Plot K-22, MIDC Hingna',
        urgencyHours: 2
      })
    });
    const reqId = created.request.id;
    await jsonFetch(`/api/requests/${reqId}/wave2`, { method: 'POST' });
    await jsonFetch(`/api/requests/${reqId}/confirm`, {
      method: 'POST',
      body: JSON.stringify({ vendorId: 'v6' })
    });
    await jsonFetch(`/api/requests/${reqId}/delivery/advance`, { method: 'POST' });
    await jsonFetch(`/api/requests/${reqId}/delivery/advance`, { method: 'POST' });

    const { res: rejRes, body: rejBody } = await jsonFetch(`/api/requests/${reqId}/inspect/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason: 'Wrong bore / thread pitch' })
    });
    assert.equal(rejRes.status, 200);
    assert.ok(rejBody.activeReturn.code.startsWith('RET-MH31-'));

    const { res: refRes, body: refBody } = await jsonFetch(`/api/returns/${rejBody.activeReturn.code}/refund`, {
      method: 'POST',
      body: JSON.stringify({ reason: 'Wrong bore / thread pitch' })
    });
    assert.equal(refRes.status, 200);
    assert.equal(refBody.activeReturn.refunded, true);
    assert.equal(refBody.vendors.find((v) => v.id === 'v6').trust, 4.3);
    assert.equal(refBody.metrics.returnedOrders, 1);
  });
});
