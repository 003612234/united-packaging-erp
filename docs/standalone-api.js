// Standalone Browser Backend Adapter for GitHub Pages / Static Hosting
// When running on local server.ps1 (/api/health ok), all requests go to server.ps1.
// When hosted statically on GitHub Pages, this transparently runs the full ERP in browser localStorage.
(function (global) {
  const DB_KEY = 'upi_erp_db_v1';
  const SESS_KEY = 'upi_erp_sessions_v1';

  let modePromise = null;
  let isBrowserMode = false;

  async function detectMode() {
    if (modePromise) return modePromise;
    modePromise = (async () => {
      if (location.hostname.endsWith('github.io') || location.protocol === 'file:') {
        isBrowserMode = true;
        return 'BROWSER';
      }
      try {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 1200);
        const r = await fetch('./api/health', { signal: ctrl.signal });
        clearTimeout(tid);
        if (r.ok) {
          const j = await r.json().catch(() => null);
          if (j && j.ok) {
            isBrowserMode = false;
            return 'SERVER';
          }
        }
      } catch {}
      isBrowserMode = true;
      return 'BROWSER';
    })();
    return modePromise;
  }

  function nowStr() {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }
  function todayStr() { return nowStr().slice(0, 10); }
  function addDaysStr(days) {
    const d = new Date(Date.now() + days * 86400000);
    return d.toISOString().slice(0, 10);
  }

  async function ensureDb() {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.Users && parsed.Users.length) return parsed;
      } catch {}
    }
    const db = await buildSeedDb();
    saveDb(db);
    return db;
  }

  function saveDb(db) {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  }

  function nextSeq(db) {
    db.NextId = (db.NextId || 1000) + 1;
    return db.NextId;
  }

  function addAudit(db, userName, action, entityType, entityId, details) {
    db.AuditLogs.unshift({
      Id: nextSeq(db), UserName: userName, Action: action,
      EntityType: entityType, EntityId: entityId, Details: details, CreatedAt: nowStr()
    });
    if (db.AuditLogs.length > 500) db.AuditLogs.length = 500;
  }

  function addLedger(db, cat, refLabel, txnType, delta, bal, sourceRef, userName) {
    db.StockLedger.unshift({
      Id: nextSeq(db), StockCategory: cat, RefLabel: refLabel, TxnType: txnType,
      QtyDelta: delta, BalanceAfter: bal, SourceRef: sourceRef, CreatedByName: userName, CreatedAt: nowStr()
    });
    if (db.StockLedger.length > 1000) db.StockLedger.length = 1000;
  }

  function adjustStock(db, stage, itemName, itemId, delta, txnType, sourceRef, userName) {
    const isFin = stage === 'BOX' || stage === 'PAD';
    const list = isFin ? db.FinishedStock : db.SemiFinishedStock;
    let entry = list.find(s => s.Stage === stage && ((itemId && s.ItemId === itemId) || (s.ItemName || '').toLowerCase() === (itemName || '').toLowerCase()));
    if (!entry) {
      entry = { Id: nextSeq(db), ItemName: itemName, ItemId: itemId || null, Stage: stage, Qty: 0, UpdatedAt: nowStr() };
      list.push(entry);
    }
    entry.Qty = Math.max(0, entry.Qty + delta);
    entry.UpdatedAt = nowStr();
    addLedger(db, stage, itemName, txnType, delta, entry.Qty, sourceRef, userName);
    return entry;
  }

  async function buildSeedDb() {
    const db = {
      NextId: 1000,
      Settings: {
        EditWindowDays: 2, WasteAlertPct: 5.0,
        CompanyName: 'United Packaging Industries', CompanyGstin: '29AAAFU2674G2ZZ', GeminiApiKey: ''
      },
      Users: [], Parties: [], Items: [], Reels: [],
      SemiFinishedStock: [], FinishedStock: [], StockLedger: [],
      PurchaseOrders: [], WorkOrders: [], CorrugationLogs: [], MachineLogs: [],
      PurchaseBills: [], Dispatches: [], SaleBills: [], EditRequests: [], AuditLogs: []
    };

    const specs = [
      ['Krishna (Owner)', 'owner', '1234', 'OWNER_ADMIN', 'Owner / Admin', ['ALL', 'ADMIN_PANEL', 'PROD_HEAD', 'MACHINES', 'DISPATCH', 'ACCOUNTS', 'STOCK', 'EXPORT_EXCEL']],
      ['Ramesh (Prod. Head)', 'prodhead', '1111', 'PRODUCTION_HEAD', 'Production Head', ['PROD_HEAD', 'PO_VIEW', 'EXECUTE_WO', 'CONFIRM_FINAL', 'STOCK_VIEW', 'EXPORT_EXCEL']],
      ['Suresh (Corrugation)', 'corrugation', '2222', 'OP_CORRUGATION', 'Corrugation Operator', ['MACHINE_CORRUGATION', 'REEL_VIEW']],
      ['Mahesh (Pasting)', 'pasting', '2222', 'OP_PASTING', 'Pasting Operator', ['MACHINE_PASTING']],
      ['Dinesh (Rotary)', 'rotary', '2222', 'OP_ROTARY', 'Rotary Operator', ['MACHINE_ROTARY']],
      ['Mukesh (Printing)', 'printing', '2222', 'OP_PRINTING', 'Printing Operator', ['MACHINE_PRINTING']],
      ['Rajesh (Slotting)', 'slotting', '2222', 'OP_SLOTTING', 'Slotting Operator', ['MACHINE_SLOTTING']],
      ['Naresh (Die Cutting)', 'diecutting', '2222', 'OP_DIE_CUTTING', 'Die Cutting Operator', ['MACHINE_DIE_CUTTING']],
      ['Ganesh (Pinning)', 'pinning', '2222', 'OP_PINNING', 'Pinning Operator', ['MACHINE_PINNING']],
      ['Vikash (Hand Gluing)', 'handgluing', '2222', 'OP_HAND_GLUING', 'Hand Gluing Operator', ['MACHINE_HAND_GLUING']],
      ['Anil (Prod. Assistant)', 'assistant', '3333', 'PRODUCTION_ASSISTANT', 'Production Assistant', ['DISPATCH', 'PO_VIEW', 'STOCK_VIEW']],
      ['Pooja (Accounts)', 'accounts', '4444', 'ACCOUNTS', 'Accounts & Billing', ['ACCOUNTS', 'PO_VIEW', 'EXPORT_EXCEL']],
      ['Manoj (Stock Manager)', 'stock', '5555', 'STOCK_MANAGER', 'Stock Manager', ['STOCK', 'PURCHASE_ENTRY', 'SALE_ENTRY', 'ADD_PEOPLE', 'AI_UPLOAD', 'EXPORT_EXCEL', 'PO_VIEW']]
    ];
    for (const s of specs) {
      db.Users.push({
        Id: nextSeq(db), Name: s[0], Username: s[1], Pin: s[2], RoleCode: s[3], RoleName: s[4],
        Permissions: s[5], IsActive: true, CreatedAt: nowStr()
      });
    }

    // Load opening_stock.json
    try {
      const r = await fetch('./data/opening_stock.json');
      if (r.ok) {
        const sheets = await r.json();
        if (sheets['Reel Stock']) {
          let curGsm = 180, curDeckle = 100, curBf = 18, curGrade = 'Bf';
          const rx = /^(\d+)\s*G\s+([\d.]+)\s*cm\s+(\d+)\s*([A-Za-z]+)/i;
          for (const row of sheets['Reel Stock']) {
            const part = String(row.A || '').trim();
            if (!part || part === 'Particulars' || part === 'Grand Total' || part === 'Total' || /Deckle$/i.test(part)) continue;
            const m = part.match(rx);
            if (m) {
              curGsm = +m[1]; curDeckle = +m[2]; curBf = +m[3]; curGrade = m[4];
              continue;
            }
            const qty = +row.B || 0, rate = +row.C || 0, val = +row.D || 0;
            if (qty <= 0) continue;
            const toks = part.split(/\s+/);
            const reelNo = toks[toks.length - 1] || part;
            const isBit = /bit/i.test(part) || qty < 180;
            db.Reels.push({
              Id: nextSeq(db), ReelNo: reelNo, Particulars: part, Gsm: curGsm, DeckleCm: curDeckle,
              Bf: curBf, Grade: curGrade, InitialWeightKg: qty, CurrentWeightKg: qty, RatePerKg: rate,
              Value: val > 0 ? val : +(qty * rate).toFixed(2), IsBitReel: isBit, Status: 'AVAILABLE'
            });
          }
        }
        const imp = (sheet, stage, target, hdr) => {
          for (const row of (sheets[sheet] || [])) {
            const name = String(row.A || '').trim();
            if (!name || name === hdr || name === 'Total' || name === 'Grand Total') continue;
            target.push({ Id: nextSeq(db), ItemName: name, Stage: stage, Qty: Math.round(+row.B || 0), UpdatedAt: nowStr() });
          }
        };
        imp('2 Ply Stock', '2_PLY', db.SemiFinishedStock, '2 Ply Sheets');
        imp('Paper Stock', 'PAPER_SHEET', db.SemiFinishedStock, 'Paper Sheet');
        imp('Corrugated Board Stock', 'CORRUGATED_BOARD', db.SemiFinishedStock, 'Corrugated Boards');
        imp('Box Stock', 'BOX', db.FinishedStock, 'Boxes (Final Items)');
        imp('Pads Stock', 'PAD', db.FinishedStock, 'Pads (Final Items)');
      }
    } catch {}

    const newRain = { Id: nextSeq(db), Name: 'New Rain (Bangalore) Paper Agencies Pvt Ltd', PartyType: 'SUPPLIER', Gstin: '29AAGCS8351P1ZH' };
    const andromeda = { Id: nextSeq(db), Name: 'Andromeda Packaging Private Limited - Unit 2', PartyType: 'BOTH', Gstin: '29AABCA4339C1ZZ' };
    const gemPaints = { Id: nextSeq(db), Name: 'Gem Paints Pvt Ltd', PartyType: 'CUSTOMER', Gstin: '29AABCG1234D1Z5' };
    const coopoliva = { Id: nextSeq(db), Name: 'Coopoliva Foods India', PartyType: 'CUSTOMER', Gstin: '29AACCC5678E1Z2' };
    const toyota = { Id: nextSeq(db), Name: 'Toyota Kirloskar Suppliers', PartyType: 'CUSTOMER', Gstin: '29AAACT9876F1Z9' };
    db.Parties.push(newRain, andromeda, gemPaints, coopoliva, toyota);

    const items = [
      { Id: nextSeq(db), ItemCode: 'GEM-4X4', ItemName: 'Gem Paint 4X4 Ltr Box', Category: 'BOX', CustomerId: gemPaints.Id, Ply: 5, DeckleCm: 70, CuttingSizeCm: 156, BoardSizeLabel: '70x156', UpsPerBoard: 1, DefaultGsm: 150, DefaultBf: 18, MachineRoute: ['CORRUGATION', 'PASTING', 'ROTARY', 'PRINTING', 'SLOTTING', 'PINNING'], DefaultSaleType: 'REGULAR', HsnCode: '48191010', GstRate: 5 },
      { Id: nextSeq(db), ItemCode: 'GEM-8X500', ItemName: 'Gem Paint 8X500 Ml Box', Category: 'BOX', CustomerId: gemPaints.Id, Ply: 3, DeckleCm: 77, CuttingSizeCm: 112, BoardSizeLabel: '77x112', UpsPerBoard: 2, DefaultGsm: 120, DefaultBf: 18, MachineRoute: ['CORRUGATION', 'PASTING', 'ROTARY', 'PRINTING', 'PINNING'], DefaultSaleType: 'REGULAR', HsnCode: '48191010', GstRate: 5 },
      { Id: nextSeq(db), ItemCode: 'COOP-720', ItemName: 'Coopliva Ghr Salt 720 Ml Box', Category: 'BOX', CustomerId: coopoliva.Id, Ply: 3, DeckleCm: 90, CuttingSizeCm: 144, BoardSizeLabel: '90x144', UpsPerBoard: 2, DefaultGsm: 120, DefaultBf: 18, MachineRoute: ['CORRUGATION', 'PASTING', 'ROTARY', 'HAND_GLUING'], DefaultSaleType: 'REGULAR', HsnCode: '48191010', GstRate: 5 },
      { Id: nextSeq(db), ItemCode: 'COOP-1415', ItemName: 'Coopliva Ghr Pick 1415 Ml Box', Category: 'BOX', CustomerId: coopoliva.Id, Ply: 3, DeckleCm: 91, CuttingSizeCm: 135, BoardSizeLabel: '91x135', UpsPerBoard: 1, DefaultGsm: 140, DefaultBf: 18, MachineRoute: ['CORRUGATION', 'PASTING', 'ROTARY', 'HAND_GLUING'], DefaultSaleType: 'REGULAR', HsnCode: '48191010', GstRate: 5 },
      { Id: nextSeq(db), ItemCode: 'PAD-1102', ItemName: '1102 Pad', Category: 'PAD', CustomerId: andromeda.Id, Ply: 5, DeckleCm: 95, CuttingSizeCm: 116, BoardSizeLabel: '95x116', UpsPerBoard: 1, DefaultGsm: 150, DefaultBf: 18, MachineRoute: ['CORRUGATION', 'PASTING', 'DIE_CUTTING', 'PINNING'], DefaultSaleType: 'REGULAR', HsnCode: '48191010', GstRate: 5 },
      { Id: nextSeq(db), ItemCode: 'JW-629', ItemName: 'Toyota 629 (Job Work)', Category: 'BOX', CustomerId: andromeda.Id, Ply: 3, DeckleCm: 90, CuttingSizeCm: 144, BoardSizeLabel: '90x144', UpsPerBoard: 1, DefaultGsm: 120, DefaultBf: 18, MachineRoute: ['ROTARY', 'HAND_GLUING'], DefaultSaleType: 'JOB_WORK', HsnCode: '998832', GstRate: 18 }
    ];
    db.Items.push(...items);

    const po1Id = nextSeq(db);
    db.PurchaseOrders.push({
      Id: po1Id, PoNumber: 'PO/GEM/2627/014', CustomerId: gemPaints.Id, CustomerName: gemPaints.Name,
      PoDate: todayStr(), DueDate: addDaysStr(3), OrderType: 'REGULAR', Status: 'OPEN',
      Items: [
        { Id: nextSeq(db), PoId: po1Id, ItemId: items[0].Id, ItemName: items[0].ItemName, OrderedQty: 1500, Rate: 32.5, ProducedQty: 0, DispatchedQty: 0 },
        { Id: nextSeq(db), PoId: po1Id, ItemId: items[1].Id, ItemName: items[1].ItemName, OrderedQty: 1000, Rate: 21.0, ProducedQty: 0, DispatchedQty: 0 }
      ]
    });
    const po2Id = nextSeq(db);
    db.PurchaseOrders.push({
      Id: po2Id, PoNumber: 'PO/AND/2627/089', CustomerId: andromeda.Id, CustomerName: andromeda.Name,
      PoDate: todayStr(), DueDate: addDaysStr(2), OrderType: 'JOB_WORK', Status: 'OPEN',
      Items: [{ Id: nextSeq(db), PoId: po2Id, ItemId: items[5].Id, ItemName: items[5].ItemName, OrderedQty: 6000, Rate: 0.5, ProducedQty: 0, DispatchedQty: 0 }]
    });
    const po3Id = nextSeq(db);
    db.PurchaseOrders.push({
      Id: po3Id, PoNumber: 'PO/COOP/2627/041', CustomerId: coopoliva.Id, CustomerName: coopoliva.Name,
      PoDate: todayStr(), DueDate: addDaysStr(4), OrderType: 'REGULAR', Status: 'OPEN',
      Items: [{ Id: nextSeq(db), PoId: po3Id, ItemId: items[2].Id, ItemName: items[2].ItemName, OrderedQty: 4500, Rate: 19.85, ProducedQty: 0, DispatchedQty: 0 }]
    });

    addAudit(db, 'System', 'SEED', 'DATABASE', 1, 'Seeded GitHub Pages browser database from opening_stock.json');
    return db;
  }

  function sanitizeUser(u) {
    return {
      id: u.Id, name: u.Name, username: u.Username, roleCode: u.RoleCode, roleName: u.RoleName,
      permissions: u.Permissions, isActive: u.IsActive, createdByUserId: u.CreatedByUserId || null, createdAt: u.CreatedAt
    };
  }
  function hasAny(u, ...codes) {
    if (!u || !u.Permissions) return false;
    if (u.Permissions.includes('ALL')) return true;
    return codes.some(c => u.Permissions.includes(c));
  }
  function findStockQty(db, stage, itemName, itemId) {
    const list = (stage === 'BOX' || stage === 'PAD') ? db.FinishedStock : db.SemiFinishedStock;
    const hit = list.find(s => s.Stage === stage && ((itemId && s.ItemId === itemId) || (s.ItemName || '').toLowerCase() === (itemName || '').toLowerCase()));
    return hit ? hit.Qty : 0;
  }
  function nextAfter(route, cur) {
    if (!route || !route.length) return '';
    const idx = route.indexOf(cur);
    return (idx >= 0 && idx + 1 < route.length) ? route[idx + 1] : '';
  }
  function advanceStage(wo) {
    const next = nextAfter(wo.MachineRoute, wo.CurrentStage);
    if (!next) { wo.CurrentStage = 'FINAL_CONFIRM'; wo.Status = 'AWAITING_FINAL_CONFIRM'; }
    else { wo.CurrentStage = next; }
  }

  function fail(status, msg, extra) {
    const err = new Error(msg);
    err.status = status;
    err.data = Object.assign({ error: msg }, extra || {});
    throw err;
  }

  async function handleApi(path, opts = {}) {
    const method = (opts.method || 'GET').toUpperCase();
    const body = opts.body ? JSON.parse(opts.body) : {};
    const headers = opts.headers || {};
    const db = await ensureDb();
    const sessions = JSON.parse(localStorage.getItem(SESS_KEY) || '{}');

    if (path === '/api/health' && method === 'GET') return { ok: true, company: db.Settings.CompanyName, mode: 'BROWSER' };
    if (path === '/api/demo-users' && method === 'GET') {
      return { users: db.Users.filter(u => u.IsActive).map(u => ({ username: u.Username, name: u.Name, roleCode: u.RoleCode, roleName: u.RoleName })) };
    }
    if (path === '/api/login' && method === 'POST') {
      const u = db.Users.find(x => x.IsActive && x.Username.toLowerCase() === (body.username || '').trim().toLowerCase() && x.Pin === (body.pin || '').trim());
      if (!u) fail(401, 'Invalid username or PIN');
      const token = 'br_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      sessions[token] = u.Id;
      localStorage.setItem(SESS_KEY, JSON.stringify(sessions));
      return { token, user: sanitizeUser(u) };
    }

    const tok = headers['X-Auth-Token'] || '';
    const me = sessions[tok] ? db.Users.find(u => u.Id === sessions[tok] && u.IsActive) : null;
    if (!me) fail(401, 'Unauthorized. Please login.');

    if (path === '/api/logout' && method === 'POST') {
      delete sessions[tok];
      localStorage.setItem(SESS_KEY, JSON.stringify(sessions));
      return { ok: true };
    }
    if (path === '/api/me' && method === 'GET') return { user: sanitizeUser(me) };

    if (path === '/api/progress' && method === 'GET') {
      let pendingPOs = 0, totalOrdered = 0, totalProduced = 0, totalDispatched = 0;
      for (const po of db.PurchaseOrders) {
        if (po.Status !== 'COMPLETED') pendingPOs++;
        for (const l of po.Items) { totalOrdered += l.OrderedQty; totalProduced += l.ProducedQty; totalDispatched += l.DispatchedQty; }
      }
      const q = { CORRUGATION: 0, PASTING: 0, ROTARY: 0, PRINTING: 0, SLOTTING: 0, DIE_CUTTING: 0, PINNING: 0, HAND_GLUING: 0, FINAL_CONFIRM: 0, COMPLETED: 0 };
      for (const wo of db.WorkOrders) if (q[wo.CurrentStage] != null) q[wo.CurrentStage]++;
      let totalReelKg = 0, bitReelCount = 0;
      for (const r of db.Reels) if (r.Status === 'AVAILABLE') { totalReelKg += r.CurrentWeightKg; if (r.IsBitReel) bitReelCount++; }
      return {
        pendingPOs, totalOrdered, totalProduced, totalDispatched, stageQueueCounts: q,
        totalReelKg: +totalReelKg.toFixed(1), bitReelCount,
        wasteAlerts: db.MachineLogs.filter(m => m.HighWasteAlert).length,
        pendingBilling: db.Dispatches.filter(d => d.BillingStatus === 'PENDING').length,
        pendingEditRequests: db.EditRequests.filter(e => e.Status === 'PENDING').length,
        activeWorkOrders: db.WorkOrders.filter(w => w.Status !== 'CONFIRMED').length
      };
    }

    if (path === '/api/masters' && method === 'GET') {
      return {
        items: db.Items, parties: db.Parties,
        settings: { editWindowDays: db.Settings.EditWindowDays, wasteAlertPct: db.Settings.WasteAlertPct, companyName: db.Settings.CompanyName, companyGstin: db.Settings.CompanyGstin, hasGeminiKey: !!db.Settings.GeminiApiKey }
      };
    }

    if (path === '/api/masters/items' && method === 'POST') {
      if (!hasAny(me, 'ALL', 'PROD_HEAD', 'STOCK')) fail(403, 'Access denied');
      const it = {
        Id: nextSeq(db), ItemCode: body.itemCode || '', ItemName: body.itemName,
        Category: body.category || 'BOX', CustomerId: +body.customerId || 0,
        Ply: +body.ply || 3, DeckleCm: +body.deckleCm || 90, CuttingSizeCm: +body.cuttingSizeCm || 144,
        BoardSizeLabel: body.boardSizeLabel || '', UpsPerBoard: +body.upsPerBoard || 1,
        DefaultGsm: +body.defaultGsm || 140, DefaultBf: +body.defaultBf || 18,
        MachineRoute: (body.machineRoute && body.machineRoute.length) ? body.machineRoute : ['CORRUGATION', 'PASTING', 'ROTARY', 'PINNING'],
        DefaultSaleType: body.defaultSaleType || 'REGULAR',
        HsnCode: body.defaultSaleType === 'JOB_WORK' ? '998832' : '48191010',
        GstRate: body.defaultSaleType === 'JOB_WORK' ? 18 : 5
      };
      it.ItemCode = it.ItemCode || ('ITM-' + it.Id);
      db.Items.push(it);
      addAudit(db, me.Name, 'CREATE', 'ITEM', it.Id, 'Created item recipe: ' + it.ItemName);
      saveDb(db);
      return { item: it };
    }

    if (path === '/api/pos' && method === 'GET') {
      const pos = db.PurchaseOrders.map(po => ({
        id: po.Id, poNumber: po.PoNumber, customerId: po.CustomerId, customerName: po.CustomerName,
        poDate: po.PoDate, dueDate: po.DueDate, orderType: po.OrderType, status: po.Status,
        items: po.Items.map(l => ({
          id: l.Id, poId: l.PoId, itemId: l.ItemId, itemName: l.ItemName,
          orderedQty: l.OrderedQty, producedQty: l.ProducedQty, dispatchedQty: l.DispatchedQty,
          pendingQty: Math.max(0, l.OrderedQty - l.DispatchedQty), rate: l.Rate,
          readyBoardStock: findStockQty(db, 'CORRUGATED_BOARD', l.ItemName, l.ItemId),
          twoPlyStock: findStockQty(db, '2_PLY', l.ItemName, l.ItemId),
          paperStock: findStockQty(db, 'PAPER_SHEET', l.ItemName, l.ItemId),
          finishedStock: findStockQty(db, 'BOX', l.ItemName, l.ItemId) + findStockQty(db, 'PAD', l.ItemName, l.ItemId)
        }))
      }));
      return { pos, workOrders: db.WorkOrders };
    }

    if (path === '/api/pos' && method === 'POST') {
      if (!hasAny(me, 'ALL', 'PROD_HEAD', 'STOCK')) fail(403, 'Access denied');
      const cust = db.Parties.find(p => p.Id === +body.customerId);
      const item = db.Items.find(i => i.Id === +body.itemId);
      if (!cust || !item || +body.orderedQty <= 0) fail(400, 'Valid customer, item and qty required');
      const poId = nextSeq(db);
      const po = {
        Id: poId, PoNumber: body.poNumber || ('PO/' + todayStr().slice(5).replace('-', '') + '/' + nextSeq(db)),
        CustomerId: cust.Id, CustomerName: cust.Name, PoDate: todayStr(),
        DueDate: body.dueDate || addDaysStr(3), OrderType: body.orderType || item.DefaultSaleType, Status: 'OPEN',
        Items: [{ Id: nextSeq(db), PoId: poId, ItemId: item.Id, ItemName: item.ItemName, OrderedQty: +body.orderedQty, Rate: +body.rate || 20, ProducedQty: 0, DispatchedQty: 0 }]
      };
      db.PurchaseOrders.unshift(po);
      addAudit(db, me.Name, 'CREATE', 'PO', po.Id, 'Created PO ' + po.PoNumber);
      saveDb(db);
      return { po };
    }

    if (path === '/api/work-orders/execute' && method === 'POST') {
      if (!hasAny(me, 'ALL', 'PROD_HEAD', 'EXECUTE_WO')) fail(403, 'Only Production Head or Owner can execute work orders.');
      const po = db.PurchaseOrders.find(p => p.Id === +body.poId);
      const line = po ? po.Items.find(l => l.Id === +body.poLineItemId) : null;
      if (!po || !line || +body.targetQty <= 0) fail(400, 'Invalid PO line or target qty');
      const item = db.Items.find(i => i.Id === line.ItemId);
      const route = (item && item.MachineRoute.length) ? [...item.MachineRoute] : ['CORRUGATION', 'PASTING', 'ROTARY', 'PINNING'];
      let startStage = route[0];
      if (+body.useReadyBoardQty > 0) {
        adjustStock(db, 'CORRUGATED_BOARD', line.ItemName, line.ItemId, -(+body.useReadyBoardQty), 'CONSUME', po.PoNumber, me.Name);
        if (body.skipToDownstream || +body.useReadyBoardQty >= +body.targetQty) startStage = nextAfter(route, 'PASTING') || route[route.length - 1];
      } else if (+body.use2PlyQty > 0) {
        adjustStock(db, '2_PLY', line.ItemName, line.ItemId, -(+body.use2PlyQty), 'CONSUME', po.PoNumber, me.Name);
        if (route.includes('PASTING')) startStage = 'PASTING';
      }
      const wo = {
        Id: nextSeq(db), WoNumber: 'WO-' + todayStr().slice(5).replace('-', '') + '-' + nextSeq(db),
        PoId: po.Id, PoNumber: po.PoNumber, PoLineItemId: line.Id, ItemId: line.ItemId, ItemName: line.ItemName,
        CustomerName: po.CustomerName, PlannedDate: todayStr(), TargetQty: +body.targetQty,
        UseReadyBoardQty: +body.useReadyBoardQty || 0, Use2PlyQty: +body.use2PlyQty || 0,
        MachineRoute: route, CurrentStage: startStage, Status: 'IN_PRODUCTION', ExecutedByName: me.Name,
        FinalConfirmedQty: 0, FinalConfirmedByName: '', FinalConfirmedAt: ''
      };
      po.Status = 'IN_PROGRESS';
      db.WorkOrders.unshift(wo);
      addAudit(db, me.Name, 'EXECUTE', 'WORK_ORDER', wo.Id, `Executed ${wo.WoNumber} -> ${startStage}`);
      saveDb(db);
      return { workOrder: wo };
    }

    if (path === '/api/work-orders/confirm-final' && method === 'POST') {
      if (!hasAny(me, 'ALL', 'PROD_HEAD', 'CONFIRM_FINAL')) fail(403, 'Only Production Head or Owner can confirm final qty.');
      const wo = db.WorkOrders.find(w => w.Id === +body.workOrderId);
      if (!wo || +body.confirmedQty <= 0) fail(400, 'Valid work order and confirmed qty required');
      wo.FinalConfirmedQty = +body.confirmedQty;
      wo.FinalConfirmedByName = me.Name;
      wo.FinalConfirmedAt = nowStr();
      wo.Status = 'CONFIRMED';
      wo.CurrentStage = 'COMPLETED';
      const item = db.Items.find(i => i.Id === wo.ItemId);
      const finStage = (item && item.Category === 'PAD') ? 'PAD' : 'BOX';
      adjustStock(db, finStage, wo.ItemName, wo.ItemId, wo.FinalConfirmedQty, 'PRODUCE', wo.WoNumber, me.Name);
      const po = db.PurchaseOrders.find(p => p.Id === wo.PoId);
      const line = po ? po.Items.find(l => l.Id === wo.PoLineItemId) : null;
      if (line) line.ProducedQty += wo.FinalConfirmedQty;
      addAudit(db, me.Name, 'FINAL_CONFIRM', 'WORK_ORDER', wo.Id, `Confirmed ${wo.WoNumber} qty ${wo.FinalConfirmedQty}`);
      saveDb(db);
      return { workOrder: wo };
    }

    if (path === '/api/machines/corrugation/queue' && method === 'GET') {
      const wos = db.WorkOrders.filter(w => w.Status === 'IN_PRODUCTION' && w.CurrentStage === 'CORRUGATION').map(wo => {
        const rec = db.Items.find(i => i.Id === wo.ItemId);
        const td = rec ? rec.DeckleCm : 0, tg = rec ? rec.DefaultGsm : 0, tb = rec ? rec.DefaultBf : 0;
        const suggested = db.Reels.filter(r => r.Status === 'AVAILABLE' && r.CurrentWeightKg > 0 && (td <= 0 || Math.abs(r.DeckleCm - td) <= 5))
          .sort((a, b) => {
            if (a.IsBitReel !== b.IsBitReel) return a.IsBitReel ? -1 : 1;
            const sa = (Math.abs(a.DeckleCm - td) < 0.6 ? 4 : 0) + (a.Gsm === tg ? 2 : 0) + (a.Bf === tb ? 1 : 0);
            const sb = (Math.abs(b.DeckleCm - td) < 0.6 ? 4 : 0) + (b.Gsm === tg ? 2 : 0) + (b.Bf === tb ? 1 : 0);
            return sb - sa || a.CurrentWeightKg - b.CurrentWeightKg;
          }).slice(0, 12);
        return { workOrder: wo, recipe: rec, suggestedReels: suggested };
      });
      return { queue: wos, availableReels: db.Reels.filter(r => r.Status === 'AVAILABLE' && r.CurrentWeightKg > 0), recentLogs: db.CorrugationLogs, editWindowDays: db.Settings.EditWindowDays };
    }

    if (path === '/api/machines/corrugation/log' && method === 'POST') {
      if (!hasAny(me, 'ALL', 'MACHINE_CORRUGATION', 'PROD_HEAD')) fail(403, 'Access denied');
      const wo = db.WorkOrders.find(w => w.Id === +body.workOrderId);
      if (!wo) fail(400, 'Work Order not found');
      let reel = null;
      if (body.isManualReel) {
        const wt = +body.manualWeightKg || +body.consumedWeightKg;
        reel = {
          Id: nextSeq(db), ReelNo: body.manualReelNo || ('M-' + nextSeq(db)), Particulars: 'Manual Operator Entry',
          Gsm: +body.gsm || 140, DeckleCm: +body.deckleCm || 90, Bf: +body.bf || 18, Grade: 'Bf',
          InitialWeightKg: wt, CurrentWeightKg: wt, RatePerKg: 40, Value: wt * 40, IsBitReel: false, Status: 'AVAILABLE'
        };
        db.Reels.unshift(reel);
      } else {
        reel = db.Reels.find(r => r.Id === +body.reelId);
      }
      if (!reel) fail(400, 'Reel not found');
      const consumed = +body.consumedWeightKg;
      if (consumed <= 0 || consumed > reel.CurrentWeightKg + 0.01) fail(400, `Consumed weight must be 1..${reel.CurrentWeightKg} kg`);
      reel.CurrentWeightKg = +(reel.CurrentWeightKg - consumed).toFixed(2);
      reel.Value = +(reel.CurrentWeightKg * reel.RatePerKg).toFixed(2);
      if (reel.CurrentWeightKg <= 0.5) { reel.CurrentWeightKg = 0; reel.Status = 'EXHAUSTED'; } else { reel.IsBitReel = true; }
      addLedger(db, 'REEL', `Reel ${reel.ReelNo}`, 'CONSUME', -consumed, reel.CurrentWeightKg, wo.WoNumber, me.Name);
      if (+body.twoPlyQty > 0) adjustStock(db, '2_PLY', wo.ItemName, wo.ItemId, +body.twoPlyQty, 'PRODUCE', wo.WoNumber, me.Name);
      if (+body.paperSheetQty > 0) adjustStock(db, 'PAPER_SHEET', wo.ItemName, wo.ItemId, +body.paperSheetQty, 'PRODUCE', wo.WoNumber, me.Name);
      const log = {
        Id: nextSeq(db), WorkOrderId: wo.Id, WoNumber: wo.WoNumber, ItemName: wo.ItemName, OperatorId: me.Id, OperatorName: me.Name,
        LogDate: todayStr(), ReelId: reel.Id, ReelNo: reel.ReelNo, Gsm: reel.Gsm, DeckleCm: reel.DeckleCm, Bf: reel.Bf,
        CuttingSizeCm: +body.cuttingSizeCm || 0, ConsumedWeightKg: consumed, BitReelRemainingKg: reel.CurrentWeightKg,
        TwoPlyQty: +body.twoPlyQty || 0, PaperSheetQty: +body.paperSheetQty || 0, WasteKg: +body.wasteKg || 0, IsManualReel: !!body.isManualReel, CreatedAt: nowStr()
      };
      db.CorrugationLogs.unshift(log);
      if (body.forwardToNext) advanceStage(wo);
      addAudit(db, me.Name, 'CORRUGATION_ENTRY', 'WORK_ORDER', wo.Id, `Reel ${reel.ReelNo}: -${consumed}kg`);
      saveDb(db);
      return { log, workOrder: wo };
    }

    if (path.startsWith('/api/machines/stage/') && method === 'GET') {
      const code = path.slice('/api/machines/stage/'.length).toUpperCase();
      const q = db.WorkOrders.filter(w => w.Status === 'IN_PRODUCTION' && w.CurrentStage === code).map(wo => {
        const prev = db.MachineLogs.find(l => l.WorkOrderId === wo.Id && l.OutputQty > 0) || db.CorrugationLogs.find(c => c.WorkOrderId === wo.Id && c.TwoPlyQty > 0);
        return {
          workOrder: wo, recipe: db.Items.find(i => i.Id === wo.ItemId),
          suggestedInputQty: prev ? (prev.OutputQty || prev.TwoPlyQty) : wo.TargetQty,
          twoPlyStock: findStockQty(db, '2_PLY', wo.ItemName, wo.ItemId),
          paperStock: findStockQty(db, 'PAPER_SHEET', wo.ItemName, wo.ItemId)
        };
      });
      return { machineCode: code, queue: q, recentLogs: db.MachineLogs.filter(l => l.MachineCode === code), editWindowDays: db.Settings.EditWindowDays, wasteAlertPct: db.Settings.WasteAlertPct };
    }

    if (path.startsWith('/api/machines/stage/') && method === 'POST') {
      const code = path.slice('/api/machines/stage/'.length).toUpperCase();
      if (!hasAny(me, 'ALL', 'PROD_HEAD', 'MACHINE_' + code)) fail(403, 'Access denied for ' + code);
      const wo = db.WorkOrders.find(w => w.Id === +body.workOrderId);
      if (!wo) fail(400, 'Work Order not found');
      const inQ = +body.inputQty || 0, outQ = +body.outputQty || 0, wasteQ = +body.wasteQty || 0;
      const highWaste = inQ > 0 && (wasteQ * 100 / inQ) > db.Settings.WasteAlertPct;
      if (code === 'PASTING' && outQ > 0) {
        const u2 = Math.min(outQ, findStockQty(db, '2_PLY', wo.ItemName, wo.ItemId));
        if (u2 > 0) adjustStock(db, '2_PLY', wo.ItemName, wo.ItemId, -u2, 'CONSUME', wo.WoNumber, me.Name);
        const up = Math.min(outQ, findStockQty(db, 'PAPER_SHEET', wo.ItemName, wo.ItemId));
        if (up > 0) adjustStock(db, 'PAPER_SHEET', wo.ItemName, wo.ItemId, -up, 'CONSUME', wo.WoNumber, me.Name);
        adjustStock(db, 'CORRUGATED_BOARD', wo.ItemName, wo.ItemId, outQ, 'PRODUCE', wo.WoNumber, me.Name);
      } else if (code === 'ROTARY' && inQ > 0) {
        const curBd = findStockQty(db, 'CORRUGATED_BOARD', wo.ItemName, wo.ItemId);
        if (curBd > 0) adjustStock(db, 'CORRUGATED_BOARD', wo.ItemName, wo.ItemId, -Math.min(inQ, curBd), 'CONSUME', wo.WoNumber, me.Name);
      }
      const log = {
        Id: nextSeq(db), WorkOrderId: wo.Id, WoNumber: wo.WoNumber, ItemName: wo.ItemName, MachineCode: code,
        OperatorId: me.Id, OperatorName: me.Name, LogDate: todayStr(), BoardSize: body.boardSize || '', Ply: +body.ply || 3,
        InputQty: inQ, OutputQty: outQ, WasteQty: wasteQ, UpsMultiplier: +body.upsMultiplier || 1, HighWasteAlert: highWaste, Notes: body.notes || '', CreatedAt: nowStr()
      };
      db.MachineLogs.unshift(log);
      if (body.forwardToNext) advanceStage(wo);
      addAudit(db, me.Name, code + '_ENTRY', 'WORK_ORDER', wo.Id, `${code}: In ${inQ}, Out ${outQ}, Waste ${wasteQ}`);
      saveDb(db);
      return { log, workOrder: wo };
    }

    if (path === '/api/machines/log/edit' && method === 'POST') {
      const log = db.MachineLogs.find(l => l.Id === +body.logId);
      if (!log) fail(404, 'Log not found');
      const ageDays = (new Date(todayStr()) - new Date(log.LogDate)) / 86400000;
      if (me.RoleCode !== 'OWNER_ADMIN' && ageDays > db.Settings.EditWindowDays) {
        fail(403, `Edit window (${db.Settings.EditWindowDays} days) expired. Request sent to Owner.`, { requiresEditRequest: true });
      }
      log.OutputQty = +body.outputQty;
      log.WasteQty = +body.wasteQty;
      addAudit(db, me.Name, 'EDIT_LOG', 'MACHINE_LOG', log.Id, `Edited ${log.MachineCode} Out=${log.OutputQty}`);
      saveDb(db);
      return { log };
    }

    if (path === '/api/dispatch/queue' && method === 'GET') {
      return { confirmedWorkOrders: db.WorkOrders.filter(w => w.Status === 'CONFIRMED'), pos: db.PurchaseOrders, dispatches: db.Dispatches, finishedStock: db.FinishedStock };
    }
    if (path === '/api/dispatch/confirm' && method === 'POST') {
      if (!hasAny(me, 'ALL', 'DISPATCH', 'PROD_HEAD')) fail(403, 'Access denied');
      const po = db.PurchaseOrders.find(p => p.Id === +body.poId);
      const line = po ? po.Items.find(l => l.Id === +body.poLineItemId) : null;
      if (!po || !line || +body.dispatchedQty <= 0) fail(400, 'Valid PO item & dispatch qty required');
      const item = db.Items.find(i => i.Id === line.ItemId);
      adjustStock(db, (item && item.Category === 'PAD') ? 'PAD' : 'BOX', line.ItemName, line.ItemId, -(+body.dispatchedQty), 'DISPATCH', po.PoNumber, me.Name);
      line.DispatchedQty += +body.dispatchedQty;
      po.Status = po.Items.every(l => l.DispatchedQty >= l.OrderedQty) ? 'COMPLETED' : 'PARTIAL';
      const disp = {
        Id: nextSeq(db), DispatchNo: 'DC/' + todayStr().slice(5).replace('-', '') + '/' + nextSeq(db),
        PoId: po.Id, PoNumber: po.PoNumber, PoLineItemId: line.Id, WorkOrderId: body.workOrderId || null,
        ItemId: line.ItemId, ItemName: line.ItemName, CustomerId: po.CustomerId, CustomerName: po.CustomerName,
        DispatchedQty: +body.dispatchedQty, VehicleNo: body.vehicleNo || '', DispatchDate: todayStr(),
        OrderType: po.OrderType, ConfirmedByPaName: me.Name, ForwardedToAccountsAt: nowStr(), BillingStatus: 'PENDING'
      };
      db.Dispatches.unshift(disp);
      addAudit(db, me.Name, 'DISPATCH_CONFIRM', 'DISPATCH', disp.Id, `Dispatched ${disp.DispatchedQty} of ${disp.ItemName}`);
      saveDb(db);
      return { dispatch: disp };
    }

    if (path === '/api/accounts/queue' && method === 'GET') {
      return { pendingDispatches: db.Dispatches.filter(d => d.BillingStatus === 'PENDING'), allDispatches: db.Dispatches, saleBills: db.SaleBills };
    }
    if (path === '/api/accounts/bill' && method === 'POST') {
      if (!hasAny(me, 'ALL', 'ACCOUNTS', 'SALE_ENTRY')) fail(403, 'Access denied');
      const disp = db.Dispatches.find(d => d.Id === +body.dispatchId);
      if (!disp) fail(400, 'Dispatch record not found');
      const st = body.saleType || disp.OrderType;
      const hsn = st === 'JOB_WORK' ? '998832' : '48191010';
      const gst = st === 'JOB_WORK' ? 18 : 5;
      const rate = +body.rate || (st === 'JOB_WORK' ? 0.5 : 20);
      const sub = +(disp.DispatchedQty * rate).toFixed(2);
      const cgst = +(sub * (gst / 200)).toFixed(2);
      const bill = {
        Id: nextSeq(db), InvoiceNo: body.invoiceNo || ('UPI/' + nextSeq(db) + '/2627'),
        CustomerId: disp.CustomerId, CustomerName: disp.CustomerName, BillDate: todayStr(),
        SaleType: st, HsnCode: hsn, DispatchId: disp.Id, ItemSummary: disp.ItemName,
        TotalQty: disp.DispatchedQty, Subtotal: sub, Cgst: cgst, Sgst: cgst,
        TotalAmount: +(sub + cgst + cgst).toFixed(2), EnteredByName: me.Name, CreatedAt: nowStr()
      };
      disp.BillingStatus = 'BILLED';
      db.SaleBills.unshift(bill);
      addAudit(db, me.Name, 'SALE_BILL', 'SALE_BILL', bill.Id, `Billed ${bill.InvoiceNo} Rs.${bill.TotalAmount}`);
      saveDb(db);
      return { saleBill: bill };
    }

    if (path === '/api/stock/overview' && method === 'GET') {
      return {
        reels: db.Reels,
        twoPly: db.SemiFinishedStock.filter(s => s.Stage === '2_PLY'),
        paper: db.SemiFinishedStock.filter(s => s.Stage === 'PAPER_SHEET'),
        boards: db.SemiFinishedStock.filter(s => s.Stage === 'CORRUGATED_BOARD'),
        boxes: db.FinishedStock.filter(s => s.Stage === 'BOX'),
        pads: db.FinishedStock.filter(s => s.Stage === 'PAD'),
        ledger: db.StockLedger.slice(0, 120),
        purchaseBills: db.PurchaseBills,
        saleBills: db.SaleBills,
        subUsers: db.Users.filter(u => u.RoleCode === 'STOCK_SUBUSER' || u.CreatedByUserId === me.Id).map(sanitizeUser)
      };
    }

    if (path === '/api/stock/ai-parse-bill' && method === 'POST') {
      if (!hasAny(me, 'ALL', 'STOCK', 'AI_UPLOAD', 'PURCHASE_ENTRY')) fail(403, 'Access denied');
      const fn = (body.fileName || '').toLowerCase();
      if (db.Settings.GeminiApiKey && body.base64Data) {
        try {
          const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' + encodeURIComponent(db.Settings.GeminiApiKey.trim());
          const r = await fetch(url, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents: [{ parts: [
              { text: 'Extract this purchase bill into JSON only: {billType:"REEL"|"READY_BOARD",supplierName,invoiceNo,dcNo,billDate,vehicleNo,cgst,sgst,totalAmount,lines:[{description,reelNo,gsm,deckleCm,bf,qty,unit,rate,amount}]}' },
              { inline_data: { mime_type: body.mimeType || 'application/pdf', data: body.base64Data } }
            ] }] })
          });
          if (r.ok) {
            const j = await r.json();
            const txt = j.candidates[0].content.parts[0].text.replace(/^```json\s*|\s*```$/gi, '').trim();
            return Object.assign(JSON.parse(txt), { extractionMode: 'GEMINI_AI_LIVE' });
          }
        } catch {}
      }
      if (fn.includes('board') || fn.includes('challan') || fn.includes('appl')) {
        return {
          extractionMode: 'OFFLINE_SMART_PREVIEW', billType: 'READY_BOARD',
          supplierName: 'Andromeda Packaging Private Limited - Unit 2', invoiceNo: 'U2/JW/01660/2627',
          dcNo: 'JW-01660', vehicleNo: 'KA41A3319', cgst: 1485, sgst: 1485,
          lines: [
            { description: '1102 Plan Boards', reelNo: '', gsm: 0, deckleCm: 0, bf: 0, qty: 200, unit: 'NOS', rate: 20, amount: 4000 },
            { description: 'Brakes - 7 Redy Boards', reelNo: '', gsm: 0, deckleCm: 0, bf: 0, qty: 2500, unit: 'NOS', rate: 5, amount: 12500 }
          ]
        };
      }
      return {
        extractionMode: 'OFFLINE_SMART_PREVIEW', billType: 'REEL',
        supplierName: 'New Rain (Bangalore) Paper Agencies Pvt Ltd', invoiceNo: 'NRB/1780/2627',
        dcNo: '1780', vehicleNo: 'KA02AM3105', cgst: 8369.14, sgst: 8369.14,
        lines: [
          { description: '180 G 101.0 cm 22 Bf Kraft', reelNo: '5323', gsm: 180, deckleCm: 101, bf: 22, qty: 616, unit: 'KG', rate: 45.2, amount: 27843.2 },
          { description: '140 G 101.0 cm 22 Bf Kraft', reelNo: '5324', gsm: 140, deckleCm: 101, bf: 22, qty: 594, unit: 'KG', rate: 45.2, amount: 26848.8 }
        ]
      };
    }

    if (path === '/api/stock/purchase' && method === 'POST') {
      if (!hasAny(me, 'ALL', 'STOCK', 'PURCHASE_ENTRY')) fail(403, 'Access denied');
      const billType = body.billType || 'REEL';
      const bill = {
        Id: nextSeq(db), BillType: billType, SupplierName: body.supplierName || 'Paper Supplier',
        InvoiceNo: body.invoiceNo || ('INV-' + nextSeq(db)), DcNo: body.dcNo || '', BillDate: body.billDate || todayStr(),
        VehicleNo: body.vehicleNo || '', Cgst: +body.cgst || 0, Sgst: +body.sgst || 0,
        TotalAmount: 0, EntryMode: body.entryMode || 'MANUAL', EnteredByName: me.Name, CreatedAt: nowStr(), Lines: []
      };
      let sub = 0;
      for (const l of (body.lines || [])) {
        const amt = +l.amount || +((+l.qty || 0) * (+l.rate || 0)).toFixed(2);
        sub += amt;
        bill.Lines.push(Object.assign({}, l, { Amount: amt }));
        if (billType === 'REEL' && +l.qty > 0) {
          const r = {
            Id: nextSeq(db), ReelNo: l.reelNo || String(nextSeq(db)), Particulars: l.description || 'Kraft Reel',
            Gsm: +l.gsm || 140, DeckleCm: +l.deckleCm || 100, Bf: +l.bf || 18, Grade: 'Bf',
            InitialWeightKg: +l.qty, CurrentWeightKg: +l.qty, RatePerKg: +l.rate || 0, Value: amt,
            IsBitReel: false, Status: 'AVAILABLE', PurchaseBillId: bill.Id
          };
          db.Reels.unshift(r);
          addLedger(db, 'REEL', `Reel ${r.ReelNo}`, 'PURCHASE', r.CurrentWeightKg, r.CurrentWeightKg, bill.InvoiceNo, me.Name);
        } else if (billType === 'READY_BOARD' && +l.qty > 0) {
          adjustStock(db, 'CORRUGATED_BOARD', l.description, null, Math.round(+l.qty), 'PURCHASE', bill.InvoiceNo, me.Name);
        }
      }
      bill.Subtotal = +sub.toFixed(2);
      bill.TotalAmount = +(sub + bill.Cgst + bill.Sgst).toFixed(2);
      db.PurchaseBills.unshift(bill);
      addAudit(db, me.Name, 'PURCHASE_ENTRY', 'PURCHASE_BILL', bill.Id, `${bill.EntryMode} ${bill.InvoiceNo} Rs.${bill.TotalAmount}`);
      saveDb(db);
      return { bill };
    }

    if (path === '/api/stock/sale' && method === 'POST') {
      if (!hasAny(me, 'ALL', 'STOCK', 'SALE_ENTRY', 'ACCOUNTS')) fail(403, 'Access denied');
      adjustStock(db, body.stage || 'BOX', body.itemName, null, -(+body.qty), 'SALE', 'DIRECT-SALE', me.Name);
      const st = body.saleType || 'REGULAR';
      const sub = +((+body.qty) * (+body.rate || 20)).toFixed(2);
      const cgst = +(sub * ((st === 'JOB_WORK' ? 18 : 5) / 200)).toFixed(2);
      const bill = {
        Id: nextSeq(db), InvoiceNo: 'UPI/' + nextSeq(db) + '/2627', CustomerName: body.customerName || 'Direct Customer',
        BillDate: todayStr(), SaleType: st, HsnCode: st === 'JOB_WORK' ? '998832' : '48191010',
        ItemSummary: body.itemName, TotalQty: +body.qty, Subtotal: sub, Cgst: cgst, Sgst: cgst,
        TotalAmount: +(sub + cgst + cgst).toFixed(2), EnteredByName: me.Name, CreatedAt: nowStr()
      };
      db.SaleBills.unshift(bill);
      saveDb(db);
      return { saleBill: bill };
    }

    if (path === '/api/stock/reconcile' && method === 'POST') {
      if (!hasAny(me, 'ALL', 'STOCK')) fail(403, 'Access denied');
      const cur = findStockQty(db, body.stage, body.itemName, null);
      const updated = adjustStock(db, body.stage, body.itemName, null, (+body.physicalQty) - cur, 'ADJUST', 'PHYSICAL-CHECK', me.Name);
      addAudit(db, me.Name, 'STOCK_RECONCILE', body.stage, updated.Id, `${body.itemName}: ${cur}->${body.physicalQty} (${body.reason})`);
      saveDb(db);
      return { stock: updated };
    }

    if (path === '/api/stock/subusers' && method === 'POST') {
      if (!hasAny(me, 'ALL', 'STOCK', 'ADD_PEOPLE')) fail(403, 'Access denied');
      if (db.Users.some(u => u.Username.toLowerCase() === (body.username || '').trim().toLowerCase())) fail(400, 'Username already exists');
      const u = {
        Id: nextSeq(db), Name: body.name, Username: body.username.trim(), Pin: body.pin,
        RoleCode: 'STOCK_SUBUSER', RoleName: 'Stock Assistant (Delegated)',
        Permissions: ['PURCHASE_ENTRY', 'SALE_ENTRY', 'AI_UPLOAD', 'STOCK_VIEW'],
        CreatedByUserId: me.Id, IsActive: true, CreatedAt: nowStr()
      };
      db.Users.push(u);
      addAudit(db, me.Name, 'ADD_PEOPLE', 'USER', u.Id, 'Added ' + u.Name);
      saveDb(db);
      return { user: sanitizeUser(u) };
    }

    if (path === '/api/admin/overview' && method === 'GET') {
      if (!hasAny(me, 'ALL', 'ADMIN_PANEL')) fail(403, 'Owner/Admin only');
      return {
        users: db.Users.map(sanitizeUser),
        settings: { editWindowDays: db.Settings.EditWindowDays, wasteAlertPct: db.Settings.WasteAlertPct, hasGeminiKey: !!db.Settings.GeminiApiKey },
        editRequests: db.EditRequests, auditLogs: db.AuditLogs.slice(0, 150)
      };
    }
    if (path === '/api/admin/settings' && method === 'PUT') {
      if (!hasAny(me, 'ALL', 'ADMIN_PANEL')) fail(403, 'Owner/Admin only');
      if (+body.editWindowDays >= 0) db.Settings.EditWindowDays = +body.editWindowDays;
      if (+body.wasteAlertPct > 0) db.Settings.WasteAlertPct = +body.wasteAlertPct;
      if (body.geminiApiKey != null && body.geminiApiKey !== '********') db.Settings.GeminiApiKey = body.geminiApiKey;
      addAudit(db, me.Name, 'UPDATE_SETTINGS', 'SETTINGS', 1, `EditWindow=${db.Settings.EditWindowDays}d`);
      saveDb(db);
      return { settings: { editWindowDays: db.Settings.EditWindowDays, wasteAlertPct: db.Settings.WasteAlertPct, hasGeminiKey: !!db.Settings.GeminiApiKey } };
    }
    if (path === '/api/admin/users' && method === 'POST') {
      if (!hasAny(me, 'ALL', 'ADMIN_PANEL')) fail(403, 'Owner/Admin only');
      const u = {
        Id: nextSeq(db), Name: body.name, Username: body.username.trim(), Pin: body.pin || '1234',
        RoleCode: body.roleCode, RoleName: body.roleName || body.roleCode,
        Permissions: body.permissions || [], IsActive: true, CreatedAt: nowStr()
      };
      db.Users.push(u);
      addAudit(db, me.Name, 'CREATE_USER', 'USER', u.Id, 'Created ' + u.Username);
      saveDb(db);
      return { user: sanitizeUser(u) };
    }
    if (path === '/api/admin/users/permissions' && method === 'PUT') {
      if (!hasAny(me, 'ALL', 'ADMIN_PANEL')) fail(403, 'Owner/Admin only');
      const t = db.Users.find(u => u.Id === +body.userId);
      if (!t) fail(404, 'User not found');
      if (body.isActive != null) t.IsActive = !!body.isActive;
      if (body.permissions) t.Permissions = body.permissions;
      addAudit(db, me.Name, 'UPDATE_PERMS', 'USER', t.Id, `Updated ${t.Username}`);
      saveDb(db);
      return { user: sanitizeUser(t) };
    }
    if (path === '/api/admin/edit-requests' && method === 'POST') {
      const req = {
        Id: nextSeq(db), TargetType: 'MACHINE_LOG', RecordId: +body.recordId,
        RequestedById: me.Id, RequestedByName: me.Name, Reason: body.reason || '',
        NewOutputQty: +body.newOutputQty, NewWasteQty: +body.newWasteQty, Status: 'PENDING', CreatedAt: nowStr()
      };
      db.EditRequests.unshift(req);
      saveDb(db);
      return { editRequest: req };
    }
    if (path === '/api/admin/edit-requests/resolve' && method === 'POST') {
      if (!hasAny(me, 'ALL', 'ADMIN_PANEL')) fail(403, 'Owner/Admin only');
      const req = db.EditRequests.find(r => r.Id === +body.requestId);
      if (!req) fail(404, 'Not found');
      req.Status = body.decision === 'APPROVED' ? 'APPROVED' : 'REJECTED';
      req.ReviewedByName = me.Name;
      if (req.Status === 'APPROVED') {
        const log = db.MachineLogs.find(l => l.Id === req.RecordId);
        if (log) { log.OutputQty = req.NewOutputQty; log.WasteQty = req.NewWasteQty; }
      }
      saveDb(db);
      return { editRequest: req };
    }

    fail(404, 'Route not found: ' + path);
  }

  // Pure JS Multi-Sheet XLSX Export (Store ZIP, zero external dependencies)
  function xmlEsc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function colName(idx) { let r = '', n = idx; while (n >= 0) { r = String.fromCharCode(65 + (n % 26)) + r; n = Math.floor(n / 26) - 1; } return r; }
  function crc32(buf) {
    let c = -1;
    for (let i = 0; i < buf.length; i++) {
      c = (c ^ buf[i]) >>> 0;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) >>> 0 : (c >>> 1);
    }
    return (c ^ -1) >>> 0;
  }
  function makeZip(files) {
    const enc = new TextEncoder();
    const parts = [], centrals = [];
    let offset = 0;
    for (const f of files) {
      const nameBytes = enc.encode(f.name);
      const data = typeof f.content === 'string' ? enc.encode(f.content) : f.content;
      const crc = crc32(data);
      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(8, 0, true);
      lv.setUint32(14, crc, true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lh.set(nameBytes, 30);
      parts.push(lh, data);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true); cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      centrals.push(ch);
      offset += lh.length + data.length;
    }
    const cdSize = centrals.reduce((a, b) => a + b.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
    return new Blob([...parts, ...centrals, eocd], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  async function downloadExcelBrowser() {
    const db = await ensureDb();
    const sheets = [
      ['PO Status', [['PO Number', 'Customer', 'Type', 'Item', 'Ordered', 'Produced', 'Dispatched', 'Status'],
        ...db.PurchaseOrders.flatMap(p => p.Items.map(i => [p.PoNumber, p.CustomerName, p.OrderType, i.ItemName, i.OrderedQty, i.ProducedQty, i.DispatchedQty, p.Status]))]],
      ['Reel Stock', [['Reel No', 'Particulars', 'GSM', 'Deckle', 'BF', 'Current Kg', 'Rate', 'Bit', 'Status'],
        ...db.Reels.map(r => [r.ReelNo, r.Particulars, r.Gsm, r.DeckleCm, r.Bf, r.CurrentWeightKg, r.RatePerKg, r.IsBitReel ? 'YES' : 'NO', r.Status])]],
      ['2 Ply Stock', [['Item', 'Qty'], ...db.SemiFinishedStock.filter(s => s.Stage === '2_PLY').map(s => [s.ItemName, s.Qty])]],
      ['Paper Stock', [['Item', 'Qty'], ...db.SemiFinishedStock.filter(s => s.Stage === 'PAPER_SHEET').map(s => [s.ItemName, s.Qty])]],
      ['Board Stock', [['Item', 'Qty'], ...db.SemiFinishedStock.filter(s => s.Stage === 'CORRUGATED_BOARD').map(s => [s.ItemName, s.Qty])]],
      ['Box Stock', [['Item', 'Qty'], ...db.FinishedStock.filter(s => s.Stage === 'BOX').map(s => [s.ItemName, s.Qty])]],
      ['Pads Stock', [['Item', 'Qty'], ...db.FinishedStock.filter(s => s.Stage === 'PAD').map(s => [s.ItemName, s.Qty])]],
      ['Machine Logs', [['Date', 'Machine', 'WO', 'Item', 'Input', 'Output', 'Waste'],
        ...db.MachineLogs.map(m => [m.LogDate, m.MachineCode, m.WoNumber, m.ItemName, m.InputQty, m.OutputQty, m.WasteQty])]]
    ];
    const files = [
      { name: '[Content_Types].xml', content: `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
      { name: '_rels/.rels', content: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { name: 'xl/workbook.xml', content: `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xmlEsc(s[0])}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', content: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>` }
    ];
    sheets.forEach((s, idx) => {
      const rowsXml = s[1].map((row, r) => `<row r="${r + 1}">${row.map((val, c) => {
        const cr = colName(c) + (r + 1);
        return (r > 0 && typeof val === 'number' && !isNaN(val))
          ? `<c r="${cr}"><v>${val}</v></c>`
          : `<c r="${cr}" t="inlineStr"><is><t>${xmlEsc(val)}</t></is></c>`;
      }).join('')}</row>`).join('');
      files.push({ name: `xl/worksheets/sheet${idx + 1}.xml`, content: `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml}</sheetData></worksheet>` });
    });
    const blob = makeZip(files);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'United_Packaging_ERP_Report.xlsx';
    a.click();
  }

  function resetDemo() {
    localStorage.removeItem(DB_KEY);
    localStorage.removeItem(SESS_KEY);
    localStorage.removeItem('upi_token');
    location.reload();
  }

  global.UpiStandaloneApi = {
    detectMode,
    isBrowser: () => isBrowserMode,
    handleApi,
    downloadExcelBrowser,
    resetDemo
  };
})(window);
