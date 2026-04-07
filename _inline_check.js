
/* Cyber Depo – Elszámolások (SYNC v4.3)
   - localStorage mentés mindig
   - Netlify: automatikus Netlify Blobs szinkron
   - GitHub Pages: opcionális GitHub API szinkron (token szükséges)
   - Belépés: cyberdepo / 123321rewREW
*/

(function () {
  'use strict';

  

  // ---- Belépés + helyi mentés (LOCAL ONLY)
// Ez a build alapból localStorage-ba ment, DE ha Netlify-on fut, automatikusan szinkronizál Netlify Functions + Netlify Blobs segítségével.
// Így ugyanazokat az elszámolásokat látod bármelyik eszközről, ha ugyanazt a webcímet nyitod meg.
//
// Belépés (helyi ellenőrzés): cyberdepo / 123321rewREW

const AUTH_DEFAULT_USER = 'cyberdepo';
const AUTH_DEFAULT_PASS = '123321rewREW';

// régi (felhős) verzióból maradt session kulcsok takarítása
try {
  sessionStorage.removeItem('cd_auth_b64');
} catch {}

function isAuthed() {
  try { return sessionStorage.getItem('cd_auth_ok') === '1'; } catch { return false; }
}

async function requireAuth() {
  const ov = document.getElementById('authOverlay');
  // Ha nincs overlay, akkor nincs auth (pl. régi HTML)
  if (!ov) return true;

  const uEl = document.getElementById('authUser');
  const pEl = document.getElementById('authPass');
  const errEl = document.getElementById('authErr');
  const infoEl = document.getElementById('authInfo');
  const btn = document.getElementById('btnAuthLogin');

  const setErr = (msg) => {
    if (!errEl) return;
    errEl.style.display = msg ? '' : 'none';
    errEl.textContent = msg || '';
  };
  const setInfo = (msg) => {
    if (!infoEl) return;
    infoEl.style.display = msg ? '' : 'none';
    infoEl.textContent = msg || '';
  };

  const showOverlay = () => {
    ov.style.display = 'flex';
    if (uEl && !uEl.value) uEl.value = AUTH_DEFAULT_USER;
    if (pEl) pEl.value = '';
    setErr('');
    setInfo('A mentés automatikus. Netlify alatt azonnali felhő szinkron van, GitHub Pages alatt a Beállításoknál tudod bekapcsolni a GitHub szinkront.');
  };

  // ha már belépett ebben a sessionben
  if (isAuthed()) {
    ov.style.display = 'none';
    return true;
  }

  showOverlay();

  const doLogin = async () => {
    setErr('');
    const user = (uEl?.value || '').trim();
    const pass = (pEl?.value || '').trim();
    if (!user || !pass) throw new Error('Kérlek töltsd ki mindkét mezőt.');

    if (user !== AUTH_DEFAULT_USER || pass !== AUTH_DEFAULT_PASS) {
      throw new Error('Hibás felhasználó vagy jelszó.');
    }

    try { sessionStorage.setItem('cd_auth_ok', '1'); } catch {}
    ov.style.display = 'none';
    try { await initCloudSync({ force: true }); } catch {}
    render();
    toast('Belépés', 'Sikeres belépés. A mentés automatikus, a felhő szinkron a beállított tárhely szerint fut.');
    return true;
  };

  if (btn) btn.onclick = async () => {
    try { await doLogin(); } catch (e) { setErr(e.message || 'Hibás belépés.'); }
  };
  if (pEl) pEl.onkeydown = (ev) => { if (ev.key === 'Enter') btn?.click(); };

  return false;
}

// ---- Helpers
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const uid = () => (crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

  const parseNum = (v) => {
    if (v === null || v === undefined) return 0;
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    const s = String(v).replace(/\s/g, '').replace(',', '.');
    const n = Number(s);
    return isFinite(n) ? n : 0;
  };


  const calcSettlementFinance = (s, rate = parseNum(db?.settings?.colleagueAddressPayHuf)) => {
    const stops = parseNum(s?.stops);
    const tips = parseNum(s?.tipsHuf);
    const pen = parseNum(s?.penaltiesHuf);
    const miss = parseNum(s?.missingCashHuf);
    const car = parseNum(s?.carDeductionHuf || 0);
    const phone = parseNum(s?.phoneRentalHuf || 0);
    const addressPay = stops * rate;
    const totalDeduction = pen + miss + car + phone;
    const payout = addressPay - totalDeduction;
    const positivePayout = Math.max(0, payout);
    const negativeBalance = Math.max(0, -payout);
    const collectibleDeduction = Math.max(0, Math.min(addressPay, totalDeduction));
    const collectibleCar = Math.max(0, Math.min(car, Math.max(0, addressPay - pen - miss - phone)));
    const uncollectibleCar = Math.max(0, car - collectibleCar);
    return {
      stops, tips, pen, miss, car, phone, addressPay, totalDeduction,
      payout, positivePayout, negativeBalance,
      collectibleDeduction, collectibleCar, uncollectibleCar
    };
  };

  const fmtHuf = (n) => new Intl.NumberFormat('hu-HU', { style: 'currency', currency: 'HUF', maximumFractionDigits: 0 }).format(parseNum(n));
  const fmtEur = (n) => new Intl.NumberFormat('hu-HU', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 }).format(parseNum(n));
  const fmtInt = (n) => new Intl.NumberFormat('hu-HU', { maximumFractionDigits: 0 }).format(parseNum(n));
  const fmtDate = (d) => {
    if (!d) return '';
    const dt = new Date(d);
    if (isNaN(dt.getTime())) return '';
    return dt.toLocaleDateString('hu-HU');
  };
  const isoDate = (d) => new Date(d).toISOString().slice(0, 10);

  const monthToRange = (yyyyMm) => {
    // yyyy-mm -> {start,end}
    const [y, m] = yyyyMm.split('-').map(x => parseInt(x, 10));
    if (!y || !m) return { start: '', end: '' };
    const start = new Date(Date.UTC(y, m - 1, 1));
    const end = new Date(Date.UTC(y, m, 0)); // last day of month
    return { start: isoDate(start), end: isoDate(end) };
  };

  const daysInclusive = (startIso, endIso) => {
    const a = new Date(startIso);
    const b = new Date(endIso);
    if (isNaN(a.getTime()) || isNaN(b.getTime())) return 0;
    // normalize to UTC midnight
    const au = Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate());
    const bu = Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate());
    const diff = Math.floor((bu - au) / (24 * 3600 * 1000));
    return diff >= 0 ? (diff + 1) : 0;
  };

  const withinRange = (dateIso, startIso, endIso) => {
    if (!dateIso || !startIso || !endIso) return false;
    return dateIso >= startIso && dateIso <= endIso;
  };

  // ---- Storage
  const LS_KEY = 'cyber_depo_elszamolas_v1';

  // ---- Cloud sync (Netlify vagy GitHub Pages)
  // Netlify alatt: Functions + Blobs
  // GitHub Pages alatt: GitHub Contents API (token szükséges íráshoz)
  const CLOUD = {
    enabled: false,
    mode: 'none',
    label: 'Helyi mentés',
    etag: null,
    debounce: null,
    inited: false,
    lastPullAt: 0,
    pollTimer: null,
    focusBound: false,
  };

  function inferGitHubRepoFromLocation() {
    try {
      const host = String(location.hostname || '').toLowerCase();
      if (!host.endsWith('.github.io')) return null;
      const owner = host.replace(/\.github\.io$/, '');
      const parts = String(location.pathname || '/').split('/').filter(Boolean);
      const repo = parts[0] || `${owner}.github.io`;
      if (!owner || !repo) return null;
      return { owner, repo };
    } catch {
      return null;
    }
  }

  function getGitHubSyncConfig() {
    const inferred = inferGitHubRepoFromLocation();
    const owner = String(db?.settings?.githubRepoOwner || inferred?.owner || '').trim();
    const repo = String(db?.settings?.githubRepoName || inferred?.repo || '').trim();
    const branch = String(db?.settings?.githubRepoBranch || 'main').trim() || 'main';
    const filePath = String(db?.settings?.githubRepoPath || '.sync/cyberdepo-elszamolas.json').trim().replace(/^\/+/, '');
    const token = String(db?.settings?.githubToken || '').trim();

    if (!owner || !repo || !filePath) return null;

    return {
      owner,
      repo,
      branch,
      filePath,
      token,
      canWrite: !!token,
    };
  }

  function getCloudModeLabel() {
    if (CLOUD.mode === 'netlify') return 'Netlify felhő';
    if (CLOUD.mode === 'github') return 'GitHub szinkron';
    const gh = getGitHubSyncConfig();
    if (gh && !gh.canWrite) return 'Helyi mentés (GitHub token kell a szinkronhoz)';
    return 'Helyi mentés';
  }

  function updateCloudBadge() {
    const badge = $('#statusBadge');
    if (!badge) return;
    badge.classList.remove('text-bg-success', 'text-bg-warning', 'text-bg-info');
    badge.classList.add('text-bg-secondary');
    badge.textContent = getCloudModeLabel();
  }

  async function cloudDetectNetlify() {
    try {
      const r = await fetch('/api/health', { cache: 'no-store' });
      return !!r && r.ok;
    } catch {
      return false;
    }
  }

  function getDbUpdatedAt(obj) {
    try { return Number(obj?.meta?.lastUpdated || 0) || 0; } catch { return 0; }
  }

  function mergeRemoteDb(remoteDb) {
    db = { ...defaultDB(), ...remoteDb, settings: { ...defaultDB().settings, ...(remoteDb?.settings || {}) } };
    saveDB(false, '');
  }

  function utf8ToBase64(str) {
    try {
      const bytes = new TextEncoder().encode(String(str ?? ''));
      let binary = '';
      bytes.forEach(b => { binary += String.fromCharCode(b); });
      return btoa(binary);
    } catch {
      return btoa(unescape(encodeURIComponent(String(str ?? ''))));
    }
  }

  function base64ToUtf8(b64) {
    const clean = String(b64 || '').replace(/\s+/g, '');
    try {
      const binary = atob(clean);
      const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
      return new TextDecoder().decode(bytes);
    } catch {
      return decodeURIComponent(escape(atob(clean)));
    }
  }

  function githubContentsUrl(cfg, forWrite = false) {
    const encodedPath = cfg.filePath.split('/').map(part => encodeURIComponent(part)).join('/');
    const base = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${encodedPath}`;
    return forWrite ? base : `${base}?ref=${encodeURIComponent(cfg.branch)}`;
  }

  function githubHeaders(cfg, hasBody = false) {
    const headers = {
      'accept': 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
    };
    if (hasBody) headers['content-type'] = 'application/json';
    if (cfg?.token) headers['authorization'] = `Bearer ${cfg.token}`;
    return headers;
  }

  async function githubPull({ silent = true } = {}) {
    const cfg = getGitHubSyncConfig();
    if (!cfg) return null;

    const r = await fetch(githubContentsUrl(cfg, false), {
      method: 'GET',
      headers: githubHeaders(cfg, false),
      cache: 'no-store',
    });

    if (r.status === 404) {
      CLOUD.etag = null;
      return null;
    }

    if (!r.ok) {
      if (!silent && (r.status === 401 || r.status === 403)) {
        toast('GitHub szinkron', 'A GitHub token hiányzik vagy hibás.');
      }
      throw new Error('GitHub letöltés sikertelen.');
    }

    const payload = await r.json().catch(() => ({}));
    const raw = String(payload?.content || '').replace(/\n/g, '');
    CLOUD.etag = payload?.sha || null;
    if (!raw) return null;

    let parsed = JSON.parse(base64ToUtf8(raw));
    if (parsed && typeof parsed === 'object' && parsed.db) parsed = parsed.db;
    return parsed;
  }

  async function githubPush({ silent = true } = {}, skipConflictResolve = false) {
    const cfg = getGitHubSyncConfig();
    if (!cfg || !cfg.canWrite) {
      if (!silent) toast('GitHub szinkron', 'Adj meg GitHub tokent a Beállításoknál.');
      return false;
    }

    const body = {
      message: `Cyber Depo app sync ${new Date().toISOString()}`,
      content: utf8ToBase64(JSON.stringify({ db, savedAt: Date.now() })),
      branch: cfg.branch,
    };
    if (CLOUD.etag) body.sha = CLOUD.etag;

    const r = await fetch(githubContentsUrl(cfg, true), {
      method: 'PUT',
      headers: githubHeaders(cfg, true),
      body: JSON.stringify(body),
    });

    if ((r.status === 409 || r.status === 422) && !skipConflictResolve) {
      const latest = await githubPull({ silent: true }).catch(() => null);
      const localTs = getDbUpdatedAt(db);
      const remoteTs = getDbUpdatedAt(latest);

      if (latest && remoteTs > localTs) {
        mergeRemoteDb(latest);
        if (!silent) toast('GitHub szinkron', 'Frissítve a GitHubból (másik eszköz módosított).');
        render();
        return true;
      }

      return await githubPush({ silent }, true);
    }

    if (!r.ok) {
      if (!silent) toast('GitHub szinkron', 'Nem sikerült feltölteni a GitHubra.');
      return false;
    }

    const payload = await r.json().catch(() => ({}));
    CLOUD.etag = payload?.content?.sha || payload?.commit?.sha || CLOUD.etag;
    return true;
  }

  async function netlifyPull({ silent = true } = {}) {
    const headers = {};
    if (CLOUD.etag) headers['if-none-match'] = CLOUD.etag;

    const r = await fetch('/api/state', { method: 'GET', headers, cache: 'no-store' });

    if (r.status === 304) {
      const newEtag = r.headers.get('etag');
      if (newEtag) CLOUD.etag = newEtag;
      return null;
    }
    if (r.status === 204) return null;

    if (!r.ok) throw new Error('Felhő letöltés sikertelen.');

    const newEtag = r.headers.get('etag');
    if (newEtag) CLOUD.etag = newEtag;

    const payload = await r.json();
    const remoteDb = payload?.db ?? payload ?? null;
    if (payload?.etag) CLOUD.etag = payload.etag;
    return remoteDb;
  }

  async function netlifyPush({ silent = true } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (CLOUD.etag) headers['if-match'] = CLOUD.etag;

    const r = await fetch('/api/state', {
      method: 'POST',
      headers,
      body: JSON.stringify({ db }),
    });

    if (r.status === 409) {
      const j = await r.json().catch(() => ({}));
      const latest = j?.latest ?? null;
      const latestEtag = r.headers.get('etag') || j?.etag || null;

      const localTs = getDbUpdatedAt(db);
      const remoteTs = getDbUpdatedAt(latest);

      if (latest && remoteTs > localTs) {
        mergeRemoteDb(latest);
        if (!silent) toast('Felhő', 'Frissítve a felhőből (másik eszköz módosított).');
        CLOUD.etag = latestEtag || CLOUD.etag;
        render();
        return true;
      }

      CLOUD.etag = latestEtag || CLOUD.etag;
      return await netlifyPush({ silent });
    }

    if (!r.ok) {
      if (!silent) toast('Felhő', 'Nem sikerült feltölteni. (Offline?)');
      return false;
    }

    const newEtag = r.headers.get('etag');
    if (newEtag) CLOUD.etag = newEtag;
    else {
      const j = await r.json().catch(() => ({}));
      if (j?.etag) CLOUD.etag = j.etag;
    }
    return true;
  }

  async function cloudPull({ silent = true } = {}) {
    if (!CLOUD.enabled) return null;
    if (CLOUD.mode === 'netlify') return await netlifyPull({ silent });
    if (CLOUD.mode === 'github') return await githubPull({ silent });
    return null;
  }

  async function cloudPush({ silent = true } = {}) {
    if (!CLOUD.enabled) return false;
    if (CLOUD.mode === 'netlify') return await netlifyPush({ silent });
    if (CLOUD.mode === 'github') return await githubPush({ silent });
    return false;
  }

  async function refreshFromCloud({ silent = true, showToastOnRemote = false } = {}) {
    const remote = await cloudPull({ silent });
    if (!remote) return null;

    const localTs = getDbUpdatedAt(db);
    const remoteTs = getDbUpdatedAt(remote);

    if (remoteTs > localTs) {
      mergeRemoteDb(remote);
      if (showToastOnRemote) toast(CLOUD.mode === 'github' ? 'GitHub szinkron' : 'Felhő', 'Frissült (másik eszköz).');
      render();
      return remote;
    }

    return null;
  }

  async function initCloudSync({ force = false } = {}) {
    if (CLOUD.pollTimer) {
      clearInterval(CLOUD.pollTimer);
      CLOUD.pollTimer = null;
    }

    CLOUD.enabled = false;
    CLOUD.mode = 'none';
    CLOUD.label = 'Helyi mentés';
    CLOUD.etag = null;

    const netlifyReady = await cloudDetectNetlify();
    if (netlifyReady) {
      CLOUD.enabled = true;
      CLOUD.mode = 'netlify';
      CLOUD.label = 'Netlify felhő';
    } else {
      const gh = getGitHubSyncConfig();
      if (gh && gh.canWrite) {
        CLOUD.enabled = true;
        CLOUD.mode = 'github';
        CLOUD.label = 'GitHub szinkron';
      }
    }

    CLOUD.inited = true;
    updateCloudBadge();

    if (!CLOUD.enabled) return false;

    const remoteDb = await cloudPull({ silent: true }).catch(() => null);
    if (remoteDb) {
      const localTs = getDbUpdatedAt(db);
      const remoteTs = getDbUpdatedAt(remoteDb);

      if (remoteTs > localTs) {
        mergeRemoteDb(remoteDb);
        toast(CLOUD.mode === 'github' ? 'GitHub szinkron' : 'Felhő', 'Adatok betöltve (szinkron).');
      } else if (localTs > remoteTs) {
        await cloudPush({ silent: true });
      }
    } else {
      await cloudPush({ silent: true });
    }

    CLOUD.pollTimer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshFromCloud({ silent: true, showToastOnRemote: true }).catch(() => {});
      }
    }, CLOUD.mode === 'github' ? 15000 : 30000);

    if (!CLOUD.focusBound) {
      window.addEventListener('focus', () => {
        refreshFromCloud({ silent: true, showToastOnRemote: true }).catch(() => {});
      });
      CLOUD.focusBound = true;
    }

    return true;
  }

  function scheduleCloudPush() {
    if (!CLOUD.enabled) return;
    if (CLOUD.debounce) clearTimeout(CLOUD.debounce);
    CLOUD.debounce = setTimeout(() => {
      cloudPush({ silent: true }).catch(() => {});
    }, 900);
  }

  const defaultDB = () => ({
    version: 1,
    settings: {
      // alapértékek a leírásból
      stopPriceHuf: 2000,          // teljes stop ár (bevétel)
      colleagueAddressPayHuf: 1000,// kolléga cím pénz (kifizetés)
      companyAddressMarginHuf: 1000,// cég haszon / stop (ha 2000-1000)
      carDailyEur: 47,
      eurHufRate: 390,
      githubRepoOwner: '',
      githubRepoName: '',
      githubRepoBranch: 'main',
      githubRepoPath: '.sync/cyberdepo-elszamolas.json',
      githubToken: '',
    },
    people: [],
    settlements: [],
    fuel: [],
    cars: [],
    rentals: [],
    monthMeta: {}, // havi összesítők (pl. Total Payout / Sum All)
    otherCosts: [], // opcionális céges költségek (HUF)
  });

  let db = loadDB();

  function loadDB() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return defaultDB();
      const parsed = JSON.parse(raw);
      // migráció helye (ha kell)
      return { ...defaultDB(), ...parsed, settings: { ...defaultDB().settings, ...(parsed.settings || {}) } };
    } catch (e) {
      console.warn('Nem sikerült betölteni az adatokat, alap DB indul.', e);
      return defaultDB();
    }
  }

  
  function saveDB(showToast = false, toastMsg = 'Mentve.') {
    db.meta = db.meta || {};
    db.meta.lastUpdated = Date.now();

    localStorage.setItem(LS_KEY, JSON.stringify(db));

    // Felhő szinkron (ha elérhető)
    scheduleCloudPush();

    const badge = $('#statusBadge');
    badge?.classList.remove('text-bg-secondary');
    badge?.classList.add('text-bg-success');
    if (badge) badge.textContent = 'Mentve';

    setTimeout(() => {
      updateCloudBadge();
    }, 900);


    if (showToast) toast('Kész', toastMsg);
  }

  // ---- Toast

  let toastInst = null;
  function toast(title, body) {
    $('#toastTitle').textContent = title;
    $('#toastBody').textContent = body;
    $('#toastTime').textContent = 'most';
    const el = $('#appToast');
    toastInst = toastInst || new bootstrap.Toast(el, { delay: 2200 });
    toastInst.show();
  }

  // ---- Navigation
  const root = $('#appRoot');

  function markActiveNav(page) {
    try {
      const links = $$('#navOffcanvas [data-nav]');
      links.forEach(a => a.classList.remove('active'));
      const current = links.find(a => (a.getAttribute('href') || '').replace('#','') === page);
      if (current) current.classList.add('active');
    } catch (e) {}
  }


  function closeOffcanvasIfOpen() {
    const off = bootstrap.Offcanvas.getInstance($('#navOffcanvas'));
    off?.hide();
  }

  $$('#navOffcanvas [data-nav]').forEach(a => a.addEventListener('click', (ev) => {
    ev.preventDefault();
    const href = a.getAttribute('href') || '#profit';
    closeOffcanvasIfOpen();
    if (location.hash === href) {
      render();
      return;
    }
    location.hash = href;
  }));

  
  window.addEventListener('hashchange', render);

  // ---- JSON mentés/visszatöltés
  const backupBtn = $('#btnBackupJson');
  if (backupBtn) backupBtn.addEventListener('click', () => {
    try {
      const json = JSON.stringify(db, null, 2);
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      downloadBlob(blob, `cyber-depo-mentes_${new Date().toISOString().slice(0,10)}.json`);
      toast('Mentés', 'JSON mentés letöltve.');
    } catch (e) {
      toast('Hiba', 'Nem sikerült létrehozni a JSON mentést.');
      console.error(e);
    }
  });

  const restoreInput = $('#inputRestoreJson');
  if (restoreInput) restoreInput.addEventListener('change', async (ev) => {
    const f = ev.target.files?.[0];
    if (!f) return;
    try {
      const txt = await f.text();
      const parsed = JSON.parse(txt);
      db = { ...defaultDB(), ...parsed, settings: { ...defaultDB().settings, ...(parsed.settings || {}) } };

      // kompatibilitás: ha fuels/costs van a fájlban
      if (!Array.isArray(db.fuel) && Array.isArray(parsed.fuels)) db.fuel = parsed.fuels;
      if (!Array.isArray(db.otherCosts) && Array.isArray(parsed.costs)) db.otherCosts = parsed.costs;

      saveDB(true, 'JSON visszatöltve.');
      render();
    } catch (e) {
      toast('Hiba', 'Nem sikerült beolvasni a JSON-t.');
      console.error(e);
    } finally {
      ev.target.value = '';
    }
  });

  // ---- Rendering

  function render() {
    const hash = (location.hash || '#profit').replace('#', '');
    const page = hash || 'profit';
    markActiveNav(page);
    if (page === 'people') return renderPeople();
    if (page === 'settlements') return renderSettlements();
    if (page === 'cars') return renderCars();
    if (page === 'fuel') return renderFuel();
    if (page === 'import') return renderImport();
    if (page === 'settings') return renderSettings();
    if (page === 'about') return renderAbout();
    return renderProfit();
  }

  function pageHeader(title, subtitle, rightHtml = '') {
    return `
      <div class="d-flex flex-column flex-md-row align-items-md-center gap-2 justify-content-between mb-3">
        <div>
          <h2 class="mb-1">${escapeHtml(title)}</h2>
          <div class="muted">${subtitle || ''}</div>
        </div>
        <div class="d-flex align-items-center gap-2">
          ${rightHtml}
        </div>
      </div>
    `;
  }

  function emptyState(title, desc, actionHtml = '') {
    return `
      <div class="card">
        <div class="card-body">
          <h5 class="mb-2">${escapeHtml(title)}</h5>
          <p class="small-note mb-3">${escapeHtml(desc)}</p>
          ${actionHtml}
        </div>
      </div>
    `;
  }

  // ---- Profit
  function renderProfit() {
    const month = getUiMonth(UI_KEYS.profitMonth, currentMonth());
    const picker = `

      <div class="input-group cd-monthpicker">

        <button class="btn btn-outline-light" id="btnProfitMonthPrev" title="Előző hónap"><i class="bi bi-chevron-left"></i></button>

        <span class="input-group-text"><i class="bi bi-calendar3"></i></span>

        <input type="month" class="form-control" id="profitMonth" value="${month}">

        <button class="btn btn-outline-light" id="btnProfitMonthNext" title="Következő hónap"><i class="bi bi-chevron-right"></i></button>

        <button class="btn btn-primary" id="btnRecalc"><i class="bi bi-arrow-repeat me-1"></i>Frissítés</button>

        <button class="btn btn-outline-light" id="btnExportCompany"><i class="bi bi-file-earmark-spreadsheet me-1"></i>Céges export</button>

      </div>

    `;

    root.innerHTML = pageHeader('Saját profit', 'Profit = All Stop Preis Net − autóbérlés − tankolás − egyéb költség. A kollégák kifizetése és a levonások külön tájékoztató adatként látszanak.', picker) +
      `
      <div class="row g-3">
        <div class="col-12">
          <div class="card">
            <div class="card-header d-flex align-items-center justify-content-between">
              <div class="fw-semibold"><i class="bi bi-speedometer2 me-2"></i>Összesítő</div>
              <div class="small text-white-50">Hónap: <span class="code-like" id="profitMonthLabel"></span></div>
            </div>
            <div class="card-body" id="profitSummary"></div>
          </div>
        </div>
      </div>

      `;

    // events


    const profitMonthEl = $('#profitMonth');


    


    const storeAndRecalc = () => {


      const m = (profitMonthEl?.value) || currentMonth();


      setUiMonth(UI_KEYS.profitMonth, m);


      recalcProfit();


    };


    


    $('#btnRecalc').addEventListener('click', storeAndRecalc);


    if (profitMonthEl) profitMonthEl.addEventListener('change', storeAndRecalc);


    


    const prevBtn = $('#btnProfitMonthPrev');


    if (prevBtn && profitMonthEl) prevBtn.addEventListener('click', () => {


      const m = addMonthsToYm(profitMonthEl.value || currentMonth(), -1);


      profitMonthEl.value = m;


      setUiMonth(UI_KEYS.profitMonth, m);


      recalcProfit();


    });


    


    const nextBtn = $('#btnProfitMonthNext');


    if (nextBtn && profitMonthEl) nextBtn.addEventListener('click', () => {


      const m = addMonthsToYm(profitMonthEl.value || currentMonth(), 1);


      profitMonthEl.value = m;


      setUiMonth(UI_KEYS.profitMonth, m);


      recalcProfit();


    });


    


    $('#btnExportCompany').addEventListener('click', () => {


      const m = (profitMonthEl?.value) || currentMonth();


      setUiMonth(UI_KEYS.profitMonth, m);


      exportCompany(m);


    });

    const syncW = $('#setSyncWorkspace');
    if (syncW) syncW.addEventListener('input', (e) => { db.settings.syncWorkspace = (e.target.value||'').trim(); saveDB(false);  });
    const syncP = $('#setSyncPass');
    if (syncP) syncP.addEventListener('input', (e) => { db.settings.syncPassphrase = (e.target.value||''); saveDB(false);  });
    const syncU = $('#setSyncUrl');
    if (syncU) syncU.addEventListener('input', (e) => { db.settings.syncSupabaseUrl = (e.target.value||'').trim(); saveDB(false);  });
    const syncK = $('#setSyncKey');
    if (syncK) syncK.addEventListener('input', (e) => { db.settings.syncSupabaseAnonKey = (e.target.value||'').trim(); saveDB(false);  });

    recalcProfit(false);
  }

  function recalcProfit(showToast = false) {
    const month = $('#profitMonth').value || currentMonth();
    setUiMonth(UI_KEYS.profitMonth, month);
    $('#profitMonthLabel').textContent = month;
    const { start, end } = monthToRange(month);

    const vatRate = 0.27;

    const marginPerStopNet = Math.max(0, parseNum(db.settings.stopPriceHuf) - parseNum(db.settings.colleagueAddressPayHuf));
    const marginPerStopGross = marginPerStopNet * (1 + vatRate);
    // A badge csak bizonyos nézetekben létezik; ha nincs a DOM-ban, ne dobjunk hibát.
    const badgeMarginEl = $('#badgeMargin');
    if (badgeMarginEl) badgeMarginEl.textContent = `Haszon/stop (bruttó): ${fmtHuf(marginPerStopGross)}  (nettó: ${fmtHuf(marginPerStopNet)})`;

    // settlements for month (by monthKey or by date range)
    const monthSett = db.settlements.filter(s => (s.monthKey === month) || (s.periodStart && s.periodEnd && rangesOverlap(s.periodStart, s.periodEnd, start, end)));
    const finRows = monthSett.map(s => calcSettlementFinance(s));
    const totalStops = finRows.reduce((a, s) => a + s.stops, 0);
    const totalTips = finRows.reduce((a, s) => a + s.tips, 0);
const totalPen = finRows.reduce((a, s) => a + s.pen, 0);
    const totalMissing = finRows.reduce((a, s) => a + s.miss, 0);
    const totalCarDed = finRows.reduce((a, s) => a + s.car, 0);
    const totalPhoneRent = finRows.reduce((a, s) => a + s.phone, 0);

    // Nettó kifizetés / negatív egyenleg HAVI SZINTEN, kollégánként összesítve
    // (így nem duplázódik, ha valakinek több rész-elszámolása van a hónapban)
    const aggByPerson = new Map();
    monthSett.forEach(s => {
      const key = s.personId || 'unknown';
      const cur = aggByPerson.get(key) || { stops: 0, tips: 0, pen: 0, miss: 0, car: 0, phone: 0 };
      const fin = calcSettlementFinance(s);
      cur.stops += fin.stops;
      cur.tips += fin.tips;
      cur.pen += fin.pen;
      cur.miss += fin.miss;
      cur.car += fin.car;
      cur.phone += fin.phone;
      aggByPerson.set(key, cur);
    });
    let payoutPositive = 0;
    let payoutNegative = 0;
    let netSettlementBalance = 0;
    aggByPerson.forEach(a => {
      const addressPay = a.stops * parseNum(db.settings.colleagueAddressPayHuf);
      const payoutRaw = addressPay - a.pen - a.miss - a.car - a.phone;
      payoutPositive += Math.max(0, payoutRaw);
      payoutNegative += Math.max(0, -payoutRaw);
      netSettlementBalance += payoutRaw;
    });

    // Csak információ: korábbi modell szerinti „cégesen számolt egyenleg” (büntetés+autó levonás levonva)
    const companySettlementBalance = finRows.reduce((a, s) => a + s.payout + s.miss + s.phone, 0);
    const nonCompanyAdjustments = totalMissing + totalPhoneRent;
    const collectibleDeduction = finRows.reduce((a, s) => a + s.collectibleDeduction, 0);
    const collectibleCarDed = finRows.reduce((a, s) => a + s.collectibleCar, 0);
    const uncollectibleCarDed = finRows.reduce((a, s) => a + s.uncollectibleCar, 0);

    const revenueNet = totalStops * parseNum(db.settings.stopPriceHuf);
    const colleaguePay = totalStops * parseNum(db.settings.colleagueAddressPayHuf);
    const grossMarginNet = revenueNet - colleaguePay; // nettó stop haszon
    const grossMarginGross = grossMarginNet * (1 + vatRate); // bruttó stop haszon

    const meta = (db.monthMeta && db.monthMeta[month]) ? db.monthMeta[month] : null;
    // Bevétel (bruttó): ha van Total Payout meta (Sum All), azt használjuk, hogy egyezzen a kapott elszámolással.
    const revenueGross = (meta && meta.sumAllGross)
      ? parseNum(meta.sumAllGross)
      : ((meta && meta.partSumBrutto2)
          ? (parseNum(meta.partSumBrutto2) + ((meta.totalTipsGross!=null && meta.totalTipsGross!=='' ) ? parseNum(meta.totalTipsGross) : totalTips))
          : (revenueNet * (1 + vatRate) + totalTips));
    // Kollégák kifizetendő összesen (címpénz levonások után + borravaló) – a negatív kolléga egyenleg is levonva
    const payoutAfterDeductionsNet = (payoutPositive - payoutNegative);
    const payoutTotalWithTips = payoutAfterDeductionsNet + totalTips;

    // Stop haszon (levonásokból): címpénz alap futárok − kifizetendő címpénz (levonások után) − negatív egyenleg (negatív számként)
    // => összes levonás + negatív hatás (nettó), majd bruttósítva
    const stopHaszonFromDeductionsNet = colleaguePay - payoutAfterDeductionsNet;
    const stopHaszonFromDeductionsGross = stopHaszonFromDeductionsNet * (1 + vatRate);


    // rentals
    const rentals = db.rentals.filter(r => rentalOverlaps(r, start, end));
    const rentalDaysTotal = rentals.reduce((a, r) => a + rentalDaysInRange(r, start, end), 0);
    const rentalCostEur = rentalDaysTotal * parseNum(db.settings.carDailyEur);
    const rentalCostHuf = rentalCostEur * parseNum(db.settings.eurHufRate);

    // fuel
    const fuels = db.fuel.filter(f => withinRange(f.date, start, end));
    const fuelCostHuf = fuels.reduce((a, f) => a + parseNum(f.amountHuf), 0);

    // other company costs
    const other = db.otherCosts.filter(c => withinRange(c.date, start, end));
    const otherCostHuf = other.reduce((a, c) => a + parseNum(c.amountHuf), 0);
    // Profit modell (cég):
    // profit = bevétel (bruttó, bank) − Kollégák össz kifizetendő (címpénz levonások után + borravaló, negatív egyenleg levonva)
    //         − autóbérlés − tankolás − egyéb költség
    // Megjegyzés: a borravaló benne van a bevételben ÉS a kifizetendőben, így automatikusan kiesik a profitból.
    const profitHuf = revenueGross - payoutTotalWithTips - rentalCostHuf - fuelCostHuf - otherCostHuf;


    // Fontos: a büntetés/hiány/telefon/autó levonás a kollégák elszámolását csökkenti (ha levonásra kerül),
    // ezért NEM része a cég profit számításának. A negatív kolléga egyenleg itt információ (kolléga tartozás), nem költség.

    const summary = `
      <div class="row g-3">
        <div class="col-12">
          <div class="d-flex flex-wrap gap-2">
            <span class="badge text-bg-primary"><i class="bi bi-pin-map-fill me-1"></i>Stopok: ${fmtInt(totalStops)}</span>
            <span class="badge text-bg-success"><i class="bi bi-cash-coin me-1"></i>All Stop Preis Net: ${fmtHuf(allStopPreisNet)}</span>
            <span class="badge text-bg-secondary"><i class="bi bi-person-check-fill me-1"></i>Kollégák kifiz. (összesen): ${fmtHuf(payoutTotalWithTips)}</span>
            <span class="badge text-bg-warning"><i class="bi bi-graph-down me-1"></i>Profit: ${fmtHuf(profitHuf)}</span>
          </div>
          </div>
        </div>

        <div class="col-12">
          <div class="cd-summary-grid">
            <div class="card">
            <div class="card-body">
              <div class="kpi">${fmtHuf(profitHuf)}</div>
              <div class="kpi-sub">Becsült profit (HUF)</div>
              <hr class="soft my-3">
              <div class="d-flex justify-content-between"><span class="muted">Bevétel (bruttó, bank)</span><span>${fmtHuf(revenueGross)}</span></div>
              <div class="d-flex justify-content-between"><span class="muted">Kollégák össz kifizetendő (címpénz + borravaló)</span><span>− ${fmtHuf(payoutTotalWithTips)}</span></div>
              <div class="d-flex justify-content-between"><span class="muted">Autóbérlés</span><span>− ${fmtHuf(rentalCostHuf)} <span class="muted">(${fmtEur(rentalCostEur)} / ${rentalDaysTotal} nap)</span></span></div>
              <div class="d-flex justify-content-between"><span class="muted">Tankolás</span><span>− ${fmtHuf(fuelCostHuf)}</span></div>
              <div class="d-flex justify-content-between"><span class="muted">Egyéb költség</span><span>− ${fmtHuf(otherCostHuf)}</span></div>
              <hr class="soft my-3">
              <div class="d-flex justify-content-between"><span class="muted">Borravaló (átfolyó, benne a bevételben és a kifizetendőben)</span><span class="muted">${fmtHuf(totalTips)}</span></div>
              <div class="d-flex justify-content-between"><span class="muted">Büntetés/levonás (kolléga terhére)</span><span class="muted">${fmtHuf(totalPen)}</span></div>
              <div class="d-flex justify-content-between"><span class="muted">Hiány + telefon (kolléga terhére)</span><span class="muted">${fmtHuf(nonCompanyAdjustments)}</span></div>
              <div class="d-flex justify-content-between"><span class="muted">Autó levonás (kolléga terhére)</span><span class="muted">${fmtHuf(totalCarDed)}</span></div>
              <div class="d-flex justify-content-between"><span class="muted">Negatív kolléga egyenleg (tartozás, nem költség)</span><span class="text-warning">(${fmtHuf(payoutNegative)})</span></div>
              <div class="small-note mt-2">
                <i class="bi bi-info-circle me-1"></i>
                A profit itt egyszerűen: Bevétel (bruttó, bank) − Kollégák kifizetendő (címpénz + borravaló, negatív egyenleg levonva) − Autóbérlés − Tankolás − Egyéb. A borravaló átfolyó, ezért a profitból automatikusan kiesik.
              </div>
            </div>
          </div>
            <div class="card">
            <div class="card-body">
              <div class="kpi">${fmtHuf(payoutTotalWithTips)}</div>
              <div class="kpi-sub">Kollégák össz kifizetendő (HUF)</div>
              <hr class="soft my-3">
              <div class="d-flex justify-content-between"><span class="muted">Cím pénz (alap)</span><span>${fmtHuf(colleaguePay)}</span></div>
              <div class="d-flex justify-content-between"><span class="muted">Kifizetendő címpénz (levonások után + negatív)</span><span>${fmtHuf(payoutAfterDeductionsNet)}</span></div>
              <div class="d-flex justify-content-between"><span class="muted">Borravaló (futáré)</span><span>${fmtHuf(totalTips)}</span></div>
              <div class="d-flex justify-content-between"><span class="muted">Kifizetendő összesen (címpénz + borravaló)</span><span class="fw-semibold">${fmtHuf(payoutTotalWithTips)}</span></div>
              <div class="d-flex justify-content-between"><span class="muted">Büntetés/levonás</span><span>− ${fmtHuf(totalPen)}</span></div>
              <div class="d-flex justify-content-between"><span class="muted">Hiány</span><span>− ${fmtHuf(totalMissing)}</span></div>
              <div class="d-flex justify-content-between"><span class="muted">Autó levonás</span><span>− ${fmtHuf(totalCarDed)}</span></div>
              <div class="d-flex justify-content-between"><span class="muted">Telefon bérlés</span><span>− ${fmtHuf(totalPhoneRent)}</span></div>
              <div class="d-flex justify-content-between"><span class="muted">Negatív kolléga egyenleg</span><span class="text-warning">(${fmtHuf(payoutNegative)})</span></div>
              <div class="small-note mt-2">
                <i class="bi bi-shield-check me-1"></i>
                Benzin NINCS benne az emberi elszámolás exportban.
              </div>
            </div>
          </div>
        </div>

        <div class="col-12">
          ${renderProfitBreakdownTable(monthSett, start, end)}
        </div>
      </div>
    `;

    $('#profitSummary').innerHTML = summary;
    if (showToast) toast('Frissítve', 'Profit újraszámolva.');
  }

  function renderProfitBreakdownTable(monthSett, start, end) {
    if (!monthSett.length) {
      return `
        <div class="card">
          <div class="card-body">
            <div class="small-note">Nincs elszámolás ebben az időszakban. Menj az <a href="#settlements">Elszámolások</a> fülre és rögzíts adatot.</div>
          </div>
        </div>
      `;
    }

    const rows = monthSett
      .map(s => {
        const p = db.people.find(x => x.id === s.personId);
        const name = p?.name || 'Ismeretlen';
        const stops = parseNum(s.stops);
        const colleaguePay = stops * parseNum(db.settings.colleagueAddressPayHuf);
        const payout = colleaguePay - parseNum(s.penaltiesHuf) - parseNum(s.missingCashHuf) - parseNum(s.carDeductionHuf || 0) - parseNum(s.phoneRentalHuf || 0);
        return { name, stops, colleaguePay, tips: parseNum(s.tipsHuf), pen: parseNum(s.penaltiesHuf), miss: parseNum(s.missingCashHuf), car: parseNum(s.carDeductionHuf || 0), phone: parseNum(s.phoneRentalHuf || 0), payout };
      })
      .sort((a,b) => b.stops - a.stops);

    return `
      <div class="card">
        <div class="card-header fw-semibold">
          <i class="bi bi-list-check me-2"></i>Sofőr bontás (emberi kifizetés)
        </div>
        <div class="card-body p-0">
          <div class="table-responsive">
            <table class="table table-sm mb-0">
              <thead>
                <tr>
                  <th>Név</th>
                  <th class="text-end">Stop</th>
                  <th class="text-end">Cím pénz</th>
                  <th class="text-end">Borravaló</th>
                  <th class="text-end">Büntetés</th>
                  <th class="text-end">Hiány</th>
                  <th class="text-end">Autó lev.</th>
                  <th class="text-end">Telefon</th>
                  <th class="text-end">Kifizetendő</th>
                </tr>
              </thead>
              <tbody>
                ${rows.map(r => `
                  <tr>
                    <td>${escapeHtml(r.name)}</td>
                    <td class="text-end">${fmtInt(r.stops)}</td>
                    <td class="text-end">${fmtHuf(r.colleaguePay)}</td>
                    <td class="text-end">${fmtHuf(r.tips)}</td>
                    <td class="text-end">− ${fmtHuf(r.pen)}</td>
                    <td class="text-end">− ${fmtHuf(r.miss)}</td>
                    <td class="text-end">− ${fmtHuf(r.car)}</td>
                    <td class="text-end">− ${fmtHuf(r.phone)}</td>
                    <td class="text-end fw-semibold">${fmtHuf(r.payout)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  // ---- People
  function renderPeople() {
    const right = `<button class="btn btn-primary" id="btnAddPerson"><i class="bi bi-person-plus-fill me-1"></i>Új ember</button>`;
    root.innerHTML = pageHeader('Emberek', 'Sofőrök/kollégák felvétele. Az elszámolások emberenként rögzíthetők.', right) +
      `
      <div id="peopleList"></div>
      ${personModalHtml()}
      `;

    $('#btnAddPerson').addEventListener('click', () => openPersonModal());

    renderPeopleList();
  }

  function renderPeopleList() {
    if (!db.people.length) {
      $('#peopleList').innerHTML = emptyState('Még nincs felvéve ember', 'Kezdéshez add hozzá az első kollégát.', `
        <button class="btn btn-primary" id="btnFirstPerson"><i class="bi bi-person-plus-fill me-1"></i>Ember felvétele</button>
      `);
      $('#btnFirstPerson').addEventListener('click', () => openPersonModal());
      return;
    }

    const rows = [...db.people].sort((a,b) => a.name.localeCompare(b.name, 'hu')).map(p => `
      <tr>
        <td class="fw-semibold">${escapeHtml(p.name)}</td>
        <td>${escapeHtml(p.employeeId || '')}</td>
        <td>${escapeHtml(p.phone || '')}</td>
        <td class="text-end">
          <div class="btn-group btn-group-sm">
            <button class="btn btn-outline-light" data-action="edit" data-id="${p.id}"><i class="bi bi-pencil"></i></button>
            <button class="btn btn-outline-info" data-action="export" data-id="${p.id}" title="Export (aktuális hónap)"><i class="bi bi-file-earmark-spreadsheet"></i></button>
            <button class="btn btn-outline-danger" data-action="del" data-id="${p.id}"><i class="bi bi-trash"></i></button>
          </div>
        </td>
      </tr>
    `).join('');

    $('#peopleList').innerHTML = `
      <div class="card">
        <div class="card-header fw-semibold d-flex align-items-center justify-content-between">
          <span><i class="bi bi-people-fill me-2"></i>Lista</span>
          <div class="small text-white-50">${db.people.length} fő</div>
        </div>
        <div class="card-body p-0">
          <div class="table-responsive">
            <table class="table table-sm mb-0">
              <thead>
                <tr>
                  <th>Név</th>
                  <th>Azonosító</th>
                  <th>Telefon</th>
                  <th class="text-end">Művelet</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    $$('#peopleList [data-action="edit"]').forEach(btn => btn.addEventListener('click', () => openPersonModal(btn.dataset.id)));
    $$('#peopleList [data-action="export"]').forEach(btn => btn.addEventListener('click', () => exportPerson(btn.dataset.id, currentMonth())));
    $$('#peopleList [data-action="del"]').forEach(btn => btn.addEventListener('click', () => deletePerson(btn.dataset.id)));
  }

  function personModalHtml() {
    return `
      <div class="modal fade" id="personModal" tabindex="-1" aria-hidden="true">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content bg-dark border border-secondary">
            <div class="modal-header">
              <h5 class="modal-title" id="personModalTitle">Ember</h5>
              <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Bezárás"></button>
            </div>
            <div class="modal-body">
              <input type="hidden" id="personId">
              <div class="mb-2">
                <label class="form-label">Név *</label>
                <input class="form-control" id="personName" placeholder="pl. Kovács Péter">
              </div>
              <div class="mb-2">
                <label class="form-label">Azonosító (opcionális)</label>
                <input class="form-control" id="personEmpId" placeholder="pl. 7321">
              </div>
              <div class="mb-2">
                <label class="form-label">Telefon (opcionális)</label>
                <input class="form-control" id="personPhone" placeholder="+36 ...">
              </div>
              <div class="mb-2">
                <label class="form-label">Megjegyzés</label>
                <textarea class="form-control" id="personNote" rows="2" placeholder="Bármi extra..."></textarea>
              </div>
            </div>
            <div class="modal-footer">
              <button class="btn btn-outline-light" data-bs-dismiss="modal">Mégse</button>
              <button class="btn btn-primary" id="btnSavePerson"><i class="bi bi-check2 me-1"></i>Mentés</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function openPersonModal(id = null) {
    const modalEl = $('#personModal');
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    const isEdit = !!id;

    $('#personModalTitle').textContent = isEdit ? 'Ember szerkesztése' : 'Új ember';
    $('#personId').value = id || '';
    $('#personName').value = isEdit ? (db.people.find(p => p.id === id)?.name || '') : '';
    $('#personEmpId').value = isEdit ? (db.people.find(p => p.id === id)?.employeeId || '') : '';
    $('#personPhone').value = isEdit ? (db.people.find(p => p.id === id)?.phone || '') : '';
    $('#personNote').value = isEdit ? (db.people.find(p => p.id === id)?.note || '') : '';

    $('#btnSavePerson').onclick = () => {
      const name = $('#personName').value.trim();
      if (!name) return toast('Hiba', 'A név kötelező.');
      const employeeId = $('#personEmpId').value.trim();
      const phone = $('#personPhone').value.trim();
      const note = $('#personNote').value.trim();

      if (isEdit) {
        const p = db.people.find(x => x.id === id);
        if (!p) return;
        p.name = name; p.employeeId = employeeId; p.phone = phone; p.note = note;
        saveDB(true, 'Ember módosítva.');
      } else {
        db.people.push({ id: uid(), name, employeeId, phone, note, createdAt: new Date().toISOString() });
        saveDB(true, 'Ember hozzáadva.');
      }
      modal.hide();
      renderPeopleList();
    };

    modal.show();
  }

  function deletePerson(id) {
    const p = db.people.find(x => x.id === id);
    if (!p) return;
    if (!confirm(`Biztos törlöd?\\n\\n${p.name}\\n\\nFigyelem: az illető összes elszámolása is törlődni fog!`)) return;

    db.people = db.people.filter(x => x.id !== id);
    db.settlements = db.settlements.filter(s => s.personId !== id);
    db.fuel = db.fuel.filter(f => f.personId !== id);
    db.rentals = db.rentals.filter(r => r.personId !== id);
    saveDB(true, 'Törölve.');
    renderPeopleList();
  }

  // ---- Settlements
  function renderSettlements() {
    const right = `
      <div class="d-flex gap-2">
        <button class="btn btn-primary" id="btnAddSettlement"><i class="bi bi-plus-lg me-1"></i>Új elszámolás</button>
      </div>
    `;
    root.innerHTML = pageHeader('Elszámolások', 'Emberenként rögzíthető: stop (cím), borravaló, büntetés, hiány. A benzin külön menüben van.', right) +
      `
      <div class="row g-3">
        <div class="col-lg-4">
          <div class="card">
            <div class="card-header fw-semibold"><i class="bi bi-funnel-fill me-2"></i>Szűrés</div>
            <div class="card-body">
              <label class="form-label">Ember</label>
              <select class="form-select" id="filterPerson"></select>

              <label class="form-label mt-2">Hónap</label>
              <input type="month" class="form-control" id="filterMonth" value="${currentMonth()}">

              <div class="d-flex gap-2 mt-3">
                <button class="btn btn-outline-light w-100" id="btnClearFilters"><i class="bi bi-x-circle me-1"></i>Összes</button>
                <button class="btn btn-outline-light w-100" id="btnExportPerson"><i class="bi bi-file-earmark-spreadsheet me-1"></i>Export</button>
              </div>
              <div class="d-flex gap-2 mt-2">
                <button class="btn btn-outline-info w-100" id="btnExportBilling"><i class="bi bi-receipt me-1"></i>Számlázás export</button>
              </div>

              <hr class="soft my-3">

              <div class="small-note">
                <div><span class="badge text-bg-warning text-dark me-1">Fontos</span>Az exportból a tankolás kimarad.</div>
                <div class="mt-2">Cím pénz automatikusan: stopok × <span class="code-like">${fmtInt(db.settings.colleagueAddressPayHuf)}</span> HUF.</div>
              </div>
            </div>
          </div>
        </div>

        <div class="col-lg-8">
          <div id="settlementList"></div>
        </div>
      </div>

      ${settlementModalHtml()}
      `;

    $('#btnAddSettlement').addEventListener('click', () => openSettlementModal());
    $('#btnClearFilters').addEventListener('click', () => { $('#filterPerson').value = 'all'; $('#filterMonth').value = ''; renderSettlementList(); });
    $('#filterPerson').addEventListener('change', () => renderSettlementList());
    $('#filterMonth').addEventListener('change', () => renderSettlementList());
    $('#btnExportPerson').addEventListener('click', () => exportPersonFromFilters());
    $('#btnExportBilling').addEventListener('click', () => exportBillingFromFilters());

    populatePeopleSelect($('#filterPerson'), true);
    renderSettlementList();
  }

  function settlementModalHtml() {
    return `
      <div class="modal fade" id="settlementModal" tabindex="-1" aria-hidden="true">
        <div class="modal-dialog modal-lg modal-dialog-centered">
          <div class="modal-content bg-dark border border-secondary">
            <div class="modal-header">
              <h5 class="modal-title" id="settlementModalTitle">Elszámolás</h5>
              <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Bezárás"></button>
            </div>
            <div class="modal-body">
              <input type="hidden" id="settlementId">

              <div class="row g-2">
                <div class="col-md-6">
                  <label class="form-label">Ember *</label>
                  <select class="form-select" id="settlementPerson"></select>
                </div>
                <div class="col-md-6">
                  <label class="form-label">Hónap *</label>
                  <input type="month" class="form-control" id="settlementMonth" value="${currentMonth()}">
                </div>
              </div>

              <div class="row g-2 mt-1">
                <div class="col-md-6">
                  <label class="form-label">Időszak kezdete</label>
                  <input type="date" class="form-control" id="settlementStart">
                </div>
                <div class="col-md-6">
                  <label class="form-label">Időszak vége</label>
                  <input type="date" class="form-control" id="settlementEnd">
                </div>
              </div>

              <hr class="soft my-3">

              <div class="row g-2">
                <div class="col-sm-6 col-lg-3">
                  <label class="form-label">Stopok (címek)</label>
                  <input type="number" class="form-control" id="settlementStops" min="0" step="1" value="0">
                </div>
                <div class="col-sm-6 col-lg-3">
                  <label class="form-label">Borravaló (HUF)</label>
                  <input type="number" class="form-control" id="settlementTips" step="1" value="0">
                </div>
                <div class="col-sm-6 col-lg-3">
                  <label class="form-label">Büntetés (HUF)</label>
                  <input type="number" class="form-control" id="settlementPen" step="1" value="0">
                </div>
                <div class="col-sm-6 col-lg-3">
                  <label class="form-label">Hiány (HUF)</label>
                  <input type="number" class="form-control" id="settlementMissing" step="1" value="0">
                </div>
              </div>

              <div class="row g-2 mt-1">
                <div class="col-sm-6 col-lg-3">
                  <label class="form-label">Autó levonás (HUF)</label>
                  <input type="number" class="form-control" id="settlementCarDed" step="1" value="0">
                </div>
                <div class="col-sm-6 col-lg-3">
                  <label class="form-label">Telefon bérlés (HUF)</label>
                  <input type="number" class="form-control" id="settlementPhoneRent" step="1" value="0">
                </div>
                <div class="col-sm-12 col-lg-6 small-note d-flex align-items-end">
                  <div class="w-100">
                    <span class="badge text-bg-warning text-dark me-1">Lev.</span>
                    Pl. autó kár/bírság vagy telefon díj – ez mind <b>levonás</b> a sofőr kifizetéséből.
                  </div>
                </div>
              </div>


              <div class="mt-2">
                <div class="small-note">Automatikus cím pénz (kifizetés): <span class="code-like" id="autoAddressPay">0</span></div>
                <div class="small-note">Kifizetendő (cím pénz − büntetés − hiány − autó levonás − telefon bérlés) — borravaló a futáré: <span class="code-like" id="autoPayout">0</span></div>
              </div>

              <div class="mt-3">
                <label class="form-label">Megjegyzés</label>
                <textarea class="form-control" id="settlementNote" rows="2" placeholder="pl. extra levonás oka, megállapodás..."></textarea>
              </div>

              <div class="alert alert-info mt-3 mb-0">
                <i class="bi bi-info-circle me-1"></i>
                A tankolást külön menüben rögzítsd, az <b>nem</b> kerül bele a kollégának küldött elszámolás exportba.
              </div>
            </div>
            <div class="modal-footer">
              <button class="btn btn-outline-light" data-bs-dismiss="modal">Mégse</button>
              <button class="btn btn-primary" id="btnSaveSettlement"><i class="bi bi-check2 me-1"></i>Mentés</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function openSettlementModal(id = null, prefillPersonId = null) {
    if (!db.people.length) {
      toast('Nincs ember', 'Előbb vegyél fel embert az „Emberek” menüben.');
      location.hash = '#people';
      return;
    }

    const modalEl = $('#settlementModal');
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    const isEdit = !!id;

    populatePeopleSelect($('#settlementPerson'), false);

    $('#settlementModalTitle').textContent = isEdit ? 'Elszámolás szerkesztése' : 'Új elszámolás';
    $('#settlementId').value = id || '';

    const monthDefault = currentMonth();
    const s = isEdit ? db.settlements.find(x => x.id === id) : null;
    const monthKey = s?.monthKey || monthDefault;

    $('#settlementPerson').value = s?.personId || prefillPersonId || db.people[0].id;
    $('#settlementMonth').value = monthKey;

    const rng = monthToRange(monthKey);
    $('#settlementStart').value = s?.periodStart || rng.start;
    $('#settlementEnd').value = s?.periodEnd || rng.end;

    $('#settlementStops').value = s?.stops ?? 0;
    $('#settlementTips').value = s?.tipsHuf ?? 0;
    $('#settlementPen').value = s?.penaltiesHuf ?? 0;
    $('#settlementMissing').value = s?.missingCashHuf ?? 0;
        $('#settlementCarDed').value = s?.carDeductionHuf ?? 0;
    $('#settlementPhoneRent').value = s?.phoneRentalHuf ?? 0;
$('#settlementNote').value = s?.note ?? '';

    const recalcAuto = () => {
      const stops = parseNum($('#settlementStops').value);
      const addressPay = stops * parseNum(db.settings.colleagueAddressPayHuf);
      const payout = addressPay - parseNum($('#settlementPen').value) - parseNum($('#settlementMissing').value) - parseNum($('#settlementCarDed').value) - parseNum($('#settlementPhoneRent').value);
      $('#autoAddressPay').textContent = fmtHuf(addressPay);
      $('#autoPayout').textContent = fmtHuf(payout);
    };

    ['settlementStops', 'settlementTips', 'settlementPen', 'settlementMissing', 'settlementCarDed', 'settlementPhoneRent'].forEach(id2 => {
      $('#' + id2).addEventListener('input', recalcAuto, { once: true }); // attach once now, then again below
    });
    // attach normal listeners (remove duplicates by cloning)
    ['settlementStops', 'settlementTips', 'settlementPen', 'settlementMissing', 'settlementCarDed', 'settlementPhoneRent'].forEach(id2 => {
      const el = $('#' + id2);
      const clone = el.cloneNode(true);
      el.parentNode.replaceChild(clone, el);
      clone.addEventListener('input', recalcAuto);
    });

    $('#settlementMonth').addEventListener('change', () => {
      const mk = $('#settlementMonth').value;
      const { start, end } = monthToRange(mk);
      $('#settlementStart').value = start;
      $('#settlementEnd').value = end;
    });

    $('#btnSaveSettlement').onclick = () => {
      const personId = $('#settlementPerson').value;
      const monthKey2 = $('#settlementMonth').value;
      if (!personId) return toast('Hiba', 'Válassz embert.');
      if (!monthKey2) return toast('Hiba', 'A hónap kötelező.');

      const periodStart = $('#settlementStart').value || monthToRange(monthKey2).start;
      const periodEnd = $('#settlementEnd').value || monthToRange(monthKey2).end;

      const item = {
        id: isEdit ? id : uid(),
        personId,
        monthKey: monthKey2,
        periodStart,
        periodEnd,
        stops: clamp(parseNum($('#settlementStops').value), 0, 1_000_000),
        tipsHuf: parseNum($('#settlementTips').value),
        penaltiesHuf: parseNum($('#settlementPen').value),
        missingCashHuf: parseNum($('#settlementMissing').value),
                carDeductionHuf: parseNum($('#settlementCarDed').value),
        phoneRentalHuf: parseNum($('#settlementPhoneRent').value),
note: ($('#settlementNote').value || '').trim(),
        updatedAt: new Date().toISOString()
      };

      if (isEdit) {
        const idx = db.settlements.findIndex(x => x.id === id);
        if (idx >= 0) db.settlements[idx] = item;
        saveDB(true, 'Elszámolás módosítva.');
      } else {
        db.settlements.push(item);
        saveDB(true, 'Elszámolás hozzáadva.');
      }

      modal.hide();
      renderSettlementList();
    };

    recalcAuto();
    modal.show();
  }

  function renderSettlementList() {
    const personFilter = $('#filterPerson')?.value || 'all';
    const monthFilter = $('#filterMonth')?.value || '';

    const filtered = db.settlements
      .filter(s => personFilter === 'all' ? true : s.personId === personFilter)
      .filter(s => monthFilter ? (s.monthKey === monthFilter) : true)
      .sort((a,b) => (b.monthKey || '').localeCompare(a.monthKey || '') || (b.updatedAt || '').localeCompare(a.updatedAt || ''));

    if (!filtered.length) {
      $('#settlementList').innerHTML = emptyState('Nincs találat', 'Rögzíts új elszámolást vagy állítsd át a szűrőket.', `
        <button class="btn btn-primary" id="btnEmptyAdd"><i class="bi bi-plus-lg me-1"></i>Új elszámolás</button>
      `);
      $('#btnEmptyAdd').addEventListener('click', () => openSettlementModal());
      return;
    }

    const rows = filtered.map(s => {
      const p = db.people.find(x => x.id === s.personId);
      const name = p?.name || 'Ismeretlen';
      const addressPay = parseNum(s.stops) * parseNum(db.settings.colleagueAddressPayHuf);
      const payout = addressPay - parseNum(s.penaltiesHuf) - parseNum(s.missingCashHuf) - parseNum(s.carDeductionHuf || 0) - parseNum(s.phoneRentalHuf || 0);

      return `
        <tr>
          <td>
            <div class="fw-semibold">${escapeHtml(name)}</div>
            <div class="small text-white-50">${escapeHtml(s.monthKey || '')} • ${fmtDate(s.periodStart)}–${fmtDate(s.periodEnd)}</div>
          </td>
          <td class="text-end">${fmtInt(s.stops)}</td>
          <td class="text-end">${fmtHuf(addressPay)}</td>
          <td class="text-end">${fmtHuf(s.tipsHuf)}</td>
          <td class="text-end">− ${fmtHuf(s.penaltiesHuf)}</td>
          <td class="text-end">− ${fmtHuf(s.missingCashHuf)}</td>
          <td class="text-end">− ${fmtHuf(s.carDeductionHuf || 0)}</td>
          <td class="text-end">− ${fmtHuf(s.phoneRentalHuf || 0)}</td>
          <td class="text-end fw-semibold">${fmtHuf(payout)}</td>
          <td class="text-end">
            <div class="btn-group btn-group-sm">
              <button class="btn btn-outline-light" data-action="edit" data-id="${s.id}"><i class="bi bi-pencil"></i></button>
              <button class="btn btn-outline-danger" data-action="del" data-id="${s.id}"><i class="bi bi-trash"></i></button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    $('#settlementList').innerHTML = `
      <div class="card">
        <div class="card-header fw-semibold d-flex align-items-center justify-content-between">
          <span><i class="bi bi-receipt-cutoff me-2"></i>Lista</span>
          <div class="small text-white-50">${filtered.length} tétel</div>
        </div>
        <div class="card-body p-0">
          <div class="table-responsive">
            <table class="table table-sm mb-0">
              <thead>
                <tr>
                  <th>Ember / időszak</th>
                  <th class="text-end">Stop</th>
                  <th class="text-end">Cím pénz</th>
                  <th class="text-end">Borravaló</th>
                  <th class="text-end">Büntetés</th>
                  <th class="text-end">Hiány</th>
                  <th class="text-end">Autó lev.</th>
                  <th class="text-end">Telefon</th>
                  <th class="text-end">Kifizetendő</th>
                  <th class="text-end">Műv.</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    $$('#settlementList [data-action="edit"]').forEach(btn => btn.addEventListener('click', () => openSettlementModal(btn.dataset.id)));
    $$('#settlementList [data-action="del"]').forEach(btn => btn.addEventListener('click', () => deleteSettlement(btn.dataset.id)));
  }

  function deleteSettlement(id) {
    const s = db.settlements.find(x => x.id === id);
    if (!s) return;
    if (!confirm('Biztos törlöd ezt az elszámolást?')) return;
    db.settlements = db.settlements.filter(x => x.id !== id);
    saveDB(true, 'Elszámolás törölve.');
    renderSettlementList();
  }

  function exportPersonFromFilters() {
    const personId = $('#filterPerson').value;
    const month = $('#filterMonth').value || '';

    if (personId === 'all') {
      toast('Válassz embert', 'Exporthoz előbb válassz egy konkrét embert a szűrőben.');
      return;
    }
    if (!month) {
      toast('Hónap kell', 'Emberi exporthoz válaszd ki a hónapot is (pl. 2026-02).');
      return;
    }
    exportPerson(personId, month);
  }

  function exportBillingFromFilters() {
    const month = $('#filterMonth')?.value || currentMonth();
    exportBillingSummary(month);
  }

  function exportBillingSummary(monthKey) {
    const { start, end } = monthToRange(monthKey);
    const monthSett = db.settlements.filter(s => (s.monthKey === monthKey) || (s.periodStart && s.periodEnd && rangesOverlap(s.periodStart, s.periodEnd, start, end)));

    if (!monthSett.length) {
      toast('Nincs adat', 'Ehhez a hónaphoz nincs elszámolás.');
      return;
    }

    const map = new Map();

    monthSett.forEach(s => {
      const p = db.people.find(x => x.id === s.personId);
      const name = p?.name || 'Ismeretlen';
      const emp = p?.employeeId || '';
      const fin = calcSettlementFinance(s);

      const key = s.personId || name;
      const cur = map.get(key) || { name, emp, stops: 0, invoice: 0, neg: 0 };
      cur.stops += fin.stops;
      cur.invoice += fin.positivePayout;
      cur.neg += fin.negativeBalance;
      map.set(key, cur);
    });

    const rows = [...map.values()]
      .sort((a,b) => b.stops - a.stops)
      .map(r => [r.name, r.emp, r.stops, r.invoice, r.neg]);

    const totalStops = rows.reduce((a,r)=>a+parseNum(r[2]),0);
    const totalInvoice = rows.reduce((a,r)=>a+parseNum(r[3]),0);
    const totalNeg = rows.reduce((a,r)=>a+parseNum(r[4]),0);

    const header = ['Név', 'Azonosító', 'Stop', 'Számla összege (HUF)', 'Negatív egyenleg (HUF)'];
    const aoa = [
      ['Hónap', monthKey],
      ['Időszak', `${start} – ${end}`],
      ['Készült', new Date().toLocaleString('hu-HU')],
      [],
      header,
      ...rows,
      [],
      ['Összesen', '', totalStops, totalInvoice, totalNeg]
    ];

    exportXlsx(aoa, `Szamlazas_${monthKey}.xlsx`, 'Számlázás');
    toast('Export', 'Számlázás összesítő elkészült (Excel).');
  }


  function renderCars() {
    const tools = `
      <div class="d-flex flex-wrap align-items-center gap-2 justify-content-md-end">
        <input type="month" class="form-control" id="rentalsMonth" value="${currentMonth()}" style="max-width:180px">
        <button class="btn btn-outline-light" id="btnExportRentals"><i class="bi bi-file-earmark-spreadsheet me-1"></i>Bérlések export</button>
        <button class="btn btn-outline-light" id="btnAddCar"><i class="bi bi-plus-lg me-1"></i>Új autó</button>
        <button class="btn btn-primary" id="btnAddRental"><i class="bi bi-calendar-plus me-1"></i>Új bérlés</button>
      </div>
    `;

    root.innerHTML = pageHeader('Autók & bérlések', 'Autók törzsadatai és a bérleti időszakok kezelése.', tools) +
      `
      <div class="row g-3">
        <div class="col-12 col-xl-5">
          <div id="carList"></div>
        </div>
        <div class="col-12 col-xl-7">
          <div id="rentalList"></div>
        </div>
      </div>

      ${carModalHtml()}
      ${rentalModalHtml()}
    `;

    renderCarList();
    renderRentalList();

    $('#btnAddCar')?.addEventListener('click', () => openCarModal());
    $('#btnAddRental')?.addEventListener('click', () => openRentalModal());
    $('#btnExportRentals')?.addEventListener('click', () => {
      const monthKey = $('#rentalsMonth')?.value || currentMonth();
      exportRentals(monthKey);
    });
  }

  function carModalHtml() {
    return `
      <div class="modal fade" id="carModal" tabindex="-1" aria-hidden="true">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content bg-dark border border-secondary">
            <div class="modal-header">
              <h5 class="modal-title" id="carModalTitle">Autó</h5>
              <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Bezárás"></button>
            </div>
            <div class="modal-body">
              <input type="hidden" id="carId">
              <div class="mb-2">
                <label class="form-label">Rendszám *</label>
                <input class="form-control" id="carPlate" placeholder="ABC-123">
              </div>
              <div class="mb-2">
                <label class="form-label">Típus/megnevezés</label>
                <input class="form-control" id="carModel" placeholder="pl. Ford Transit">
              </div>
              <div class="mb-2">
                <label class="form-label">Megjegyzés</label>
                <textarea class="form-control" id="carNote" rows="2"></textarea>
              </div>
            </div>
            <div class="modal-footer">
              <button class="btn btn-outline-light" data-bs-dismiss="modal">Mégse</button>
              <button class="btn btn-primary" id="btnSaveCar"><i class="bi bi-check2 me-1"></i>Mentés</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function openCarModal(id = null) {
    const modal = bootstrap.Modal.getOrCreateInstance($('#carModal'));
    const isEdit = !!id;
    $('#carModalTitle').textContent = isEdit ? 'Autó szerkesztése' : 'Új autó';

    const c = isEdit ? db.cars.find(x => x.id === id) : null;
    $('#carId').value = id || '';
    $('#carPlate').value = c?.plate || '';
    $('#carModel').value = c?.model || '';
    $('#carNote').value = c?.note || '';

    $('#btnSaveCar').onclick = () => {
      const plate = $('#carPlate').value.trim();
      if (!plate) return toast('Hiba', 'A rendszám kötelező.');
      const model = $('#carModel').value.trim();
      const note = $('#carNote').value.trim();

      if (isEdit) {
        const car = db.cars.find(x => x.id === id);
        if (!car) return;
        car.plate = plate; car.model = model; car.note = note;
        saveDB(true, 'Autó módosítva.');
      } else {
        db.cars.push({ id: uid(), plate, model, note, createdAt: new Date().toISOString() });
        saveDB(true, 'Autó hozzáadva.');
      }
      modal.hide();
      renderCarList();
    };

    modal.show();
  }

  function renderCarList() {
    if (!db.cars.length) {
      $('#carList').innerHTML = emptyState('Nincs autó', 'Vedd fel az autókat (rendszám).', `
        <button class="btn btn-primary" id="btnFirstCar"><i class="bi bi-plus-lg me-1"></i>Autó felvétele</button>
      `);
      $('#btnFirstCar')?.addEventListener('click', () => openCarModal());
      return;
    }

    const rows = [...db.cars].sort((a,b) => a.plate.localeCompare(b.plate)).map(c => `
      <tr>
        <td class="fw-semibold">${escapeHtml(c.plate)}</td>
        <td>${escapeHtml(c.model || '')}</td>
        <td class="text-end">
          <div class="btn-group btn-group-sm">
            <button class="btn btn-outline-light" data-action="edit" data-id="${c.id}"><i class="bi bi-pencil"></i></button>
            <button class="btn btn-outline-danger" data-action="del" data-id="${c.id}"><i class="bi bi-trash"></i></button>
          </div>
        </td>
      </tr>
    `).join('');

    $('#carList').innerHTML = `
      <div class="card">
        <div class="card-header fw-semibold d-flex align-items-center justify-content-between">
          <span><i class="bi bi-car-front-fill me-2"></i>Autók</span>
          <div class="small text-white-50">${db.cars.length} db</div>
        </div>
        <div class="card-body p-0">
          <div class="table-responsive">
            <table class="table table-sm mb-0">
              <thead><tr><th>Rendszám</th><th>Típus</th><th class="text-end">Műv.</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    $$('#carList [data-action="edit"]').forEach(btn => btn.addEventListener('click', () => openCarModal(btn.dataset.id)));
    $$('#carList [data-action="del"]').forEach(btn => btn.addEventListener('click', () => deleteCar(btn.dataset.id)));
  }

  function deleteCar(id) {
    const c = db.cars.find(x => x.id === id);
    if (!c) return;
    if (!confirm(`Biztos törlöd ezt az autót?\\n\\n${c.plate}\\n\\nA kapcsolódó bérlések/tankolások is törlődnek!`)) return;

    db.cars = db.cars.filter(x => x.id !== id);
    db.rentals = db.rentals.filter(r => r.carId !== id);
    db.fuel = db.fuel.filter(f => f.carId !== id);
    saveDB(true, 'Autó törölve.');
    renderCarList();
    renderRentalList();
  }

  function rentalModalHtml() {
    return `
      <div class="modal fade" id="rentalModal" tabindex="-1" aria-hidden="true">
        <div class="modal-dialog modal-dialog-centered modal-lg">
          <div class="modal-content bg-dark border border-secondary">
            <div class="modal-header">
              <h5 class="modal-title" id="rentalModalTitle">Bérleti időszak</h5>
              <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Bezárás"></button>
            </div>
            <div class="modal-body">
              <input type="hidden" id="rentalId">

              <div class="row g-2">
                <div class="col-md-6">
                  <label class="form-label">Autó *</label>
                  <select class="form-select" id="rentalCar"></select>
                </div>
                <div class="col-md-6">
                  <label class="form-label">Sofőr (opcionális)</label>
                  <select class="form-select" id="rentalPerson"></select>
                </div>
              </div>

              <div class="row g-2 mt-1">
                <div class="col-md-6">
                  <label class="form-label">Kezdő nap *</label>
                  <input type="date" class="form-control" id="rentalStart">
                </div>
                <div class="col-md-6">
                  <label class="form-label">Záró nap *</label>
                  <input type="date" class="form-control" id="rentalEnd">
                </div>
              </div>

              <div class="d-flex align-items-center justify-content-between mt-2">
                <div class="small-note">Napok száma: <span class="code-like" id="rentalDays">0</span></div>
                <button class="btn btn-outline-light btn-sm" id="btnOneDay"><i class="bi bi-1-square me-1"></i>1 nap</button>
              </div>

              <div class="mt-3">
                <label class="form-label">Megjegyzés</label>
                <textarea class="form-control" id="rentalNote" rows="2"></textarea>
              </div>

              <div class="alert alert-secondary mt-3 mb-0">
                <i class="bi bi-currency-euro me-1"></i>
                Bérleti díj: <b>${fmtEur(db.settings.carDailyEur)}</b> / nap (árfolyam a Profit fülön állítható).
              </div>
            </div>
            <div class="modal-footer">
              <button class="btn btn-outline-light" data-bs-dismiss="modal">Mégse</button>
              <button class="btn btn-primary" id="btnSaveRental"><i class="bi bi-check2 me-1"></i>Mentés</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function openRentalModal(id = null) {
    if (!db.cars.length) {
      toast('Nincs autó', 'Előbb vegyél fel autót.');
      return;
    }

    const modal = bootstrap.Modal.getOrCreateInstance($('#rentalModal'));
    const isEdit = !!id;
    $('#rentalModalTitle').textContent = isEdit ? 'Bérlés szerkesztése' : 'Új bérleti időszak';

    populateCarsSelect($('#rentalCar'));
    populatePeopleSelect($('#rentalPerson'), true, true); // include "Nincs"

    const r = isEdit ? db.rentals.find(x => x.id === id) : null;
    $('#rentalId').value = id || '';
    $('#rentalCar').value = r?.carId || db.cars[0].id;
    $('#rentalPerson').value = r?.personId || 'none';

    const today = isoDate(new Date());
    $('#rentalStart').value = r?.startDate || today;
    $('#rentalEnd').value = r?.endDate || today;
    $('#rentalNote').value = r?.note || '';

    const recalc = () => {
      const d = daysInclusive($('#rentalStart').value, $('#rentalEnd').value);
      $('#rentalDays').textContent = String(d);
    };
    // prevent duplicate listener: clone
    ['rentalStart','rentalEnd'].forEach(id2 => {
      const el = $('#' + id2);
      const clone = el.cloneNode(true);
      el.parentNode.replaceChild(clone, el);
      clone.addEventListener('change', recalc);
    });
    $('#btnOneDay').onclick = () => { $('#rentalEnd').value = $('#rentalStart').value; recalc(); };

    $('#btnSaveRental').onclick = () => {
      const carId = $('#rentalCar').value;
      const personId = $('#rentalPerson').value === 'none' ? null : $('#rentalPerson').value;
      const startDate = $('#rentalStart').value;
      const endDate = $('#rentalEnd').value;
      if (!carId || !startDate || !endDate) return toast('Hiba', 'Autó + dátumok kötelezők.');
      const d = daysInclusive(startDate, endDate);
      if (d <= 0) return toast('Hiba', 'A záró nap nem lehet korábbi, mint a kezdő.');

      const item = {
        id: isEdit ? id : uid(),
        carId, personId,
        startDate, endDate,
        note: ($('#rentalNote').value || '').trim(),
        updatedAt: new Date().toISOString()
      };

      if (isEdit) {
        const idx = db.rentals.findIndex(x => x.id === id);
        if (idx >= 0) db.rentals[idx] = item;
        saveDB(true, 'Bérlés módosítva.');
      } else {
        db.rentals.push(item);
        saveDB(true, 'Bérlés hozzáadva.');
      }

      modal.hide();
      renderRentalList();
    };

    recalc();
    modal.show();
  }

  function renderRentalList() {
    if (!db.rentals.length) {
      $('#rentalList').innerHTML = emptyState('Nincs bérleti időszak', 'Rögzítsd mikor van nálatok az autó (napra).', `
        <button class="btn btn-primary" id="btnFirstRental"><i class="bi bi-calendar-plus me-1"></i>Bérlés felvétele</button>
      `);
      $('#btnFirstRental')?.addEventListener('click', () => openRentalModal());
      return;
    }

    const rows = [...db.rentals]
      .sort((a,b) => (b.startDate || '').localeCompare(a.startDate || ''))
      .map(r => {
        const car = db.cars.find(c => c.id === r.carId);
        const person = r.personId ? db.people.find(p => p.id === r.personId) : null;
        const days = daysInclusive(r.startDate, r.endDate);
        const costEur = days * parseNum(db.settings.carDailyEur);
        const costHuf = costEur * parseNum(db.settings.eurHufRate);

        return `
          <tr>
            <td class="fw-semibold">${escapeHtml(car?.plate || 'Ismeretlen')}</td>
            <td>${escapeHtml(person?.name || '—')}</td>
            <td>${fmtDate(r.startDate)}–${fmtDate(r.endDate)}</td>
            <td class="text-end">${days}</td>
            <td class="text-end">${fmtEur(costEur)}</td>
            <td class="text-end">${fmtHuf(costHuf)}</td>
            <td class="text-end">
              <div class="btn-group btn-group-sm">
                <button class="btn btn-outline-light" data-action="edit" data-id="${r.id}"><i class="bi bi-pencil"></i></button>
                <button class="btn btn-outline-danger" data-action="del" data-id="${r.id}"><i class="bi bi-trash"></i></button>
              </div>
            </td>
          </tr>
        `;
      }).join('');

    $('#rentalList').innerHTML = `
      <div class="card">
        <div class="card-header fw-semibold d-flex align-items-center justify-content-between">
          <span><i class="bi bi-calendar-range-fill me-2"></i>Bérlések</span>
          <div class="small text-white-50">${db.rentals.length} tétel</div>
        </div>
        <div class="card-body p-0">
          <div class="table-responsive">
            <table class="table table-sm mb-0">
              <thead>
                <tr>
                  <th>Autó</th>
                  <th>Sofőr</th>
                  <th>Időszak</th>
                  <th class="text-end">Nap</th>
                  <th class="text-end">Költség (EUR)</th>
                  <th class="text-end">Költség (HUF)</th>
                  <th class="text-end">Műv.</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    $$('#rentalList [data-action="edit"]').forEach(btn => btn.addEventListener('click', () => openRentalModal(btn.dataset.id)));
    $$('#rentalList [data-action="del"]').forEach(btn => btn.addEventListener('click', () => deleteRental(btn.dataset.id)));
  }

  function deleteRental(id) {
    if (!confirm('Biztos törlöd ezt a bérlést?')) return;
    db.rentals = db.rentals.filter(x => x.id !== id);
    saveDB(true, 'Bérlés törölve.');
    renderRentalList();
  }

  // ---- Fuel
  function renderFuel() {
    const right = `<button class="btn btn-primary" id="btnAddFuel"><i class="bi bi-plus-lg me-1"></i>Új tankolás</button>`;
    root.innerHTML = pageHeader('Tankolások', 'Céges tétel. Ez NEM kerül bele az emberek exportjába.', right) +
      `
      <div class="row g-3">
        <div class="col-lg-4">
          <div class="card">
            <div class="card-header fw-semibold"><i class="bi bi-funnel-fill me-2"></i>Szűrés</div>
            <div class="card-body">
              <label class="form-label">Hónap</label>
              <input type="month" class="form-control" id="fuelMonth" value="${currentMonth()}">
              <label class="form-label mt-2">Autó (opcionális)</label>
              <select class="form-select" id="fuelCarFilter"></select>
              <label class="form-label mt-2">Sofőr (opcionális)</label>
              <select class="form-select" id="fuelPersonFilter"></select>

              <div class="d-flex gap-2 mt-3">
                <button class="btn btn-outline-light w-100" id="btnFuelClear"><i class="bi bi-x-circle me-1"></i>Összes</button>
                <button class="btn btn-outline-light w-100" id="btnFuelExport"><i class="bi bi-file-earmark-spreadsheet me-1"></i>Export</button>
              </div>

              <hr class="soft my-3">
              <div class="small-note">
                A Profit fül a szűrt hónap alapján számol.
              </div>
            </div>
          </div>
        </div>
        <div class="col-lg-8">
          <div id="fuelList"></div>
        </div>
      </div>

      ${fuelModalHtml()}
      `;

    $('#btnAddFuel').addEventListener('click', () => openFuelModal());
    $('#btnFuelClear').addEventListener('click', () => { $('#fuelMonth').value=''; $('#fuelCarFilter').value='all'; $('#fuelPersonFilter').value='all'; renderFuelList();});
    $('#fuelMonth').addEventListener('change', renderFuelList);
    $('#fuelCarFilter').addEventListener('change', renderFuelList);
    $('#fuelPersonFilter').addEventListener('change', renderFuelList);
    $('#btnFuelExport').addEventListener('click', exportFuelFromFilters);

    populateCarsSelect($('#fuelCarFilter'), true);
    populatePeopleSelect($('#fuelPersonFilter'), true);
    renderFuelList();
  }

  function fuelModalHtml() {
    return `
      <div class="modal fade" id="fuelModal" tabindex="-1" aria-hidden="true">
        <div class="modal-dialog modal-dialog-centered modal-lg">
          <div class="modal-content bg-dark border border-secondary">
            <div class="modal-header">
              <h5 class="modal-title" id="fuelModalTitle">Tankolás</h5>
              <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Bezárás"></button>
            </div>
            <div class="modal-body">
              <input type="hidden" id="fuelId">

              <div class="row g-2">
                <div class="col-md-4">
                  <label class="form-label">Dátum *</label>
                  <input type="date" class="form-control" id="fuelDate">
                </div>
                <div class="col-md-4">
                  <label class="form-label">Összeg (HUF) *</label>
                  <input type="number" class="form-control" id="fuelAmount" step="1" value="0">
                </div>
                <div class="col-md-4">
                  <label class="form-label">Liter (opcionális)</label>
                  <input type="number" class="form-control" id="fuelLiters" step="0.01" value="">
                </div>
              </div>

              <div class="row g-2 mt-1">
                <div class="col-md-6">
                  <label class="form-label">Autó (opcionális)</label>
                  <select class="form-select" id="fuelCar"></select>
                </div>
                <div class="col-md-6">
                  <label class="form-label">Sofőr (opcionális)</label>
                  <select class="form-select" id="fuelPerson"></select>
                </div>
              </div>

              <div class="mt-3">
                <label class="form-label">Megjegyzés</label>
                <textarea class="form-control" id="fuelNote" rows="2"></textarea>
              </div>

              <div class="alert alert-info mt-3 mb-0">
                <i class="bi bi-info-circle me-1"></i>
                Tankolás csak a céges profithoz számít, a sofőr exportból kimarad.
              </div>
            </div>
            <div class="modal-footer">
              <button class="btn btn-outline-light" data-bs-dismiss="modal">Mégse</button>
              <button class="btn btn-primary" id="btnSaveFuel"><i class="bi bi-check2 me-1"></i>Mentés</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function openFuelModal(id = null) {
    const modal = bootstrap.Modal.getOrCreateInstance($('#fuelModal'));
    const isEdit = !!id;
    $('#fuelModalTitle').textContent = isEdit ? 'Tankolás szerkesztése' : 'Új tankolás';

    populateCarsSelect($('#fuelCar'), true, true);
    populatePeopleSelect($('#fuelPerson'), true, true);

    const f = isEdit ? db.fuel.find(x => x.id === id) : null;
    $('#fuelId').value = id || '';
    $('#fuelDate').value = f?.date || isoDate(new Date());
    $('#fuelAmount').value = f?.amountHuf ?? 0;
    $('#fuelLiters').value = (f?.liters ?? '') === 0 ? 0 : (f?.liters ?? '');
    $('#fuelCar').value = f?.carId || 'none';
    $('#fuelPerson').value = f?.personId || 'none';
    $('#fuelNote').value = f?.note || '';

    $('#btnSaveFuel').onclick = () => {
      const date = $('#fuelDate').value;
      const amountHuf = parseNum($('#fuelAmount').value);
      if (!date) return toast('Hiba', 'A dátum kötelező.');
      if (!amountHuf) return toast('Hiba', 'Az összeg kötelező.');

      const item = {
        id: isEdit ? id : uid(),
        date,
        amountHuf,
        liters: $('#fuelLiters').value === '' ? null : parseNum($('#fuelLiters').value),
        carId: $('#fuelCar').value === 'none' ? null : $('#fuelCar').value,
        personId: $('#fuelPerson').value === 'none' ? null : $('#fuelPerson').value,
        note: ($('#fuelNote').value || '').trim(),
        updatedAt: new Date().toISOString()
      };

      if (isEdit) {
        const idx = db.fuel.findIndex(x => x.id === id);
        if (idx >= 0) db.fuel[idx] = item;
        saveDB(true, 'Tankolás módosítva.');
      } else {
        db.fuel.push(item);
        saveDB(true, 'Tankolás hozzáadva.');
      }

      modal.hide();
      renderFuelList();
    };

    modal.show();
  }

  function renderFuelList() {
    const month = $('#fuelMonth')?.value || '';
    const carId = $('#fuelCarFilter')?.value || 'all';
    const personId = $('#fuelPersonFilter')?.value || 'all';

    let items = db.fuel.slice();

    if (month) {
      const { start, end } = monthToRange(month);
      items = items.filter(f => withinRange(f.date, start, end));
    }
    if (carId !== 'all') items = items.filter(f => f.carId === carId);
    if (personId !== 'all') items = items.filter(f => f.personId === personId);

    items.sort((a,b) => (b.date || '').localeCompare(a.date || ''));

    if (!items.length) {
      $('#fuelList').innerHTML = emptyState('Nincs tankolás', 'Adj hozzá tankolást vagy állítsd át a szűrőket.', `
        <button class="btn btn-primary" id="btnFuelEmptyAdd"><i class="bi bi-plus-lg me-1"></i>Új tankolás</button>
      `);
      $('#btnFuelEmptyAdd')?.addEventListener('click', () => openFuelModal());
      return;
    }

    const total = items.reduce((a,f) => a + parseNum(f.amountHuf), 0);

    const rows = items.map(f => {
      const car = f.carId ? db.cars.find(c => c.id === f.carId) : null;
      const p = f.personId ? db.people.find(x => x.id === f.personId) : null;
      return `
        <tr>
          <td>${fmtDate(f.date)}</td>
          <td class="text-end fw-semibold">${fmtHuf(f.amountHuf)}</td>
          <td class="text-end">${f.liters == null ? '—' : fmtInt(f.liters)}</td>
          <td>${escapeHtml(car?.plate || '—')}</td>
          <td>${escapeHtml(p?.name || '—')}</td>
          <td class="text-end">
            <div class="btn-group btn-group-sm">
              <button class="btn btn-outline-light" data-action="edit" data-id="${f.id}"><i class="bi bi-pencil"></i></button>
              <button class="btn btn-outline-danger" data-action="del" data-id="${f.id}"><i class="bi bi-trash"></i></button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    $('#fuelList').innerHTML = `
      <div class="card">
        <div class="card-header fw-semibold d-flex align-items-center justify-content-between">
          <span><i class="bi bi-fuel-pump-fill me-2"></i>Lista</span>
          <span class="badge text-bg-secondary">Összesen: ${fmtHuf(total)}</span>
        </div>
        <div class="card-body p-0">
          <div class="table-responsive">
            <table class="table table-sm mb-0">
              <thead>
                <tr>
                  <th>Dátum</th>
                  <th class="text-end">Összeg</th>
                  <th class="text-end">Liter</th>
                  <th>Autó</th>
                  <th>Sofőr</th>
                  <th class="text-end">Műv.</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    $$('#fuelList [data-action="edit"]').forEach(btn => btn.addEventListener('click', () => openFuelModal(btn.dataset.id)));
    $$('#fuelList [data-action="del"]').forEach(btn => btn.addEventListener('click', () => deleteFuel(btn.dataset.id)));
  }

  function deleteFuel(id) {
    if (!confirm('Biztos törlöd ezt a tankolást?')) return;
    db.fuel = db.fuel.filter(x => x.id !== id);
    saveDB(true, 'Tankolás törölve.');
    renderFuelList();
  }

  function exportFuelFromFilters() {
    const month = $('#fuelMonth').value || currentMonth();
    const { start, end } = monthToRange(month);
    const items = db.fuel.filter(f => withinRange(f.date, start, end)).sort((a,b) => a.date.localeCompare(b.date));

    const wsData = [
      ['Időszak', `${start} – ${end}`],
      [],
      ['Dátum', 'Összeg (HUF)', 'Liter', 'Autó', 'Sofőr', 'Megjegyzés'],
      ...items.map(f => {
        const car = f.carId ? db.cars.find(c => c.id === f.carId) : null;
        const p = f.personId ? db.people.find(x => x.id === f.personId) : null;
        return [f.date, parseNum(f.amountHuf), f.liters ?? '', car?.plate || '', p?.name || '', f.note || ''];
      }),
      [],
      ['Összesen', items.reduce((a,f)=>a+parseNum(f.amountHuf),0)]
    ];

    exportXlsx(wsData, `Tankolasok_${month}.xlsx`, 'Tankolás');
  }

  // ---- Import (Excel)
  function renderImport() {
    root.innerHTML = pageHeader('Import (Excel)', 'A csatolt példához hasonló DSP/elszámolás exportot tud beolvasni (Billing Stops, Missing Cash, Billing Malus, Billing Tips).') +
      `
      <div class="row g-3">
        <div class="col-lg-7">
          <div class="card">
            <div class="card-header fw-semibold"><i class="bi bi-file-earmark-spreadsheet me-2"></i>Excel beolvasás</div>
            <div class="card-body">
              <p class="small-note mb-3">
                Válaszd ki az Excel fájlt. Az import:
                <ul class="small-note mb-3">
                  <li>keresi a neveket a sheet-ekben,</li>
                  <li>összerak egy havi elszámolást emberenként (stop, tips, malus, missing cash),</li>
                  <li>ha az ember még nincs felvéve, automatikusan létrehozza.</li>
                </ul>
                Az import után ellenőrizd az adatokat az <a href="#settlements">Elszámolások</a> fülön.
              </p>

              <label class="btn btn-primary">
                <i class="bi bi-upload me-1"></i>Excel kiválasztása
                <input type="file" id="inputExcel" accept=".xlsx,.xls" hidden>
              </label>

              <div class="mt-3" id="importLog"></div>

              <hr class="soft my-3">
              <div class="small-note">
                <b>Várt sheet nevek</b> (a példában): Billing Stops, Missing Cash Brutto, Billing Malus, Billing Tips brutto no VAT.<br>
                Ha eltér a fájl, attól még működhet – megpróbáljuk okosan megtalálni a megfelelő oszlopokat.
              </div>
            </div>
          </div>
        </div>

        <div class="col-lg-5">
          <div class="card">
            <div class="card-header fw-semibold"><i class="bi bi-shield-lock-fill me-2"></i>Adatvédelem</div>
            <div class="card-body">
              <p class="small-note mb-2">
                Az Excel feldolgozása a böngésződben történik – nem küldünk adatot szerverre.
              </p>
              <p class="small-note mb-0">
                Tipp: import előtt érdemes egy <b>JSON mentést</b> csinálni a jobb felső Mentés gombbal.
              </p>
            </div>
          </div>

          <div class="card mt-3">
            <div class="card-header fw-semibold"><i class="bi bi-question-circle-fill me-2"></i>Gyors teszt</div>
            <div class="card-body">
              <div class="small-note">
                Ha nincs saját Excel kéznél, import nélkül is tudsz dolgozni: vedd fel az embereket, majd adj hozzá elszámolásokat.
              </div>
            </div>
          </div>
        </div>
      </div>
      `;

    $('#inputExcel').addEventListener('change', async (ev) => {
      const f = ev.target.files?.[0];
      if (!f) return;
      $('#importLog').innerHTML = `<div class="small-note">Feldolgozás...</div>`;
      try {
        const data = await f.arrayBuffer();
        const wb = XLSX.read(data, { type: 'array' });

        const sheetNames = wb.SheetNames;
        const pick = (cands) => sheetNames.find(n => cands.some(c => n.toLowerCase().includes(c.toLowerCase()))) || null;

        const shStops = pick(['billing stops','stops']);
        const shMissing = pick(['missing cash']);
        const shMalus = pick(['billing malus','malus']);
        const shTips = pick(['billing tips','tips']);

        const logs = [];
        logs.push(`Sheet-ek: ${sheetNames.join(', ')}`);
        logs.push(`Talált: Stops=${shStops||'—'}, Missing=${shMissing||'—'}, Malus=${shMalus||'—'}, Tips=${shTips||'—'}`);

        const parsed = { monthKey: null, periodStart: null, periodEnd: null, rows: {} };

        // Helper: read sheet to 2D array
        const sheetToRows = (shName) => {
          const ws = wb.Sheets[shName];
          if (!ws) return [];
          return XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
        };

        // Determine period from any sheet first row date-like or Total Payout "Idoszak"
        // Try Total Payout sheet if exists
        const shTotal = pick(['total payout']);
        if (shTotal) {
          const rows = sheetToRows(shTotal);
          // search for "Idoszak" text like "Idoszak: 2026.01.01 - 2026.01.31"
          for (const r of rows) {
            const cell = String(r[0] || '');
            const m = cell.match(/Idoszak:\s*([0-9]{4})\.([0-9]{2})\.([0-9]{2})\s*-\s*([0-9]{4})\.([0-9]{2})\.([0-9]{2})/i);
            if (m) {
              const start = `${m[1]}-${m[2]}-${m[3]}`;
              const end = `${m[4]}-${m[5]}-${m[6]}`;
              parsed.periodStart = start;
              parsed.periodEnd = end;
              parsed.monthKey = `${m[1]}-${m[2]}`;
              break;
            }
          }
        }

        // Totals (Total Payout) – havi bruttó bevétel stb.
        parsed.meta = parsed.meta || {};
        if (shTotal) {
          const rows = sheetToRows(shTotal);
          for (const r of rows) {
            const key = String((r || [])[0] ?? '').trim().toLowerCase();
            const val = parseNum((r || [])[1]);
            if (!key) continue;
            if (key.includes('sum all')) parsed.meta.sumAllGross = val;
            else if (key.includes('all stop preis net')) parsed.meta.allStopPreisNet = val;
            else if (key.includes('all stop preis')) parsed.meta.allStopPreisNet = val;
            else if (key.includes('all tips')) parsed.meta.totalTipsGross = val;
            else if (key.includes('all missing cash')) parsed.meta.totalMissingCashGross = val;
            else if (key.includes('all malus')) parsed.meta.totalMalusNet = val;
            else if (key.includes('all stops count')) parsed.meta.totalStops = val;
            else if (key.includes('stop preis')) parsed.meta.stopPriceNet = val;
            else if (key.includes('part sum brutto 2')) parsed.meta.partSumBrutto2 = val;
            else if (key.includes('part sum brutto')) parsed.meta.partSumBrutto = val;
            else if (key.includes('stops-malus')) parsed.meta.stopsMinusMalusNet = val;
          }
        }


        // Parse Stops: columns include User + stops count
        if (shStops) {
          const rows = sheetToRows(shStops);
          const header = rows[0] || [];
          // find indices
          const idxUser = findCol(header, ['user','name']);
          const idxStops = findCol(header, ['dsp','bud2','stops','count']); // heuristic
          const idxMonth = findCol(header, ['month']);

          logs.push(`Stops oszlopok: user=${idxUser}, stops=${idxStops}, month=${idxMonth}`);

          for (let i=1; i<rows.length; i++) {
            const r = rows[i];
            const name = String(r[idxUser] || '').trim();
            const stops = parseNum(r[idxStops]);
            if (!name) continue;
            upsertRow(parsed.rows, name);
            parsed.rows[name].stops = stops;
            if (!parsed.monthKey && idxMonth >= 0 && r[idxMonth]) {
              const mk = deriveMonthKey(r[idxMonth]);
              if (mk) parsed.monthKey = mk;
            }
          }
        }

        // Missing Cash
        if (shMissing) {
          const rows = sheetToRows(shMissing);
          const header = rows[0] || [];
          const idxName = findCol(header, ['name','user']);
          const idxAmount = findCol(header, ['amount']);
          const idxMonth = findCol(header, ['month']);
          logs.push(`Missing oszlopok: name=${idxName}, amount=${idxAmount}, month=${idxMonth}`);

          for (let i=1; i<rows.length; i++) {
            const r = rows[i];
            const name = String(r[idxName] || '').trim();
            const amount = parseNum(r[idxAmount]);
            if (!name) continue;
            upsertRow(parsed.rows, name);
            parsed.rows[name].missingCashHuf = amount;
            if (!parsed.monthKey && idxMonth >= 0 && r[idxMonth]) {
              const mk = deriveMonthKey(r[idxMonth]);
              if (mk) parsed.monthKey = mk;
            }
          }
        }

        // Malus (penalties)
        if (shMalus) {
          const rows = sheetToRows(shMalus);
          const header = rows[0] || [];
          const idxUser = findCol(header, ['user','name']);
          const idxTotal = findCol(header, ['total malus','total']);
          const idxMonth = findCol(header, ['month']);
                    const idxPhone = findCol(header, ['telefon']);
logs.push(`Malus oszlopok: user=${idxUser}, total=${idxTotal}, month=${idxMonth}`);

          for (let i=1; i<rows.length; i++) {
            const r = rows[i];
            const name = String(r[idxUser] || '').trim();
            const total = parseNum(r[idxTotal]);
            const phone = idxPhone >= 0 ? parseNum(r[idxPhone]) : 0;
            if (!name) continue;
            upsertRow(parsed.rows, name);
            // Telefon bérlet külön, a többi büntetés/malus megy penalties-be
            parsed.rows[name].phoneRentalHuf = phone;
            parsed.rows[name].penaltiesHuf = Math.max(0, total - phone);
            if (!parsed.monthKey && idxMonth >= 0 && r[idxMonth]) {
              const mk = deriveMonthKey(r[idxMonth]);
              if (mk) parsed.monthKey = mk;
            }
          }
        }

        // Tips
        if (shTips) {
          const rows = sheetToRows(shTips);
          const header = rows[0] || [];
          const idxUser = findCol(header, ['user','name']);
          const idxTips = findCol(header, ['tips']);
          const idxMonth = findCol(header, ['month']);
          logs.push(`Tips oszlopok: user=${idxUser}, tips=${idxTips}, month=${idxMonth}`);

          for (let i=1; i<rows.length; i++) {
            const r = rows[i];
            const name = String(r[idxUser] || '').trim();
            const tips = parseNum(r[idxTips]);
            if (!name) continue;
            upsertRow(parsed.rows, name);
            parsed.rows[name].tipsHuf = tips;
            if (!parsed.monthKey && idxMonth >= 0 && r[idxMonth]) {
              const mk = deriveMonthKey(r[idxMonth]);
              if (mk) parsed.monthKey = mk;
            }
          }
        }

        if (!parsed.monthKey) parsed.monthKey = currentMonth();
        const rng = monthToRange(parsed.monthKey);
        if (!parsed.periodStart) parsed.periodStart = rng.start;
        if (!parsed.periodEnd) parsed.periodEnd = rng.end;

        // Mentjük a havi meta adatokat (bevétel, tips, malus, stb.), hogy a Profit képernyőn egyezzen a kapott elszámolással
        db.monthMeta = db.monthMeta || {};
        if (parsed.meta && Object.keys(parsed.meta).length) {
          db.monthMeta[parsed.monthKey] = {
            ...(db.monthMeta[parsed.monthKey] || {}),
            ...parsed.meta,
            periodStart: parsed.periodStart,
            periodEnd: parsed.periodEnd,
            sourceFile: f.name,
            updatedAt: new Date().toISOString()
          };
        }


        const importedNames = Object.keys(parsed.rows).filter(n => !isTotalRowName(n));
        let createdPeople = 0;
        let upsertedSett = 0;

        for (const name of importedNames) {
          const row = parsed.rows[name];

          // Ensure person exists
          let person = db.people.find(p => normalize(p.name) === normalize(name));
          if (!person) {
            person = { id: uid(), name: name, employeeId: '', phone: '', note: 'Importból létrehozva', createdAt: new Date().toISOString() };
            db.people.push(person);
            createdPeople++;
          }

          // Upsert settlement by (personId, monthKey)
          let s = db.settlements.find(s => s.personId === person.id && s.monthKey === parsed.monthKey);
          const item = {
            id: s ? s.id : uid(),
            personId: person.id,
            monthKey: parsed.monthKey,
            periodStart: parsed.periodStart,
            periodEnd: parsed.periodEnd,
            stops: parseNum(row.stops),
            tipsHuf: parseNum(row.tipsHuf),
            penaltiesHuf: parseNum(row.penaltiesHuf),
            missingCashHuf: parseNum(row.missingCashHuf),
            carDeductionHuf: parseNum(row.carDeductionHuf || 0),
            phoneRentalHuf: parseNum(row.phoneRentalHuf || 0),
            note: `Import: ${f.name}`,
            updatedAt: new Date().toISOString()
          };

          if (s) {
            const idx = db.settlements.findIndex(x => x.id === s.id);
            db.settlements[idx] = item;
          } else {
            db.settlements.push(item);
          }
          upsertedSett++;
        }

        saveDB(true, `Import kész: ${createdPeople} új ember, ${upsertedSett} elszámolás.`);

        $('#importLog').innerHTML = `
          <div class="alert alert-success">
            <div class="fw-semibold mb-1"><i class="bi bi-check2-circle me-1"></i>Import kész</div>
            <div class="small">${escapeHtml(`${createdPeople} új ember, ${upsertedSett} elszámolás.`)}</div>
          </div>
          <div class="card">
            <div class="card-header fw-semibold">Részletek</div>
            <div class="card-body">
              <ul class="small-note mb-0">
                ${logs.map(l => `<li>${escapeHtml(l)}</li>`).join('')}
              </ul>
            </div>
          </div>
        `;
      } catch (e) {
        console.error(e);
        $('#importLog').innerHTML = `<div class="alert alert-danger">Hiba az import során. Nézd a konzolt (F12) részletekért.</div>`;
      } finally {
        ev.target.value = '';
      }
    });
  }

  function upsertRow(obj, name) {
    if (!obj[name]) obj[name] = { stops: 0, tipsHuf: 0, penaltiesHuf: 0, missingCashHuf: 0, carDeductionHuf: 0, phoneRentalHuf: 0 };
  }
  function isTotalRowName(name) {
    const n = normalize(name);
    return n === 'sum' || n === 'osszesen' || n === 'total';
  }
  function normalize(s) {
    return (s || '').toString().trim().toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  function deriveMonthKey(value) {
    // handle Excel date number, ISO, or "2026-01-26 00:00:00"
    try {
      if (typeof value === 'number') {
        const d = XLSX.SSF.parse_date_code(value);
        if (d?.y && d?.m) return `${d.y}-${String(d.m).padStart(2,'0')}`;
      }
      const s = String(value);
      const m = s.match(/([0-9]{4})-([0-9]{2})/);
      if (m) return `${m[1]}-${m[2]}`;
      const m2 = s.match(/([0-9]{4})\.([0-9]{2})/);
      if (m2) return `${m2[1]}-${m2[2]}`;
    } catch {}
    return null;
  }

  function findCol(headerRow, needles) {
    const header = headerRow.map(x => String(x || '').toLowerCase().trim());
    // exact contains matches
    for (let i=0; i<header.length; i++) {
      const h = header[i];
      if (!h) continue;
      if (needles.some(n => h.includes(n.toLowerCase()))) return i;
    }
    // fallback: last numeric column
    for (let i=header.length-1; i>=0; i--) {
      if (!header[i]) continue;
      // if header looks like numeric/stat column
      if (/(amount|tips|total|bud2|count|dsp)/.test(header[i])) return i;
    }
    return -1;
  }

  // ---- Settings
  function renderSettings() {
    root.innerHTML = pageHeader('Beállítások', 'Alapárak, céges költségek és szinkron beállítások.') +
      `
      <div class="row g-3">
        <div class="col-lg-6">
          <div class="card">
            <div class="card-header fw-semibold"><i class="bi bi-sliders me-2"></i>Árak</div>
            <div class="card-body">
              <div class="row g-2">
                <div class="col-6">
                  <label class="form-label">Stop ár (HUF)</label>
                  <input class="form-control" id="cfgStopPrice" type="number" min="0" step="1" value="${db.settings.stopPriceHuf}">
                </div>
                <div class="col-6">
                  <label class="form-label">Kolléga cím pénz (HUF)</label>
                  <input class="form-control" id="cfgColleaguePay" type="number" min="0" step="1" value="${db.settings.colleagueAddressPayHuf}">
                </div>
                <div class="col-6">
                  <label class="form-label">Autó bérlet / nap (EUR)</label>
                  <input class="form-control" id="cfgCarDaily" type="number" min="0" step="0.01" value="${db.settings.carDailyEur}">
                </div>
                <div class="col-6">
                  <label class="form-label">EUR→HUF árfolyam</label>
                  <input class="form-control" id="cfgFx" type="number" min="0" step="0.1" value="${db.settings.eurHufRate}">
                </div>
              </div>

              <hr class="soft my-3">

              <div class="d-flex justify-content-between">
                <span class="muted">Haszon / stop</span>
                <span class="fw-semibold">${fmtHuf(Math.max(0, parseNum(db.settings.stopPriceHuf) - parseNum(db.settings.colleagueAddressPayHuf)))}</span>
              </div>

              <div class="mt-3">
                <button class="btn btn-primary" id="btnSaveCfg"><i class="bi bi-check2 me-1"></i>Mentés</button>
              </div>
            </div>
          </div>
        </div>

        <div class="col-lg-6">
          <div class="card">
            <div class="card-header fw-semibold"><i class="bi bi-cash-stack me-2"></i>Egyéb céges költségek (HUF)</div>
            <div class="card-body">
              <div class="row g-2 align-items-end">
                <div class="col-4">
                  <label class="form-label">Dátum</label>
                  <input class="form-control" id="costDate" type="date" value="${isoDate(new Date())}">
                </div>
                <div class="col-4">
                  <label class="form-label">Összeg</label>
                  <input class="form-control" id="costAmount" type="number" step="1" value="0">
                </div>
                <div class="col-4">
                  <button class="btn btn-outline-light w-100" id="btnAddCost"><i class="bi bi-plus-lg me-1"></i>Hozzáadás</button>
                </div>
              </div>

              <div class="mt-2">
                <label class="form-label">Megjegyzés</label>
                <input class="form-control" id="costNote" placeholder="pl. telefon, javítás, parkolás...">
              </div>

              <hr class="soft my-3">
              <div id="costList"></div>
            </div>
          </div>
        </div>

        <div class="col-12">
          <div class="card">
            <div class="card-header fw-semibold"><i class="bi bi-cloud-arrow-up-fill me-2"></i>Szinkron</div>
            <div class="card-body">
              <div class="small-note mb-3">
                <div><b>Aktív mód:</b> <span class="code-like">${escapeHtml(getCloudModeLabel())}</span></div>
                <div class="mt-1">Netlify alatt automatikus a felhő szinkron. GitHub Pages alatt add meg ugyanazt a GitHub tokent minden eszközön.</div>
              </div>

              <div class="row g-2">
                <div class="col-md-3">
                  <label class="form-label">GitHub owner</label>
                  <input class="form-control" id="cfgGithubOwner" value="${escapeHtml(db.settings.githubRepoOwner || '')}" placeholder="${escapeHtml(inferGitHubRepoFromLocation()?.owner || 'pl. sajatfiok')}">
                </div>
                <div class="col-md-3">
                  <label class="form-label">GitHub repo</label>
                  <input class="form-control" id="cfgGithubRepo" value="${escapeHtml(db.settings.githubRepoName || '')}" placeholder="${escapeHtml(inferGitHubRepoFromLocation()?.repo || 'pl. elszamolas-app')}">
                </div>
                <div class="col-md-2">
                  <label class="form-label">Branch</label>
                  <input class="form-control" id="cfgGithubBranch" value="${escapeHtml(db.settings.githubRepoBranch || 'main')}" placeholder="main">
                </div>
                <div class="col-md-4">
                  <label class="form-label">Adatfájl útvonal</label>
                  <input class="form-control" id="cfgGithubPath" value="${escapeHtml(db.settings.githubRepoPath || '.sync/cyberdepo-elszamolas.json')}" placeholder=".sync/cyberdepo-elszamolas.json">
                </div>
                <div class="col-12">
                  <label class="form-label">GitHub token (classic vagy fine-grained, Contents: Read &amp; write)</label>
                  <input class="form-control" id="cfgGithubToken" type="password" value="${escapeHtml(db.settings.githubToken || '')}" placeholder="ghp_...">
                </div>
              </div>

              <div class="small-note mt-3">
                A token csak ebben a böngészőben mentődik el. GitHub Pages alatt enélkül az app csak helyben (localStorage) ment, ezért látszhat eltérő adat külön eszközökön.
              </div>

              <div class="mt-3 d-flex flex-wrap gap-2">
                <button class="btn btn-primary" id="btnSaveSyncCfg"><i class="bi bi-check2 me-1"></i>Szinkron beállítás mentése</button>
                <button class="btn btn-outline-light" id="btnSyncNow"><i class="bi bi-arrow-repeat me-1"></i>Szinkron most</button>
              </div>
            </div>
          </div>
        </div>

        <div class="col-12">
          <div class="card">
            <div class="card-header fw-semibold"><i class="bi bi-exclamation-triangle-fill me-2"></i>Adatok törlése</div>
            <div class="card-body">
              <p class="small-note mb-2">Ha elrontottad, itt tudod nullázni az összes adatot. Előtte ments JSON-t!</p>
              <button class="btn btn-outline-danger" id="btnResetAll"><i class="bi bi-trash3 me-1"></i>Minden adat törlése</button>
            </div>
          </div>
        </div>
      </div>
      `;

    $('#btnSaveCfg').addEventListener('click', () => {
      db.settings.stopPriceHuf = clamp(parseNum($('#cfgStopPrice').value), 0, 10_000_000);
      db.settings.colleagueAddressPayHuf = clamp(parseNum($('#cfgColleaguePay').value), 0, 10_000_000);
      db.settings.carDailyEur = clamp(parseNum($('#cfgCarDaily').value), 0, 10_000);
      db.settings.eurHufRate = clamp(parseNum($('#cfgFx').value), 0, 10_000);
      saveDB(true, 'Beállítások mentve.');
      renderSettings();
    });

    $('#btnAddCost').addEventListener('click', () => {
      const date = $('#costDate').value;
      const amountHuf = parseNum($('#costAmount').value);
      const note = ($('#costNote').value || '').trim();
      if (!date || !amountHuf) return toast('Hiba', 'Dátum + összeg kötelező.');
      db.otherCosts.push({ id: uid(), date, amountHuf, note });
      saveDB(true, 'Költség hozzáadva.');
      $('#costAmount').value = 0;
      $('#costNote').value = '';
      renderCostList();
    });

    $('#btnResetAll').addEventListener('click', () => {
      if (!confirm('Biztos törlöd az ÖSSZES adatot?\n\nJavasolt előtte JSON mentés.')) return;
      db = defaultDB();
      saveDB(true, 'Minden adat törölve.');
      render();
    });

    $('#btnSaveSyncCfg').addEventListener('click', async () => {
      db.settings.githubRepoOwner = ($('#cfgGithubOwner').value || '').trim();
      db.settings.githubRepoName = ($('#cfgGithubRepo').value || '').trim();
      db.settings.githubRepoBranch = ($('#cfgGithubBranch').value || '').trim() || 'main';
      db.settings.githubRepoPath = ($('#cfgGithubPath').value || '').trim() || '.sync/cyberdepo-elszamolas.json';
      db.settings.githubToken = ($('#cfgGithubToken').value || '').trim();
      saveDB(false, '');
      const ok = await initCloudSync({ force: true }).catch(() => false);
      renderSettings();
      toast('Szinkron', ok ? 'Szinkron beállítás elmentve.' : 'Beállítás mentve. Ha GitHub Pages-en vagy, token nélkül nincs közös szinkron.');
    });

    $('#btnSyncNow').addEventListener('click', async () => {
      const ok = await initCloudSync({ force: true }).catch(() => false);
      if (!ok) {
        toast('Szinkron', 'Most csak helyi mentés aktív. Netlify vagy GitHub token kell a közös szinkronhoz.');
        renderSettings();
        return;
      }
      const pulled = await refreshFromCloud({ silent: false, showToastOnRemote: false }).catch(() => null);
      if (!pulled) await cloudPush({ silent: false }).catch(() => false);
      renderSettings();
      toast('Szinkron', 'Kézi szinkron lefutott.');
    });

    renderCostList();
  }

  function renderCostList() {
    const wrap = $('#costList');
    if (!wrap) return;
    const items = [...db.otherCosts].sort((a,b) => (b.date || '').localeCompare(a.date || ''));
    if (!items.length) {
      wrap.innerHTML = `<div class="small-note">Még nincs egyéb költség.</div>`;
      return;
    }
    wrap.innerHTML = `
      <div class="table-responsive">
        <table class="table table-sm mb-0">
          <thead><tr><th>Dátum</th><th class="text-end">Összeg</th><th>Megjegyzés</th><th class="text-end">Műv.</th></tr></thead>
          <tbody>
            ${items.map(c => `
              <tr>
                <td>${fmtDate(c.date)}</td>
                <td class="text-end fw-semibold">${fmtHuf(c.amountHuf)}</td>
                <td>${escapeHtml(c.note || '')}</td>
                <td class="text-end">
                  <button class="btn btn-outline-danger btn-sm" data-delcost="${c.id}"><i class="bi bi-trash"></i></button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
    $$('[data-delcost]', wrap).forEach(btn => btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-delcost');
      if (!confirm('Törlöd ezt a költséget?')) return;
      db.otherCosts = db.otherCosts.filter(x => x.id !== id);
      saveDB(true, 'Költség törölve.');
      renderCostList();
    }));
  }

  // ---- About
  function renderAbout() {
    root.innerHTML = pageHeader('Infó', 'Egyszerű, gyors, offline-barát elszámolás webapp.') +
      `
      <div class="card">
        <div class="card-body">
          <h5 class="mb-2">Hogyan használd?</h5>
          <ol class="small-note">
            <li><b>Emberek</b> fül: vedd fel a sofőröket.</li>
            <li><b>Elszámolások</b> fül: rögzítsd a havi adatokat (stop, borravaló, büntetés, hiány).</li>
            <li><b>Tankolások</b> + <b>Autók & bérlések</b>: a céges profit számoláshoz.</li>
            <li><b>Saját profit</b> fül: válaszd ki a hónapot és nézd a bontást.</li>
            <li><b>Export</b>: sofőrönként Excel (benzin nélkül), valamint céges összesítő export.</li>
          </ol>

          <hr class="soft my-3">

          <div class="small-note">
            <div><b>Adattárolás:</b> mindig ment localStorage-ba. Netlify alatt automatikus a felhő szinkron, GitHub Pages alatt a Beállításokban megadott GitHub tokennel lesz közös adat minden eszközön.</div>
            <div class="mt-2"><b>Verzió:</b> v1</div>
          </div>
        </div>
      </div>
      `;
  }

  // ---- Export functions

  function exportCars() {
    const cars = [...db.cars].sort((a,b) => (a.plate||'').localeCompare(b.plate||'', 'hu'));
    const wsData = [
      ['Készült', new Date().toLocaleString('hu-HU')],
      [],
      ['Rendszám', 'Típus', 'Megjegyzés'],
      ...cars.map(c => [c.plate || '', c.model || '', c.note || ''])
    ];
    exportXlsx(wsData, `Autok_${new Date().toISOString().slice(0,10)}.xlsx`, 'Autók');
    toast('Export', 'Autók export elkészült (Excel).');
  }

  function exportRentals(monthKey) {
    const { start, end } = monthToRange(monthKey);
    const rentals = db.rentals.filter(r => rentalOverlaps(r, start, end))
      .sort((a,b) => (a.startDate||'').localeCompare(b.startDate||''));
    const wsData = [
      ['Hónap', monthKey],
      ['Időszak', `${start} – ${end}`],
      [],
      ['Autó', 'Sofőr', 'Kezdés', 'Vége', 'Nap', 'Költség (EUR)', 'Költség (HUF)', 'Megjegyzés'],
      ...rentals.map(r => {
        const car = db.cars.find(c => c.id === r.carId);
        const person = r.personId ? db.people.find(p => p.id === r.personId) : null;
        const days = rentalDaysInRange(r, start, end);
        const costEur = days * parseNum(db.settings.carDailyEur);
        const costHuf = costEur * parseNum(db.settings.eurHufRate);
        return [car?.plate || '', person?.name || '', r.startDate, r.endDate, days, costEur, costHuf, r.note || ''];
      })
    ];
    exportXlsx(wsData, `Berlesek_${monthKey}.xlsx`, 'Bérlések');
    toast('Export', 'Bérlések export elkészült (Excel).');
  }

  function exportPerson(personId, monthKey) {
    const p = db.people.find(x => x.id === personId);
    if (!p) return toast('Hiba', 'Ismeretlen ember.');
    if (!monthKey) return toast('Hiba', 'A hónap kötelező.');

    const { start, end } = monthToRange(monthKey);

    const items = db.settlements
      .filter(s => s.personId === personId)
      .filter(s => (s.monthKey === monthKey) || (s.periodStart && s.periodEnd && rangesOverlap(s.periodStart, s.periodEnd, start, end)));

    if (!items.length) {
      toast('Nincs adat', 'Ehhez az emberhez nincs elszámolás ebben a hónapban.');
      return;
    }

    const rate = parseNum(db.settings.colleagueAddressPayHuf);

    // havi összesítés (egy sor)
    const agg = items.reduce((a, s) => {
      a.stops += parseNum(s.stops);
      a.tips += parseNum(s.tipsHuf);
      a.pen += parseNum(s.penaltiesHuf);
      a.miss += parseNum(s.missingCashHuf);
      a.car += parseNum(s.carDeductionHuf || 0);
      a.phone += parseNum(s.phoneRentalHuf || 0);
      return a;
    }, { stops: 0, tips: 0, pen: 0, miss: 0, car: 0, phone: 0 });

    const addressPay = agg.stops * rate;
    const payoutRaw = addressPay - agg.pen - agg.miss - agg.car - agg.phone;
    const payableNet = payoutRaw; // lehet negatív (tartozás)
    const payableTotal = payableNet + agg.tips;
    const loss = Math.max(0, -payoutRaw);

    const header = [
      'Stopok',
      'Cím pénz (HUF)',
      'Borravaló (HUF)',
      'Büntetés (HUF)',
      'Hiány (HUF)',
      'Autó levonás (HUF)',
      'Telefon bérlés (HUF)',
      'Kifizetendő (HUF)'
    ];

    const wsData = [
      ['Név', p.name],
      ['Azonosító', p.employeeId || ''],
      ['Hónap', monthKey],
      ['Negatív egyenleg (veszteség) (HUF)', loss],
      [],
      header,
      [agg.stops, addressPay, agg.tips, agg.pen, agg.miss, agg.car, agg.phone, payableTotal]
    ];

    exportXlsx(
      wsData,
      `Elszamolas_${safeFile(p.name)}_${monthKey}.xlsx`,
      'Elszámolás',
      { title: `Elszámolás – ${p.name} – ${monthKey}`, includeGeneratedAt: false }
    );
    toast('Export', 'Sofőr elszámolás elkészült (Excel).');
  }

  function exportCompany(monthKey) {
    const { start, end } = monthToRange(monthKey);
    const vatRate = 0.27;

    const marginPerStopNet = Math.max(0, parseNum(db.settings.stopPriceHuf) - parseNum(db.settings.colleagueAddressPayHuf));
    const marginPerStopGross = marginPerStopNet * (1 + vatRate);

    const monthSett = db.settlements.filter(s => (s.monthKey === monthKey) || (s.periodStart && s.periodEnd && rangesOverlap(s.periodStart, s.periodEnd, start, end)));
    const finRows = monthSett.map(s => calcSettlementFinance(s));
    const totalStops = finRows.reduce((a, s) => a + s.stops, 0);
    const totalTips = finRows.reduce((a, s) => a + s.tips, 0);
    const revenueNet = totalStops * parseNum(db.settings.stopPriceHuf);
    const colleaguePay = totalStops * parseNum(db.settings.colleagueAddressPayHuf);
    const grossMarginNet = revenueNet - colleaguePay; // nettó stop haszon
    const grossMarginGross = grossMarginNet * (1 + vatRate); // bruttó stop haszon
    const meta = (db.monthMeta && db.monthMeta[monthKey]) ? db.monthMeta[monthKey] : null;
    const revenueGross = (meta && meta.sumAllGross)
      ? parseNum(meta.sumAllGross)
      : ((meta && meta.partSumBrutto2)
          ? (parseNum(meta.partSumBrutto2) + ((meta.totalTipsGross!=null && meta.totalTipsGross!=='' ) ? parseNum(meta.totalTipsGross) : totalTips))
          : (revenueNet * (1 + vatRate) + totalTips));


    const totalPen = finRows.reduce((a, s) => a + s.pen, 0);
    const totalMissing = finRows.reduce((a, s) => a + s.miss, 0);
    const totalCarDed = finRows.reduce((a, s) => a + s.car, 0);
    const totalPhoneRent = finRows.reduce((a, s) => a + s.phone, 0);
    const payoutNegative = finRows.reduce((a, s) => a + s.negativeBalance, 0);
    const netSettlementBalance = finRows.reduce((a, s) => a + s.payout, 0);
    const companySettlementBalance = finRows.reduce((a, s) => a + s.payout + s.miss + s.phone, 0);
    const nonCompanyAdjustments = totalMissing + totalPhoneRent;
    const collectibleDeduction = finRows.reduce((a, s) => a + s.collectibleDeduction, 0);
    const collectibleCarDed = finRows.reduce((a, s) => a + s.collectibleCar, 0);
    const uncollectibleCarDed = finRows.reduce((a, s) => a + s.uncollectibleCar, 0);

    const rentals = db.rentals.filter(r => rentalOverlaps(r, start, end));
    const rentalDaysTotal = rentals.reduce((a, r) => a + rentalDaysInRange(r, start, end), 0);
    const rentalCostEur = rentalDaysTotal * parseNum(db.settings.carDailyEur);
    const rentalCostHuf = rentalCostEur * parseNum(db.settings.eurHufRate);

    const fuels = db.fuel.filter(f => withinRange(f.date, start, end));
    const fuelCostHuf = fuels.reduce((a, f) => a + parseNum(f.amountHuf), 0);

    const other = db.otherCosts.filter(c => withinRange(c.date, start, end));
    const otherCostHuf = other.reduce((a, c) => a + parseNum(c.amountHuf), 0);

    // Profit modell (cég): bevétel (bruttó, bank) − Kollégák össz kifizetendő (címpénz + borravaló, negatív egyenleg levonva) − céges költségek (autóbérlés/tankolás/egyéb)

    // Megjegyzés: malus/hiány/telefon/autó levonás a kollégák kifizetéséből kerül levonásra (ha érvényesíted),
    // ezért a cég profitját nem csökkenti. A negatív egyenleg itt kolléga tartozás/átvitel (nem költség).

    const billHeader = ['Név', 'Azonosító', 'Stop', 'Cím pénz (HUF)', 'Borravaló (HUF)', 'Büntetés (HUF)', 'Hiány (HUF)', 'Autó levonás (HUF)', 'Telefon (HUF)', 'Kifizetendő címpénz (HUF)', 'Kifizetendő összesen (HUF)', 'Negatív egyenleg (HUF)'];
    const billMap = new Map();
    monthSett.forEach(s => {
      const p = db.people.find(x => x.id === s.personId);
      const name = p?.name || 'Ismeretlen';
      const emp = p?.employeeId || '';
      const fin = calcSettlementFinance(s);
      const key = s.personId || name;
      const cur = billMap.get(key) || { name, emp, stops: 0, tips: 0, pen: 0, miss: 0, car: 0, phone: 0 };
      cur.stops += fin.stops;
      cur.tips += fin.tips;
      cur.pen += fin.pen;
      cur.miss += fin.miss;
      cur.car += fin.car;
      cur.phone += fin.phone;
      billMap.set(key, cur);
    });

    const rate = parseNum(db.settings.colleagueAddressPayHuf);
    const billRows = [...billMap.values()]
      .sort((a,b) => b.stops - a.stops)
      .map(r => {
        const addressPay = r.stops * rate;
        const payoutRaw = addressPay - r.pen - r.miss - r.car - r.phone;
        const payoutPos = Math.max(0, payoutRaw);
        const neg = Math.max(0, -payoutRaw);
        const total = payoutPos + r.tips;
        return [r.name, r.emp, r.stops, addressPay, r.tips, r.pen, r.miss, r.car, r.phone, payoutPos, total, neg];
      });

    const billPayTotal = billRows.reduce((a,r)=>a+parseNum(r[9]),0);
    const billPayTotalWithTips = billRows.reduce((a,r)=>a+parseNum(r[10]),0);
    const billNegTotal = billRows.reduce((a,r)=>a+parseNum(r[11]),0);

    const billPayNet = billPayTotal - billNegTotal; // kifizetendő címpénz (levonások után) – negatív levonva
    const billPayNetWithTips = billPayNet + totalTips;


    const stopHaszonFromDeductionsNet = colleaguePay - billPayNet;
    const stopHaszonFromDeductionsGross = stopHaszonFromDeductionsNet * (1 + vatRate);

    const profitHuf = allStopPreisNet - rentalCostHuf - fuelCostHuf - otherCostHuf;

    const sumData = [
      ['Hónap', monthKey],
      ['Időszak', `${start} – ${end}`],
      [],
      ['Beállítások', ''],
      ['Stop ár (nettó) (HUF)', parseNum(db.settings.stopPriceHuf)],
      ['Kolléga cím pénz / stop (nettó) (HUF)', parseNum(db.settings.colleagueAddressPayHuf)],
      ['Cég haszon / stop (nettó) (HUF)', marginPerStopNet],
      ['Cég haszon / stop (bruttó) (HUF)', marginPerStopGross],
      ['Autó bérlet / nap (EUR)', parseNum(db.settings.carDailyEur)],
      ['EUR→HUF', parseNum(db.settings.eurHufRate)],
      [],
      ['Forgalom (tájékoztató)', ''],
      ['Összes stop', totalStops],
      ['All Stop Preis Net (HUF)', allStopPreisNet],
      ['Bevétel (bruttó, bank) (HUF)', revenueGross],
      ['Stop bevétel (nettó) (HUF)', revenueNet],
      ['Stop haszon összesen (nettó) (HUF)', grossMarginNet],
      ['Stop haszon összesen (bruttó) (HUF)', grossMarginGross],
      ['Borravaló összesen (átfolyó, nem profit) (HUF)', totalTips],
      [],
      ['Kollégák kifizetése (tájékoztató)', ''],
      ['Kifizetendő címpénz (levonások után + negatív) (HUF)', billPayNet],
      ['Kifizetendő borravaló (átfolyó) (HUF)', totalTips],
      ['Kifizetendő összesen (címpénz + borravaló) (HUF)', billPayNetWithTips],
      ['Kolléga levonások összesen (HUF)', totalPen + totalMissing + totalPhoneRent + totalCarDed],
      ['Negatív kolléga egyenleg (tartozás/átvitel) (HUF)', billNegTotal],
      ['Stop haszon (levonásokból) (nettó) (HUF)', stopHaszonFromDeductionsNet],
      ['Stop haszon (levonásokból) (bruttó) (HUF)', stopHaszonFromDeductionsGross],
      [],
      ['Céges költségek', ''],
      ['Autóbérlés (HUF)', rentalCostHuf],
      ['Tankolás (HUF)', fuelCostHuf],
      ['Egyéb költség (HUF)', otherCostHuf],
      [],
      ['Profit', ''],
      ['Profit (bevétel − kollégák kifizetendő − céges költségek) (HUF)', profitHuf],
      [],
      ['Kolléga levonások részlete (nem profit, tájékoztató)', ''],
      ['Büntetések (HUF)', totalPen],
      ['Hiány (HUF)', totalMissing],
      ['Telefon bérlés (HUF)', totalPhoneRent],
      ['Autó levonás (HUF)', totalCarDed],
      ['Ténylegesen levont tételek összesen (HUF)', collectibleDeduction],
      ['Autó levonásból ténylegesen levont (HUF)', collectibleCarDed],
      ['Autó levonásból nem levonható rész (HUF)', uncollectibleCarDed],
      [],
      ['Megjegyzés', 'A becsült profit képlete: All Stop Preis Net − Autóbérlés − Tankolás − Egyéb költség. A kollégák kifizetése és levonásai külön tájékoztató adatok.']
    ];

    const drvHeader = billHeader;
    const drvRows = billRows;

    const invHeader = ['Név', 'Azonosító', 'Stop', 'Számla (címpénz) (HUF)', 'Borravaló (HUF)', 'Számla összesen (HUF)', 'Negatív egyenleg (HUF)'];
    const invRows = billRows.map(r => [r[0], r[1], r[2], r[9], r[4], r[10], r[11]]);

    const rentHeader = ['Autó', 'Sofőr', 'Kezdés', 'Vége', 'Nap', 'Költség (EUR)', 'Költség (HUF)', 'Megjegyzés'];
    const rentRows = rentals.map(r => {
      const car = db.cars.find(c => c.id === r.carId);
      const person = r.personId ? db.people.find(p => p.id === r.personId) : null;
      const days = rentalDaysInRange(r, start, end);
      const costEur = days * parseNum(db.settings.carDailyEur);
      const costHuf = costEur * parseNum(db.settings.eurHufRate);
      return [car?.plate || '', person?.name || '', r.startDate, r.endDate, days, costEur, costHuf, r.note || ''];
    });

    const fuelHeader = ['Dátum', 'Összeg (HUF)', 'Liter', 'Autó', 'Sofőr', 'Megjegyzés'];
    const fuelRows = fuels.map(f => {
      const car = f.carId ? db.cars.find(c => c.id === f.carId) : null;
      const person = f.personId ? db.people.find(p => p.id === f.personId) : null;
      return [f.date, parseNum(f.amountHuf), f.liters ?? '', car?.plate || '', person?.name || '', f.note || ''];
    }).sort((a,b)=>String(a[0]).localeCompare(String(b[0])));

    const otherHeader = ['Dátum', 'Összeg (HUF)', 'Kategória', 'Megjegyzés'];
    const otherRows = other.map(c => [c.date, parseNum(c.amountHuf), c.category || '', c.note || ''])
      .sort((a,b)=>String(a[0]).localeCompare(String(b[0])));

    if (!window.XLSX || !XLSX?.utils) {
      exportCsv(sumData, `Ceges_osszesito_${monthKey}.csv`);
      exportCsv([drvHeader, ...drvRows], `Ceges_soforok_${monthKey}.csv`);
      exportCsv([invHeader, ...invRows], `Ceges_szamlazas_${monthKey}.csv`);
      exportCsv([rentHeader, ...rentRows], `Ceges_autoberles_${monthKey}.csv`);
      exportCsv([fuelHeader, ...fuelRows], `Ceges_tankolas_${monthKey}.csv`);
      exportCsv([otherHeader, ...otherRows], `Ceges_egyeb_${monthKey}.csv`);
      toast('Export', 'XLSX nem érhető el – több CSV export készült.');
      return;
    }

    const wb = XLSX.utils.book_new();

    XLSX.utils.book_append_sheet(
      wb,
      makeProSheet(sumData, 'Összesítő', { title: `Céges elszámolás – ${monthKey}` }),
      'Összesítő'
    );
    XLSX.utils.book_append_sheet(
      wb,
      makeProSheet([drvHeader, ...drvRows], 'Sofőrök', { title: `Sofőr összesítő – ${monthKey}` }),
      'Sofőrök'
    );
    XLSX.utils.book_append_sheet(
      wb,
      makeProSheet([invHeader, ...invRows], 'Számlázás', { title: `Számlázás – ${monthKey}` }),
      'Számlázás'
    );
    XLSX.utils.book_append_sheet(
      wb,
      makeProSheet([rentHeader, ...rentRows], 'Autóbérlés', { title: `Autóbérlés – ${monthKey}` }),
      'Autóbérlés'
    );
    XLSX.utils.book_append_sheet(
      wb,
      makeProSheet([fuelHeader, ...fuelRows], 'Tankolás', { title: `Tankolás – ${monthKey}` }),
      'Tankolás'
    );
    XLSX.utils.book_append_sheet(
      wb,
      makeProSheet([otherHeader, ...otherRows], 'Egyéb', { title: `Egyéb költségek – ${monthKey}` }),
      'Egyéb'
    );

    const agg = new Map();
    monthSett.forEach(s => {
      const key = s.personId || 'unknown';
      const cur = agg.get(key) || { stops: 0, tips: 0, pen: 0, miss: 0, car: 0, phone: 0 };
      cur.stops += parseNum(s.stops);
      cur.tips += parseNum(s.tipsHuf);
      cur.pen += parseNum(s.penaltiesHuf);
      cur.miss += parseNum(s.missingCashHuf);
      cur.car += parseNum(s.carDeductionHuf || 0);
      cur.phone += parseNum(s.phoneRentalHuf || 0);
      agg.set(key, cur);
    });

    const usedNames = new Set(['Összesítő','Sofőrök','Számlázás','Autóbérlés','Tankolás','Egyéb']);
    const uniqSheetName = (base) => {
      let name = (base || 'Sofőr').toString().slice(0, 31);
      if (!name) name = 'Sofőr';
      let i = 2;
      while (usedNames.has(name)) {
        const suf = `_${i}`;
        name = (base || 'Sofőr').toString().slice(0, 31 - suf.length) + suf;
        i++;
      }
      usedNames.add(name);
      return name;
    };

    const rate2 = parseNum(db.settings.colleagueAddressPayHuf);

    [...agg.entries()].forEach(([personId, a]) => {
      const p = db.people.find(x => x.id === personId);
      const name = p?.name || 'Ismeretlen';
      const emp = p?.employeeId || '';
      const addressPay = a.stops * rate2;
      const payoutRaw = addressPay - a.pen - a.miss - a.car - a.phone;
      const payableNet = Math.max(0, payoutRaw);
      const payableTotal = payableNet + a.tips;
      const neg = Math.max(0, -payoutRaw);

      const header = [
        'Stopok',
        'Cím pénz (HUF)',
        'Borravaló (HUF)',
        'Büntetés (HUF)',
        'Hiány (HUF)',
        'Autó levonás (HUF)',
        'Telefon bérlés (HUF)',
        'Kifizetendő címpénz (HUF)',
        'Kifizetendő összesen (HUF)'
      ];

      const aoa = [
        ['Név', name],
        ['Azonosító', emp],
        ['Hónap', monthKey],
        ['Negatív egyenleg (tartozás/átvitel) (HUF)', neg],
        ['Kifizetendő címpénz (HUF)', payableNet],
        ['Kifizetendő összesen (címpénz + borravaló) (HUF)', payableTotal],
        [],
        header,
        [a.stops, addressPay, a.tips, a.pen, a.miss, a.car, a.phone, payableNet, payableTotal]
      ];

      const sheetName = uniqSheetName(safeFile(name).slice(0, 31));
      XLSX.utils.book_append_sheet(
        wb,
        makeProSheet(aoa, sheetName, { title: `Elszámolás – ${name} – ${monthKey}`, includeGeneratedAt: false }),
        sheetName
      );
    });
    XLSX.writeFile(wb, `Ceges_elszamolas_${monthKey}.xlsx`);
    toast('Export', 'Céges export elkészült (Excel).');
  }


  function exportCsv(aoa, filename) {
    const safeName = (filename || 'export.xlsx').replace(/\.xlsx$/i, '.csv');
    const lines = aoa.map(row => (row || []).map(cell => {
      const v = (cell === null || cell === undefined) ? '' : String(cell);
      const s = v.replace(/"/g, '""');
      const needs = /[;"\n\r]/.test(s);
      return needs ? `"${s}"` : s;
    }).join(';'));
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, safeName);
  }


  function makeProSheet(aoa, sheetName='Sheet1', options={}) {
    const nowStr = new Date().toLocaleString('hu-HU');
    const title = options?.title || `Cyber Depo – ${sheetName}`;
    const sourceRows = Array.isArray(aoa) ? aoa : [];
    const maxCols = Math.max(1, ...sourceRows.map(r => Array.isArray(r) ? r.length : 0));

    const includeTitle = options?.includeTitle !== false;
    const includeGeneratedAt = options?.includeGeneratedAt !== false;

    const metaRows = [];
    if (includeTitle) metaRows.push([title]);
    if (includeGeneratedAt) metaRows.push([`Készült: ${nowStr}`]);
    metaRows.push([]);

    const titleOffset = metaRows.length;
    const rows = [...metaRows, ...sourceRows];
    const ws = XLSX.utils.aoa_to_sheet(rows);

    const filledCount = (row) => (row || []).filter(c => String(c ?? '').trim() !== '').length;
    const nonEmpty = (row) => filledCount(row) > 0;
    const isKvRow = (row) => Array.isArray(row) && filledCount(row) === 2;

    let headerRow = -1;
    for (let r = titleOffset; r < rows.length; r++) {
      const row = rows[r] || [];
      const joined = row.map(c => String(c || '').toLowerCase()).join('|');
      if (row.length >= 3 && filledCount(row) >= 3 && /(név|dátum|stop|összeg|autó|sofőr|kifizetendő|azonosító|költség|bevétel)/.test(joined)) {
        headerRow = r;
        break;
      }
    }

    let lastRow = rows.length - 1;
    while (lastRow > 0 && !nonEmpty(rows[lastRow])) lastRow--;

    const dataStartRow = headerRow >= 0 ? headerRow + 1 : titleOffset;
    let totalsRow = -1;
    for (let r = lastRow; r >= dataStartRow; r--) {
      const first = String((rows[r] || [])[0] || '').toLowerCase();
      if (/(összesen|profit|negatív kolléga egyenleg|ténylegesen levont tételek)/.test(first)) {
        totalsRow = r;
        break;
      }
    }

    const widths = Array.from({ length: maxCols }, (_, c) => {
      let w = c === 0 ? 18 : 12;
      rows.forEach((row, r) => {
        const val = Array.isArray(row) ? row[c] : '';
        const len = String(val ?? '').length;
        let candidate = Math.min(c === 0 ? 34 : 28, Math.max(10, len + 3));
        if (headerRow === -1 && c === 1) candidate = Math.min(22, Math.max(12, len + 2));
        if (r === 0 && c === 0) candidate = Math.min(40, Math.max(candidate, Math.ceil(len / 1.5)));
        w = Math.max(w, candidate);
      });
      return { wch: w };
    });
    ws['!cols'] = widths;
    ws['!rows'] = ws['!rows'] || [];
    ws['!merges'] = ws['!merges'] || [];

    if (includeTitle) {
      ws['!merges'].push({ s: { r: 0, c: 0 }, e: { r: 0, c: maxCols - 1 } });
      ws['!rows'][0] = { hpt: 30 };
    }
    if (includeGeneratedAt) {
      const subRow = includeTitle ? 1 : 0;
      ws['!merges'].push({ s: { r: subRow, c: 0 }, e: { r: subRow, c: maxCols - 1 } });
      ws['!rows'][subRow] = { hpt: 19 };
    }
    ws['!rows'][titleOffset - 1] = { hpt: 10 };

    const lineDark = '1F2937';
    const lineSoft = 'CBD5E1';
    const white = 'FFFFFF';
    const ink = '0F172A';

    const borderBox = (color = lineSoft) => ({
      top: { style: 'thin', color: { rgb: color } },
      bottom: { style: 'thin', color: { rgb: color } },
      left: { style: 'thin', color: { rgb: color } },
      right: { style: 'thin', color: { rgb: color } },
    });

    const setCellStyle = (r, c, style) => {
      try {
        const addr = XLSX.utils.encode_cell({ r, c });
        if (!ws[addr]) ws[addr] = { t: 's', v: '' };
        ws[addr].s = style;
      } catch (e) {}
    };

    const styleTitle = {
      font: { bold: true, sz: 16, color: { rgb: white } },
      fill: { patternType: 'solid', fgColor: { rgb: '0B1F3A' } },
      alignment: { horizontal: 'center', vertical: 'center' }
    };
    const styleSub = {
      font: { italic: true, sz: 10, color: { rgb: 'DCE7F7' } },
      fill: { patternType: 'solid', fgColor: { rgb: '173659' } },
      alignment: { horizontal: 'center', vertical: 'center' }
    };
    const styleSpacer = {
      fill: { patternType: 'solid', fgColor: { rgb: white } }
    };
    const styleKvLabel = {
      font: { bold: true, sz: 11, color: { rgb: '0B1F3A' } },
      fill: { patternType: 'solid', fgColor: { rgb: 'E8F1FB' } },
      border: borderBox('BFD1E5'),
      alignment: { vertical: 'center' }
    };
    const styleKvValue = {
      font: { bold: true, sz: 11, color: { rgb: ink } },
      fill: { patternType: 'solid', fgColor: { rgb: 'F8FBFF' } },
      border: borderBox('BFD1E5'),
      alignment: { vertical: 'center' }
    };
    const styleHeader = {
      font: { bold: true, sz: 11, color: { rgb: white } },
      fill: { patternType: 'solid', fgColor: { rgb: '173659' } },
      border: borderBox(lineDark),
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true }
    };
    const makeBodyStyle = (alt = false, numeric = false) => ({
      font: { sz: 10, color: { rgb: ink } },
      fill: { patternType: 'solid', fgColor: { rgb: alt ? 'F8FAFC' : white } },
      border: borderBox(lineSoft),
      alignment: { vertical: 'center', horizontal: numeric ? 'right' : 'left', wrapText: true }
    });
    const styleTotals = {
      font: { bold: true, sz: 11, color: { rgb: ink } },
      fill: { patternType: 'solid', fgColor: { rgb: 'DCEAF8' } },
      border: borderBox('9CB7D3'),
      alignment: { vertical: 'center' }
    };
    const styleEmphasis = {
      font: { bold: true, sz: 11, color: { rgb: '052C65' } },
      fill: { patternType: 'solid', fgColor: { rgb: 'D6E9FF' } },
      border: borderBox('7AA7D9'),
      alignment: { vertical: 'center' }
    };
    const styleProfit = {
      font: { bold: true, sz: 12, color: { rgb: white } },
      fill: { patternType: 'solid', fgColor: { rgb: '14532D' } },
      border: borderBox('14532D'),
      alignment: { vertical: 'center' }
    };
    const styleLoss = {
      font: { bold: true, sz: 11, color: { rgb: '7F1D1D' } },
      fill: { patternType: 'solid', fgColor: { rgb: 'FEE2E2' } },
      border: borderBox('FCA5A5'),
      alignment: { vertical: 'center' }
    };

    for (let c = 0; c < maxCols; c++) {
      if (includeTitle) setCellStyle(0, c, styleTitle);
      if (includeGeneratedAt) setCellStyle(includeTitle ? 1 : 0, c, styleSub);
      setCellStyle(titleOffset - 1, c, styleSpacer);
    }

    const headerColCount = headerRow >= 0 ? (rows[headerRow] || []).length : 0;
    if (headerRow >= 0) {
      for (let c = 0; c < headerColCount; c++) setCellStyle(headerRow, c, styleHeader);
      ws['!autofilter'] = {
        ref: XLSX.utils.encode_range({
          s: { r: headerRow, c: 0 },
          e: { r: lastRow, c: Math.max(0, headerColCount - 1) }
        })
      };
      ws['!views'] = [{
        state: 'frozen',
        xSplit: 0,
        ySplit: headerRow + 1,
        showGridLines: false
      }];
      ws['!pageSetup'] = { orientation: headerColCount >= 7 ? 'landscape' : 'portrait', fitToWidth: 1 };
      ws['!rows'][headerRow] = { hpt: 24 };
    } else {
      ws['!views'] = [{ showGridLines: false }];
      ws['!pageSetup'] = { orientation: 'portrait', fitToWidth: 1 };
    }

    for (let r = titleOffset; r <= lastRow; r++) {
      const row = rows[r] || [];
      if (!nonEmpty(row)) {
        ws['!rows'][r] = { hpt: 8 };
        continue;
      }

      const firstText = String(row[0] || '').toLowerCase();

      if (headerRow >= 0 && r === headerRow) continue;

      if ((headerRow > -1 && r < headerRow && isKvRow(row)) || (headerRow === -1 && isKvRow(row))) {
        const labelStyle = /(profit)/.test(firstText) ? styleEmphasis : (/(negatív|veszteség)/.test(firstText) ? styleLoss : styleKvLabel);
        const valueStyle = /(profit)/.test(firstText) ? styleProfit : (/(negatív|veszteség)/.test(firstText) ? styleLoss : styleKvValue);
        setCellStyle(r, 0, labelStyle);
        setCellStyle(r, 1, valueStyle);
        const valAddr = XLSX.utils.encode_cell({ r, c: 1 });
        const valCell = ws[valAddr];
        if (valCell && typeof valCell.v === 'number') {
          if (/(huf|ft|bevétel|költség|profit|egyenleg|levon|számla|marzs)/.test(firstText)) valCell.z = '#,##0 "Ft";[Red](#,##0 "Ft")';
          else if (/(eur)/.test(firstText)) valCell.z = '#,##0.00 "EUR";[Red](#,##0.00 "EUR")';
          else if (/(stop|nap)/.test(firstText)) valCell.z = '0';
        }
        ws['!rows'][r] = { hpt: /(profit)/.test(firstText) ? 24 : 22 };
        continue;
      }

      const alt = headerRow >= 0 ? ((r - headerRow) % 2 === 0) : ((r - titleOffset) % 2 === 0);
      const headers = headerRow >= 0 ? (rows[headerRow] || []).map(h => String(h || '').toLowerCase()) : [];
      const colCount = Math.max(1, row.length);

      for (let c = 0; c < colCount; c++) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = ws[addr];
        const numeric = !!(cell && typeof cell.v === 'number');
        let style = makeBodyStyle(alt, numeric);

        if (totalsRow === r) style = /profit/.test(firstText) ? styleProfit : styleTotals;
        if (/(negatív|veszteség)/.test(firstText)) style = styleLoss;

        setCellStyle(r, c, style);

        if (!cell || typeof cell.v !== 'number') continue;
        const headerText = headers[c] || firstText;
        if (/(huf|ft|cím pénz|büntetés|hiány|levonás|kifizetendő|összeg|profit|bevétel|költség|számla|egyenleg|marzs)/.test(headerText)) {
          cell.z = '#,##0 "Ft";[Red](#,##0 "Ft")';
        } else if (/(eur)/.test(headerText)) {
          cell.z = '#,##0.00 "EUR";[Red](#,##0.00 "EUR")';
        } else if (/(liter)/.test(headerText)) {
          cell.z = '#,##0.00';
        } else if (/(stop|nap)/.test(headerText)) {
          cell.z = '0';
        }
      }
      ws['!rows'][r] = { hpt: totalsRow === r ? 24 : 21 };
    }

    return ws;
  }

  function exportXlsx(aoa, filename, sheetName='Sheet1', options={}) {
    // Profi export: cím + fagyasztás + szűrő + formátum + (ha támogatott) stílusok
    if (!window.XLSX || !XLSX?.utils) {
      exportCsv(aoa, filename);
      toast('Export', 'XLSX nem érhető el – CSV export készült.');
      return;
    }

    const wb = XLSX.utils.book_new();
    const ws = makeProSheet(aoa, sheetName, options);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);

    // cellStyles opció (ha támogatott, a stílusok biztosan beíródnak)
    try {
      XLSX.writeFile(wb, filename, { cellStyles: true, compression: true });
    } catch (e) {
      // fallback: sima mentés
      XLSX.writeFile(wb, filename);
    }
  }


  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function safeFile(name) {
    return (name || 'nev').toString()
      .replace(/[\\\/:*?"<>|]+/g, '_')
      .replace(/\s+/g, '_')
      .slice(0, 80);
  }

  // ---- Select helpers
  function populatePeopleSelect(sel, includeAll = false, includeNone = false) {
    const opts = [];
    if (includeAll) opts.push(`<option value="all">Összes</option>`);
    if (includeNone) opts.push(`<option value="none">Nincs</option>`);
    const people = [...db.people].sort((a,b) => a.name.localeCompare(b.name, 'hu'));
    opts.push(...people.map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`));
    sel.innerHTML = opts.join('');
  }

  function populateCarsSelect(sel, includeAll = false, includeNone = false) {
    const opts = [];
    if (includeAll) opts.push(`<option value="all">Összes</option>`);
    if (includeNone) opts.push(`<option value="none">Nincs</option>`);
    const cars = [...db.cars].sort((a,b) => a.plate.localeCompare(b.plate, 'hu'));
    opts.push(...cars.map(c => `<option value="${c.id}">${escapeHtml(c.plate)}${c.model ? ' – ' + escapeHtml(c.model) : ''}</option>`));
    sel.innerHTML = opts.join('');
  }

  // ---- Date overlap helpers
  function rangesOverlap(aStart, aEnd, bStart, bEnd) {
    if (!aStart || !aEnd || !bStart || !bEnd) return false;
    return !(aEnd < bStart || aStart > bEnd);
  }

  function rentalOverlaps(r, start, end) {
    return rangesOverlap(r.startDate, r.endDate, start, end);
  }

  function rentalDaysInRange(r, start, end) {
    const s = r.startDate < start ? start : r.startDate;
    const e = r.endDate > end ? end : r.endDate;
    return daysInclusive(s, e);
  }

// ---- UI state (hónapválasztó megjegyzése)
const UI_KEYS = {
  profitMonth: 'cd_ui_profit_month',
};

function getUiMonth(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return (v && /^\d{4}-\d{2}$/.test(v)) ? v : fallback;
  } catch {
    return fallback;
  }
}

function setUiMonth(key, value) {
  try {
    if (value && /^\d{4}-\d{2}$/.test(value)) localStorage.setItem(key, value);
  } catch {}
}

function addMonthsToYm(ym, delta) {
  const m = (ym || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = new Date(y, mo - 1, 1);
  d.setMonth(d.getMonth() + delta);
  const y2 = d.getFullYear();
  const m2 = String(d.getMonth() + 1).padStart(2, '0');
  return `${y2}-${m2}`;
}

  function currentMonth() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }

  // ---- HTML escape
  function escapeHtml(str) {
    return (str ?? '').toString()
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }



  // --- Startup
  document.addEventListener('DOMContentLoaded', async () => {
    try {
      db = loadDB();
      const ok = await requireAuth();
      if (ok) {
        try { await initCloudSync(); } catch (e) { /* offline */ }
        render();
      }
    } catch (e) {
      console.error(e);
    }
  });
})()
