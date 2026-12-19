/* PartFinder holo layer: falling gear, part picker, mascot. Needs THREE (loaded by the page). */
(() => {
const T = window.THREE; if (!T) return;
const $ = id => document.getElementById(id);
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ptr = { x: 0, y: 0 };
addEventListener('pointermove', e => { ptr.x = e.clientX / innerWidth * 2 - 1; ptr.y = e.clientY / innerHeight * 2 - 1; }, { passive: true });
const holo = (c, fill = 0x0f3340) => { const m = new T.MeshStandardMaterial({ color: fill, metalness: .8, roughness: .3, emissive: c, emissiveIntensity: .14 }); m.userData.line = c; return m; };
const dark = new T.MeshBasicMaterial({ color: 0xE8C5A3 });
const white = new T.MeshBasicMaterial({ color: 0xffffff });
const lights = s => { s.add(new T.HemisphereLight(0xcfe6ec, 0x0b2229, 1.4)); const k = new T.DirectionalLight(0xfff0dc, 2.6); k.position.set(3, 4, 5); s.add(k); const r = new T.PointLight(0xC28652, 40, 20); r.position.set(-4, 1, 3); s.add(r); };
const M = (g, m, x = 0, y = 0, z = 0, r) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); if (r) o.rotation.set(...r); const c = m.userData.line; if (c != null) o.add(new T.Mesh(g, new T.MeshBasicMaterial({ color: c, wireframe: true, transparent: true, opacity: .07 })), new T.LineSegments(new T.EdgesGeometry(g, 28), new T.LineBasicMaterial({ color: c }))); return o; };
const smooth = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

/* ---- shared views: one loop renders every visible canvas ---- */
const views = [];
function view(host, fov, z) {
  let ren; try { ren = new T.WebGLRenderer({ alpha: true, antialias: true }); } catch (e) { return null; }
  ren.setPixelRatio(Math.min(devicePixelRatio, 2));
  ren.domElement.style.cssText = 'width:100%;height:100%;display:block';
  host.appendChild(ren.domElement);
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(fov, 1, .1, 100); cam.position.z = z; lights(scene);
  const v = { host, ren, scene, cam, vis: true, tick() {} };
  new ResizeObserver(() => { const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; ren.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }).observe(host);
  new IntersectionObserver(e => { v.vis = e[0].isIntersecting; }).observe(host);
  views.push(v); return v;
}
const t0 = performance.now();
(function loop() { requestAnimationFrame(loop); const t = (performance.now() - t0) / 1000; for (const v of views) { if (!v.vis || !v.host.clientWidth) continue; v.tick(t); v.ren.render(v.scene, v.cam); } })();

/* ---- gear geometry ---- */
function gearGeo(n = 12, ri = .78, ro = 1, depth = .34, hole = .28) {
  const s = new T.Shape(), d = Math.PI * 2 / n;
  for (let i = 0; i < n; i++) {
    const a = i * d;
    [[-.27, ri], [-.13, ro], [.13, ro], [.27, ri]].forEach(([o, r], k) => { const x = Math.cos(a + o * d * 1.9) * r, y = Math.sin(a + o * d * 1.9) * r; (i === 0 && k === 0) ? s.moveTo(x, y) : s.lineTo(x, y); });
  }
  const h = new T.Path(); h.absarc(0, 0, hole, 0, Math.PI * 2, true); s.holes.push(h);
  const g = new T.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: .04, bevelThickness: .05, bevelSegments: 3, curveSegments: 24 }); g.center(); return g;
}

/* ---- part models (m = body holo, a = accent holo) ---- */
const P = [
  (m, a) => { const g = new T.Group(); g.add(M(new T.TorusGeometry(1, .2, 24, 56), m), M(new T.TorusGeometry(.55, .17, 24, 40), a)); for (let i = 0; i < 8; i++) { const q = i / 8 * 6.283; g.add(M(new T.SphereGeometry(.17, 20, 16), a, Math.cos(q) * .78, Math.sin(q) * .78)); } return g; },
  (m, a) => { const g = new T.Group(); g.add(M(new T.CylinderGeometry(.42, .42, 1.5, 32), m), M(new T.CylinderGeometry(.5, .5, .4, 6), a, 0, .95), M(new T.SphereGeometry(.2, 20, 16), dark, 0, 1.25), M(new T.CylinderGeometry(.08, .08, .7, 12), a, 0, -1.1)); g.rotation.z = .5; return g; },
  (m, a) => { const g = new T.Group(); for (const s of [-1, 1]) g.add(M(new T.CylinderGeometry(.55, .55, .5, 32), a, s * .95, 0, 0, [Math.PI / 2, 0, 0]), M(new T.TorusGeometry(.62, .09, 14, 40), m, s * .95)); g.add(M(new T.BoxGeometry(1.9, .1, .45), m, 0, .66), M(new T.BoxGeometry(1.9, .1, .45), m, 0, -.66)); return g; },
  (m, a) => { const g = new T.Group(); g.add(M(new T.BoxGeometry(1.5, .9, .9), m), M(new T.CylinderGeometry(.22, .22, .5, 20), a, -.4, .65), M(new T.CylinderGeometry(.22, .22, .5, 20), a, .4, .65), M(new T.CylinderGeometry(.35, .35, .5, 24), a, 1, 0, 0, [0, 0, Math.PI / 2]), M(new T.SphereGeometry(.14, 16, 12), dark, 0, 0, .5)); return g; },
  (m) => { const g = new T.Group(); g.add(M(gearGeo(14, .78, 1, .4, .28), m)); return g; },
  (m, a) => { const g = new T.Group(); g.add(M(new T.CylinderGeometry(.62, .62, .4, 6), m, 0, .9), M(new T.CylinderGeometry(.3, .3, 1.6, 24), a, 0, -.1)); for (let i = 0; i < 6; i++) g.add(M(new T.TorusGeometry(.3, .05, 8, 24), m, 0, -.75 + i * .2, 0, [Math.PI / 2, 0, 0])); g.rotation.z = .6; return g; },
  (m) => { const pts = []; for (let i = 0; i <= 120; i++) { const a = i / 120 * Math.PI * 12; pts.push(new T.Vector3(Math.cos(a) * .55, i / 120 * 2.2 - 1.1, Math.sin(a) * .55)); } const g = new T.Group(); g.add(M(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 220, .1, 10), m)); return g; }
];
const COLORS = [0xE8C5A3, 0xC28652, 0x6fa8b8, 0xE8C5A3, 0xC28652, 0x6fa8b8, 0xE8C5A3];
function build(i) {
  const g = P[i % P.length](holo(COLORS[i % COLORS.length]), holo(0xC28652, 0x3a2616));
  const box = new T.Box3().setFromObject(g), sz = box.getSize(new T.Vector3()), c = box.getCenter(new T.Vector3());
  const w = new T.Group(); g.position.sub(c); w.add(g); w.scale.setScalar(2.5 / Math.max(sz.x, sz.y, sz.z)); return w;
}

/* ---- part picker ---- */
function picker() {
  const host = $('pf-picker'), parts = window.PF_PARTS; if (!host || !parts) return;
  host.innerHTML = '<div class="pf-card"><div class="pf-view" id="pf-view"><img id="pf-photo" alt="Your part photo" hidden></div><div class="pf-info"><span class="pf-tag">Pick a part</span><h2 id="pf-name"></h2><p id="pf-spec"></p><b id="pf-price"></b><div class="pf-chips" id="pf-chips" role="group" aria-label="Choose a part"></div><label class="pf-up">📷 Use my own part photo<input id="pf-file" type="file" accept="image/*" hidden></label></div></div>';
  const v = view($('pf-view'), 32, 7.5); const holder = new T.Group(); if (v) v.scene.add(holder);
  let model, pop = 0, vel = 0;
  const chips = $('pf-chips');
  parts.forEach((p, i) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-pressed', 'false'); b.innerHTML = '<i style="--c:#' + COLORS[i % COLORS.length].toString(16).padStart(6, '0') + '"></i>' + p.type; b.onclick = () => pick(i); chips.appendChild(b); });
  function pick(i) {
    const p = parts[i]; window.pfSelectPart(i);
    window.PF_UPLOADED_PHOTO_URL = null;
    $('pf-name').textContent = p.type; $('pf-spec').textContent = p.spec; $('pf-price').textContent = 'from ₹' + p.basePrice.toLocaleString('en-IN') + ' each';
    [...chips.children].forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
    $('pf-photo').hidden = true;
    if (v) { if (model) holder.remove(model); model = build(i); holder.add(model); pop = -.45; vel = 0; }
  }
  $('pf-file').onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = async () => {
      $('pf-photo').src = r.result;
      $('pf-photo').hidden = false;
      try {
        const resp = await fetch('/api/uploads/part-photo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename: f.name, dataUrl: r.result })
        });
        if (resp.ok) {
          const data = await resp.json();
          window.PF_UPLOADED_PHOTO_URL = data.url;
          $('pf-photo').src = data.url;
        }
      } catch {
        // Fallback to local preview if upload fails
      }
    };
    r.readAsDataURL(f);
  };
  if (v) v.tick = t => { vel += -pop * 70 * .016; vel *= .9; pop += vel * .016; holder.scale.set(1 - pop * .5, 1 + pop, 1 - pop * .5); holder.rotation.y += ((RM ? 0 : t * .6) + ptr.x * .6 - holder.rotation.y) * .06; holder.rotation.x = .25 + ptr.y * .25; holder.position.y = RM ? 0 : Math.sin(t * 1.6) * .1; };
  pick(0);
}

/* ---- Bolt: a reticle-style AI core ---- */
function bolt(host, fill) {
  if (!host) return; const v = view(host, 34, 6.4); if (!v) return;
  const g = new T.Group(); g.scale.setScalar(.85); v.scene.add(g);
  const core = M(new T.IcosahedronGeometry(.6, 1), holo(0xE8C5A3, fill)); g.add(core);
  const eye = M(new T.SphereGeometry(.2, 24, 16), new T.MeshBasicMaterial({ color: 0xC28652 })); g.add(eye);
  const rm = c => new T.MeshBasicMaterial({ color: c, transparent: true, opacity: .85 });
  const rings = [[1.05, 0xE8C5A3, .016], [1.3, 0xC28652, .02], [1.55, 0x6fa8b8, .012]].map(([r, c, t], i) => { const o = M(new T.TorusGeometry(r, t, 8, 96), rm(c)); o.rotation.set(1.2 * i, .5 * i, 0); g.add(o); return o; });
  const dial = new T.Group(); g.add(dial);
  for (let i = 0; i < 24; i++) { const a = i / 24 * 6.283; dial.add(M(new T.BoxGeometry(.02, i % 6 ? .09 : .18, .02), rm(0xE8C5A3), Math.cos(a) * 1.8, Math.sin(a) * 1.8, 0, [0, 0, a - Math.PI / 2])); }
  v.tick = t => { const k = RM ? 0 : 1; rings.forEach((o, i) => { o.rotation.z += (i % 2 ? -1 : 1) * .004 * k; o.rotation.x += .002 * k; }); dial.rotation.z = -t * .15 * k; core.rotation.y = t * .5 * k; core.rotation.x = ptr.y * .3; eye.position.set(ptr.x * .16, -ptr.y * .16, .5); eye.scale.setScalar(1 + Math.sin(t * 3) * .12 * k); g.rotation.y = ptr.x * .35; g.rotation.x = ptr.y * .2; };
}

/* ---- the gear that falls and rolls as you scroll ---- */
function fallingGear() {
  $('pf-gear-canvas')?.remove();
  let ren; try { const cv = document.createElement('canvas'); cv.id = 'pf-gear-canvas'; document.body.appendChild(cv); ren = new T.WebGLRenderer({ canvas: cv, alpha: true, antialias: true }); } catch (e) { return; }
  ren.setPixelRatio(Math.min(devicePixelRatio, 2));
  const sc = new T.Scene(), cam = new T.OrthographicCamera(0, 1, 0, -1, -1000, 1000); lights(sc); cam.position.z = 500;
  const hold = new T.Group(), gear = M(gearGeo(12, .78, 1, .36, .3), holo(0xE8C5A3)); hold.add(gear); const hud = new T.Mesh(new T.TorusGeometry(1.32, .025, 8, 96), new T.MeshBasicMaterial({ color: 0xC28652, transparent: true, opacity: .85 })); hold.add(hud); sc.add(hold);
  const logoSvg = document.querySelector('header .gear-spin')?.closest('svg'); if (logoSvg) logoSvg.classList.add('pf-logo-gear');
  let W = 1, H = 1; const size = () => { W = innerWidth; H = innerHeight; ren.setSize(W, H, false); cam.right = W; cam.bottom = -H; cam.updateProjectionMatrix(); }; size(); addEventListener('resize', size);
  const st = { x: 0, y: 0, ok: false }; let last = 0;
  (function frame(now) {
    requestAnimationFrame(frame); const dt = Math.min(.1, (now - last) / 1000 || .016); last = now;
    const max = Math.max(1, document.documentElement.scrollHeight - innerHeight), p = Math.min(1, Math.max(0, scrollY / max));
    const lr = logoSvg ? logoSvg.getBoundingClientRect() : { left: 28, top: 28, width: 24, height: 24 };
    const lx = lr.left + lr.width / 2, ly = lr.top + lr.height / 2, sx = (lx < 0 || lx > W) ? 40 : lx, sy = (ly < 0 || ly > H * .3) ? 40 : ly, det = smooth(0, .05, p);
    const R = 12 + 44 * smooth(0, .12, p);
    const path = .5 + .36 * Math.sin(p * Math.PI * 5 + .6);
    const bounce = RM ? 0 : Math.abs(Math.sin(p * 70)) * 16 * det;
    const tx = sx + (W * path - sx) * det, ty = sy + (H - 90 - sy) * smooth(0, 1, p) * 1 - bounce;
    if (!st.ok) { st.x = tx; st.y = ty; st.ok = true; }
    const k = RM ? 1 : 1 - Math.exp(-dt * 9), nx = st.x + (tx - st.x) * k, ny = st.y + (ty - st.y) * k;
    gear.rotation.z -= ((nx - st.x) + (ny - st.y) * .35) / R + (RM ? 0 : .004);
    st.x = nx; st.y = ny;
    hold.position.set(st.x, -st.y, 0); hold.scale.setScalar(R);
    hold.rotation.y = .5 * det * Math.sin(p * 9); hold.rotation.x = .3 * det;
    if (logoSvg) logoSvg.style.opacity = String(1 - Math.min(1, p * 60));
    hud.rotation.z -= .01; ren.render(sc, cam);
  })();
}

picker();
bolt($('bolt-stage'), 0x1B4C5A);
bolt($('profile-bolt'), 0x2F7686);
fallingGear();
})();
