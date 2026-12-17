const state = {
  token: localStorage.getItem('upi_token') || '',
  user: null,
  progress: null,
  masters: null,
  activeTab: '',
  selectedMachine: 'PASTING',
  stockTab: 'REEL',
  aiParsedBill: null
};

const MACHINES = [
  { code: 'PASTING', label: '2. Pasting (3/5/7 Ply)' },
  { code: 'ROTARY', label: '3. Rotary' },
  { code: 'PRINTING', label: '4. Printing' },
  { code: 'SLOTTING', label: '5. Slotting' },
  { code: 'DIE_CUTTING', label: '6. Die Cutting' },
  { code: 'PINNING', label: '7. Pinning' },
  { code: 'HAND_GLUING', label: '8. Hand Gluing' }
];

const ALL_PERMS = [
  'ALL', 'ADMIN_PANEL', 'PROD_HEAD', 'PO_VIEW', 'EXECUTE_WO', 'CONFIRM_FINAL',
  'MACHINE_CORRUGATION', 'MACHINE_PASTING', 'MACHINE_ROTARY', 'MACHINE_PRINTING',
  'MACHINE_SLOTTING', 'MACHINE_DIE_CUTTING', 'MACHINE_PINNING', 'MACHINE_HAND_GLUING',
  'DISPATCH', 'ACCOUNTS', 'STOCK', 'PURCHASE_ENTRY', 'SALE_ENTRY', 'AI_UPLOAD', 'ADD_PEOPLE', 'EXPORT_EXCEL'
];

const DEMO_PINS = {
  owner: '1234', prodhead: '1111', corrugation: '2222', pasting: '2222',
  rotary: '2222', printing: '2222', slotting: '2222', diecutting: '2222',
  pinning: '2222', handgluing: '2222', assistant: '3333', accounts: '4444', stock: '5555'
};

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]));
}

function toast(msg, type = 'success') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast ' + type;
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add('hidden'), 3500);
}

async function api(path, opts = {}) {
  const headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
  if (state.token) headers['X-Auth-Token'] = state.token;
  if (window.UpiStandaloneApi && window.UpiStandaloneApi.isBrowser()) {
    return await window.UpiStandaloneApi.handleApi(path, Object.assign({}, opts, { headers }));
  }
  const url = path.startsWith('/') ? ('.' + path) : path;
  const res = await fetch(url, Object.assign({}, opts, { headers }));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Request failed');
    err.data = data;
    err.status = res.status;
    throw err;
  }
  return data;
}

function hasPerm(...codes) {
  if (!state.user || !state.user.permissions) return false;
  if (state.user.permissions.includes('ALL')) return true;
  return codes.some(c => state.user.permissions.includes(c));
}

function openModal(title, html) {
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').innerHTML = html;
  document.getElementById('modalBackdrop').classList.remove('hidden');
}
function closeModal() {
  document.getElementById('modalBackdrop').classList.add('hidden');
}
document.getElementById('modalClose').onclick = closeModal;
document.getElementById('modalBackdrop').onclick = e => { if (e.target.id === 'modalBackdrop') closeModal(); };

// INIT & LOGIN
async function init() {
  if (window.UpiStandaloneApi) {
    await window.UpiStandaloneApi.detectMode();
    if (window.UpiStandaloneApi.isBrowser()) {
      document.getElementById('modeBanner').classList.remove('hidden');
    }
  }
  await loadQuickUsers();
  if (state.token) {
    try {
      const me = await api('/api/me');
      state.user = me.user;
      await enterApp();
      return;
    } catch {
      state.token = '';
      localStorage.removeItem('upi_token');
    }
  }
  showLogin();
}

async function loadQuickUsers() {
  try {
    const d = await api('/api/demo-users');
    const box = document.getElementById('quickRoles');
    box.innerHTML = d.users.map(u => `
      <button type="button" class="quick-role-btn" onclick="quickLogin('${esc(u.username)}')">
        <strong>${esc(u.roleName)}</strong>
        <span>${esc(u.name)} (${esc(u.username)})</span>
      </button>
    `).join('');
  } catch {}
}

window.quickLogin = async function(username) {
  document.getElementById('loginUser').value = username;
  document.getElementById('loginPin').value = DEMO_PINS[username] || '1234';
  await doLogin(username, document.getElementById('loginPin').value);
};

document.getElementById('loginForm').onsubmit = async e => {
  e.preventDefault();
  await doLogin(document.getElementById('loginUser').value, document.getElementById('loginPin').value);
};

async function doLogin(username, pin) {
  try {
    const res = await api('/api/login', { method: 'POST', body: JSON.stringify({ username, pin }) });
    state.token = res.token;
    state.user = res.user;
    localStorage.setItem('upi_token', res.token);
    await enterApp();
    toast('Welcome, ' + res.user.name);
  } catch (err) {
    toast(err.message, 'error');
  }
}

function showLogin() {
  document.getElementById('loginView').classList.remove('hidden');
  document.getElementById('appView').classList.add('hidden');
}

document.getElementById('btnLogout').onclick = async () => {
  try { await api('/api/logout', { method: 'POST' }); } catch {}
  state.token = '';
  state.user = null;
  localStorage.removeItem('upi_token');
  showLogin();
};

document.getElementById('btnRefresh').onclick = () => refreshAll();

document.getElementById('btnExportExcel').onclick = () => {
  if (window.UpiStandaloneApi && window.UpiStandaloneApi.isBrowser()) {
    window.UpiStandaloneApi.downloadExcelBrowser();
    return;
  }
  window.open('./api/export/excel?token=' + encodeURIComponent(state.token), '_blank');
};

async function enterApp() {
  document.getElementById('loginView').classList.add('hidden');
  document.getElementById('appView').classList.remove('hidden');
  document.getElementById('userBadge').textContent = `${state.user.name} • ${state.user.roleName}`;
  document.getElementById('btnExportExcel').classList.toggle('hidden', !hasPerm('EXPORT_EXCEL'));

  const tabs = getAvailableTabs();
  if (!tabs.find(t => t.id === state.activeTab)) {
    state.activeTab = tabs.length ? tabs[0].id : 'PROGRESS';
  }
  const machineMatch = state.user.roleCode.replace('OP_', '');
  if (MACHINES.find(m => m.code === machineMatch)) state.selectedMachine = machineMatch;

  await refreshAll();
}

function getAvailableTabs() {
  const tabs = [];
  if (hasPerm('PROD_HEAD', 'EXECUTE_WO', 'CONFIRM_FINAL')) tabs.push({ id: 'PROD_HEAD', label: '📋 Production Head (PO & Confirm)' });
  if (hasPerm('MACHINE_CORRUGATION')) tabs.push({ id: 'CORRUGATION', label: '⚙️ 1. Corrugation Machine' });
  if (MACHINES.some(m => hasPerm('MACHINE_' + m.code))) tabs.push({ id: 'MACHINES', label: '🏭 Machines (2–8)' });
  if (hasPerm('DISPATCH')) tabs.push({ id: 'DISPATCH', label: '🚚 Prod. Assistant (Dispatch)' });
  if (hasPerm('ACCOUNTS')) tabs.push({ id: 'ACCOUNTS', label: '🧾 Accounts & Billing' });
  if (hasPerm('STOCK', 'PURCHASE_ENTRY', 'SALE_ENTRY', 'AI_UPLOAD', 'STOCK_VIEW')) tabs.push({ id: 'STOCK', label: '📦 Stock & Purchase/Sale' });
  if (hasPerm('ADMIN_PANEL')) tabs.push({ id: 'ADMIN', label: '🛡️ Owner Admin Panel' });
  return tabs;
}

async function refreshAll() {
  try {
    const [prog, masters] = await Promise.all([api('/api/progress'), api('/api/masters')]);
    state.progress = prog;
    state.masters = masters;
    renderProgressStrip();
    renderNavTabs();
    await renderActiveTab();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderProgressStrip() {
  const p = state.progress;
  const q = p.stageQueueCounts || {};
  document.getElementById('progressStrip').innerHTML = `
    <div class="prog-pill"><div class="lbl">Pending POs</div><div class="val">${p.pendingPOs}</div></div>
    <div class="prog-pill"><div class="lbl">Active WOs</div><div class="val">${p.activeWorkOrders}</div></div>
    <div class="prog-pill"><div class="lbl">Corrugation Q</div><div class="val">${q.CORRUGATION || 0}</div></div>
    <div class="prog-pill"><div class="lbl">Pasting Q</div><div class="val">${q.PASTING || 0}</div></div>
    <div class="prog-pill"><div class="lbl">Rotary/Print/Slot</div><div class="val">${(q.ROTARY||0)+(q.PRINTING||0)+(q.SLOTTING||0)+(q.DIE_CUTTING||0)}</div></div>
    <div class="prog-pill"><div class="lbl">Pin / Glue Q</div><div class="val">${(q.PINNING||0)+(q.HAND_GLUING||0)}</div></div>
    <div class="prog-pill warn"><div class="lbl">Final Confirm</div><div class="val">${q.FINAL_CONFIRM || 0}</div></div>
    <div class="prog-pill good"><div class="lbl">Dispatched / Ord</div><div class="val">${p.totalDispatched} / ${p.totalOrdered}</div></div>
    <div class="prog-pill"><div class="lbl">Reel Stock</div><div class="val">${p.totalReelKg} kg (${p.bitReelCount} Bit)</div></div>
    <div class="prog-pill ${p.wasteAlerts > 0 ? 'warn' : ''}"><div class="lbl">Waste Alerts</div><div class="val">${p.wasteAlerts}</div></div>
  `;
}

function renderNavTabs() {
  const tabs = getAvailableTabs();
  document.getElementById('navTabs').innerHTML = tabs.map(t => `
    <button class="nav-tab ${t.id === state.activeTab ? 'active' : ''}" onclick="switchTab('${t.id}')">${t.label}</button>
  `).join('');
}

window.switchTab = async function(id) {
  state.activeTab = id;
  renderNavTabs();
  await renderActiveTab();
};

async function renderActiveTab() {
  const main = document.getElementById('mainContent');
  main.innerHTML = '<div class="card">Loading...</div>';
  if (state.activeTab === 'PROD_HEAD') await renderProdHead(main);
  else if (state.activeTab === 'CORRUGATION') await renderCorrugation(main);
  else if (state.activeTab === 'MACHINES') await renderMachines(main);
  else if (state.activeTab === 'DISPATCH') await renderDispatch(main);
  else if (state.activeTab === 'ACCOUNTS') await renderAccounts(main);
  else if (state.activeTab === 'STOCK') await renderStock(main);
  else if (state.activeTab === 'ADMIN') await renderAdmin(main);
}

// 1. PRODUCTION HEAD
async function renderProdHead(main) {
  const data = await api('/api/pos');
  const pos = data.pos || [];
  const wos = data.workOrders || [];
  const awaitingConfirm = wos.filter(w => w.Status === 'AWAITING_FINAL_CONFIRM' || w.Status === 'IN_PRODUCTION');

  main.innerHTML = `
    <div class="card">
      <div class="card-head">
        <h2>📋 Customer POs &amp; Today's Execution Plan</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-outline" onclick="openNewRecipeModal()">+ New Box/Pad Recipe</button>
          <button class="btn btn-primary" onclick="openNewPoModal()">+ Add New PO</button>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>PO No / Customer</th><th>Type</th><th>Item</th><th>Ordered</th><th>Produced</th><th>Dispatched</th><th>Pending</th><th>Available Stock</th><th>Action</th></tr></thead>
          <tbody>
            ${pos.map(po => po.items.map(it => `
              <tr>
                <td><strong>${esc(po.poNumber)}</strong><br><span class="muted">${esc(po.customerName)} • Due ${esc(po.dueDate)}</span></td>
                <td><span class="badge ${po.orderType==='JOB_WORK'?'badge-amber':'badge-blue'}">${esc(po.orderType)}</span></td>
                <td><strong>${esc(it.itemName)}</strong></td>
                <td>${it.orderedQty}</td>
                <td>${it.producedQty}</td>
                <td>${it.dispatchedQty}</td>
                <td><strong>${it.pendingQty}</strong></td>
                <td>
                  <span class="badge badge-green">Board: ${it.readyBoardStock}</span>
                  <span class="badge">2Ply: ${it.twoPlyStock}</span>
                  <span class="badge">Box/Pad: ${it.finishedStock}</span>
                </td>
                <td>
                  ${it.pendingQty > 0 ? `<button class="btn btn-primary btn-sm" onclick='openExecuteWoModal(${JSON.stringify(po.id)}, ${JSON.stringify(po.poNumber)}, ${JSON.stringify(it)})'>▶ Execute Today</button>` : '<span class="badge badge-green">Done</span>'}
                </td>
              </tr>
            `).join('')).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h2>✅ Final Box / Pad Quantity Confirmation (Production Head Only)</h2>
        <span class="badge badge-amber">${awaitingConfirm.filter(w=>w.Status==='AWAITING_FINAL_CONFIRM').length} Ready for Final Confirm</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>WO No</th><th>PO</th><th>Item</th><th>Target</th><th>Current Stage</th><th>Status</th><th>Confirm Final Qty</th></tr></thead>
          <tbody>
            ${wos.map(w => `
              <tr>
                <td><strong>${esc(w.WoNumber)}</strong><br><span class="muted">${esc(w.PlannedDate)}</span></td>
                <td>${esc(w.PoNumber)}</td>
                <td><strong>${esc(w.ItemName)}</strong></td>
                <td>${w.TargetQty}</td>
                <td><span class="badge badge-blue">${esc(w.CurrentStage)}</span></td>
                <td><span class="badge ${w.Status==='CONFIRMED'?'badge-green':w.Status==='AWAITING_FINAL_CONFIRM'?'badge-amber':''}">${esc(w.Status)}</span></td>
                <td>
                  ${w.Status !== 'CONFIRMED' ? `
                    <div style="display:flex;gap:6px;align-items:center">
                      <input type="number" id="finQty_${w.Id}" value="${w.TargetQty}" style="width:90px" />
                      <button class="btn btn-success btn-sm" onclick="confirmFinalWo(${w.Id})">Confirm Box</button>
                    </div>
                  ` : `<strong>${w.FinalConfirmedQty} Nos</strong> <span class="muted">by ${esc(w.FinalConfirmedByName)}</span>`}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.openNewPoModal = function() {
  const custOpts = (state.masters.parties || []).filter(p => p.PartyType !== 'SUPPLIER').map(p => `<option value="${p.Id}">${esc(p.Name)}</option>`).join('');
  const itemOpts = (state.masters.items || []).map(i => `<option value="${i.Id}">${esc(i.ItemName)} (${i.Ply} Ply • ${esc(i.BoardSizeLabel)})</option>`).join('');
  openModal('Create New Customer PO', `
    <form class="stack-form" onsubmit="submitNewPo(event)">
      <div class="form-row">
        <label>Customer<select id="poCust">${custOpts}</select></label>
        <label>PO Number<input id="poNum" placeholder="Auto if blank" /></label>
      </div>
      <div class="form-row">
        <label>Box / Pad Item<select id="poItem">${itemOpts}</select></label>
        <label>Ordered Qty<input type="number" id="poQty" value="1000" required /></label>
      </div>
      <div class="form-row">
        <label>Rate (Rs/pc)<input type="number" step="0.01" id="poRate" value="20" /></label>
        <label>Order Type<select id="poType"><option value="REGULAR">REGULAR (HSN 48191010)</option><option value="JOB_WORK">JOB_WORK (HSN 998832)</option></select></label>
      </div>
      <button type="submit" class="btn btn-primary btn-lg">Save PO</button>
    </form>
  `);
};

window.submitNewPo = async function(e) {
  e.preventDefault();
  try {
    await api('/api/pos', { method: 'POST', body: JSON.stringify({
      customerId: +document.getElementById('poCust').value,
      poNumber: document.getElementById('poNum').value,
      itemId: +document.getElementById('poItem').value,
      orderedQty: +document.getElementById('poQty').value,
      rate: +document.getElementById('poRate').value,
      orderType: document.getElementById('poType').value
    }) });
    closeModal();
    toast('PO Created!');
    await refreshAll();
  } catch (err) { toast(err.message, 'error'); }
};

window.openNewRecipeModal = function() {
  const custOpts = (state.masters.parties || []).map(p => `<option value="${p.Id}">${esc(p.Name)}</option>`).join('');
  openModal('Add Box / Pad Master Recipe', `
    <form class="stack-form" onsubmit="submitNewRecipe(event)">
      <div class="form-row">
        <label>Item Name<input id="recName" placeholder="e.g. Gem Paint 10L Box" required /></label>
        <label>Category<select id="recCat"><option value="BOX">BOX</option><option value="PAD">PAD</option></select></label>
      </div>
      <div class="form-row">
        <label>Customer<select id="recCust">${custOpts}</select></label>
        <label>Ply<select id="recPly"><option value="3">3 Ply</option><option value="5">5 Ply</option><option value="7">7 Ply</option><option value="9">9 Ply</option></select></label>
      </div>
      <div class="form-row">
        <label>Deckle (cm)<input type="number" step="0.1" id="recDeckle" value="90" /></label>
        <label>Cutting Size (cm)<input type="number" step="0.1" id="recCs" value="144" /></label>
        <label>Default GSM<input type="number" id="recGsm" value="140" /></label>
        <label>Default BF<input type="number" id="recBf" value="18" /></label>
      </div>
      <label>Machine Route (comma-separated)
        <input id="recRoute" value="CORRUGATION,PASTING,ROTARY,PRINTING,SLOTTING,PINNING" />
      </label>
      <button type="submit" class="btn btn-primary">Save Item Recipe</button>
    </form>
  `);
};

window.submitNewRecipe = async function(e) {
  e.preventDefault();
  try {
    const route = document.getElementById('recRoute').value.split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
    const d = document.getElementById('recDeckle').value;
    const cs = document.getElementById('recCs').value;
    await api('/api/masters/items', { method: 'POST', body: JSON.stringify({
      itemName: document.getElementById('recName').value,
      category: document.getElementById('recCat').value,
      customerId: +document.getElementById('recCust').value,
      ply: +document.getElementById('recPly').value,
      deckleCm: +d, cuttingSizeCm: +cs, boardSizeLabel: d + 'x' + cs,
      defaultGsm: +document.getElementById('recGsm').value,
      defaultBf: +document.getElementById('recBf').value,
      machineRoute: route
    }) });
    closeModal();
    toast('Item Recipe saved!');
    await refreshAll();
  } catch (err) { toast(err.message, 'error'); }
};

window.openExecuteWoModal = function(poId, poNum, itemLine) {
  openModal('Execute Today Run — ' + poNum, `
    <form class="stack-form" onsubmit="submitExecuteWo(event, ${poId}, ${itemLine.id})">
      <div><strong>${esc(itemLine.itemName)}</strong> (Pending: ${itemLine.pendingQty})</div>
      <div class="badge badge-green">Available Stock → Ready Board: ${itemLine.readyBoardStock} | 2-Ply: ${itemLine.twoPlyStock}</div>
      <label>Today's Target Qty<input type="number" id="woTarget" value="${itemLine.pendingQty}" required /></label>
      <div class="form-row">
        <label>Use Ready Board Stock (Optional)<input type="number" id="woReady" value="0" max="${itemLine.readyBoardStock}" /></label>
        <label>Use 2-Ply Stock (Optional)<input type="number" id="wo2Ply" value="0" max="${itemLine.twoPlyStock}" /></label>
      </div>
      <label class="chk-inline"><input type="checkbox" id="woSkip" /> Skip Corrugation/Pasting (Start directly at Rotary/Downstream using Ready Board)</label>
      <button type="submit" class="btn btn-primary btn-lg">🚀 Execute &amp; Send to Machine Floor</button>
    </form>
  `);
};

window.submitExecuteWo = async function(e, poId, lineId) {
  e.preventDefault();
  try {
    const res = await api('/api/work-orders/execute', { method: 'POST', body: JSON.stringify({
      poId, poLineItemId: lineId,
      targetQty: +document.getElementById('woTarget').value,
      useReadyBoardQty: +document.getElementById('woReady').value,
      use2PlyQty: +document.getElementById('wo2Ply').value,
      skipToDownstream: document.getElementById('woSkip').checked
    }) });
    closeModal();
    toast('Work Order ' + res.workOrder.WoNumber + ' sent to ' + res.workOrder.CurrentStage);
    await refreshAll();
  } catch (err) { toast(err.message, 'error'); }
};

window.confirmFinalWo = async function(woId) {
  try {
    const qty = +document.getElementById('finQty_' + woId).value;
    await api('/api/work-orders/confirm-final', { method: 'POST', body: JSON.stringify({ workOrderId: woId, confirmedQty: qty }) });
    toast('Final Box Qty confirmed & added to Finished Stock!');
    await refreshAll();
  } catch (err) { toast(err.message, 'error'); }
};

// 2. CORRUGATION OPERATOR
async function renderCorrugation(main) {
  const data = await api('/api/machines/corrugation/queue');
  const queue = data.queue || [];
  const logs = data.recentLogs || [];

  main.innerHTML = `
    <div class="card">
      <div class="card-head">
        <h2>⚙️ Corrugation Machine — Today's Queue</h2>
        <span class="badge badge-blue">${queue.length} Jobs Pending</span>
      </div>
      ${queue.length === 0 ? '<p class="muted">Abhi koi naya Corrugation job queued nahi hai. Production Head jab PO execute karega tab yahan dikhega.</p>' : queue.map(q => {
        const wo = q.workOrder;
        const rec = q.recipe || {};
        const reels = q.suggestedReels || [];
        return `
          <div class="card" style="background:#f8fafc">
            <div class="card-head">
              <div>
                <strong>${esc(wo.WoNumber)} — ${esc(wo.ItemName)}</strong>
                <div class="muted">PO: ${esc(wo.PoNumber)} • Target: <strong>${wo.TargetQty}</strong> • Spec: ${rec.DeckleCm||90}cm Deckle × ${rec.CuttingSizeCm||144}cm C.S • ${rec.DefaultGsm||140}G / ${rec.DefaultBf||18}BF</div>
              </div>
              <span class="badge badge-blue">${rec.Ply||3} Ply</span>
            </div>

            <div><strong>Smart Auto-Suggested Reels (Bit Reels First):</strong></div>
            <div class="reel-list" id="reelList_${wo.Id}">
              ${reels.map((r, idx) => `
                <div class="reel-card ${r.IsBitReel?'bit':''} ${idx===0?'selected':''}" onclick="selectSuggestedReel(${wo.Id}, ${r.Id}, ${r.CurrentWeightKg}, this)">
                  <div style="display:flex;justify-content:space-between">
                    <strong>Reel #${esc(r.ReelNo)}</strong>
                    ${r.IsBitReel ? '<span class="badge badge-amber">BIT REEL</span>' : '<span class="badge">FULL</span>'}
                  </div>
                  <div>${r.Gsm}G • ${r.DeckleCm}cm • ${r.Bf}BF</div>
                  <div><strong>Avail: ${r.CurrentWeightKg} kg</strong></div>
                </div>
              `).join('')}
            </div>

            <form class="stack-form" style="margin-top:12px" onsubmit="submitCorrugation(event, ${wo.Id})">
              <input type="hidden" id="selReel_${wo.Id}" value="${reels[0] ? reels[0].Id : ''}" />
              <label class="chk-inline">
                <input type="checkbox" id="manChk_${wo.Id}" onchange="document.getElementById('manBox_${wo.Id}').classList.toggle('hidden', !this.checked)" />
                Manual Reel Add (Agar reel list me nahi hai)
              </label>
              <div id="manBox_${wo.Id}" class="form-row hidden">
                <label>Manual Reel No<input id="manNo_${wo.Id}" placeholder="e.g. 5325" /></label>
                <label>GSM<input type="number" id="manGsm_${wo.Id}" value="${rec.DefaultGsm||140}" /></label>
                <label>Deckle cm<input type="number" step="0.1" id="manDkl_${wo.Id}" value="${rec.DeckleCm||90}" /></label>
                <label>Total Wt (kg)<input type="number" step="0.1" id="manWt_${wo.Id}" value="500" /></label>
              </div>
              <div class="form-row">
                <label>Consumed Reel Wt (kg)<input type="number" step="0.1" id="cWt_${wo.Id}" value="120" required /></label>
                <label>Cutting Size (cm)<input type="number" step="0.1" id="cCs_${wo.Id}" value="${rec.CuttingSizeCm||144}" /></label>
                <label>2-Ply Sheets Produced<input type="number" id="c2Ply_${wo.Id}" value="${wo.TargetQty}" /></label>
                <label>Paper Sheets Cut<input type="number" id="cPaper_${wo.Id}" value="${wo.TargetQty}" /></label>
                <label>Waste (kg)<input type="number" step="0.1" id="cWaste_${wo.Id}" value="2" /></label>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
                <label class="chk-inline"><input type="checkbox" id="cFwd_${wo.Id}" checked /> Forward to Pasting Machine after submit</label>
                <button type="submit" class="btn btn-primary btn-lg">Save &amp; Update Reel / 2-Ply Stock</button>
              </div>
            </form>
          </div>
        `;
      }).join('')}
    </div>

    <div class="card">
      <div class="card-head"><h3>Recent Corrugation Register</h3></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Date</th><th>WO / Item</th><th>Reel No</th><th>Spec</th><th>Consumed</th><th>Bit Reel Left</th><th>2 Ply</th><th>Paper</th><th>Waste</th></tr></thead>
          <tbody>
            ${logs.map(l => `
              <tr>
                <td>${esc(l.LogDate)}</td>
                <td><strong>${esc(l.ItemName)}</strong><br><span class="muted">${esc(l.WoNumber)}</span></td>
                <td><strong>${esc(l.ReelNo)}</strong></td>
                <td>${l.Gsm}G / ${l.DeckleCm}cm / ${l.Bf}BF</td>
                <td>${l.ConsumedWeightKg} kg</td>
                <td><span class="badge ${l.BitReelRemainingKg>0?'badge-amber':''}">${l.BitReelRemainingKg} kg</span></td>
                <td>${l.TwoPlyQty}</td>
                <td>${l.PaperSheetQty}</td>
                <td>${l.WasteKg} kg</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.selectSuggestedReel = function(woId, reelId, availKg, el) {
  document.getElementById('selReel_' + woId).value = reelId;
  const parent = document.getElementById('reelList_' + woId);
  parent.querySelectorAll('.reel-card').forEach(c => c.classList.remove('selected'));
  el.classList.add('selected');
};

window.submitCorrugation = async function(e, woId) {
  e.preventDefault();
  const isMan = document.getElementById('manChk_' + woId).checked;
  try {
    await api('/api/machines/corrugation/log', { method: 'POST', body: JSON.stringify({
      workOrderId: woId,
      isManualReel: isMan,
      reelId: +document.getElementById('selReel_' + woId).value,
      manualReelNo: document.getElementById('manNo_' + woId).value,
      gsm: +document.getElementById('manGsm_' + woId).value,
      deckleCm: +document.getElementById('manDkl_' + woId).value,
      manualWeightKg: +document.getElementById('manWt_' + woId).value,
      consumedWeightKg: +document.getElementById('cWt_' + woId).value,
      cuttingSizeCm: +document.getElementById('cCs_' + woId).value,
      twoPlyQty: +document.getElementById('c2Ply_' + woId).value,
      paperSheetQty: +document.getElementById('cPaper_' + woId).value,
      wasteKg: +document.getElementById('cWaste_' + woId).value,
      forwardToNext: document.getElementById('cFwd_' + woId).checked
    }) });
    toast('Corrugation saved & Reel Bit weight updated!');
    await refreshAll();
  } catch (err) { toast(err.message, 'error'); }
};

// 3. MACHINES 2-8
async function renderMachines(main) {
  const allowedMachines = MACHINES.filter(m => hasPerm('MACHINE_' + m.code));
  if (!allowedMachines.find(m => m.code === state.selectedMachine) && allowedMachines.length) {
    state.selectedMachine = allowedMachines[0].code;
  }
  const data = await api('/api/machines/stage/' + state.selectedMachine);
  const queue = data.queue || [];
  const logs = data.recentLogs || [];

  main.innerHTML = `
    <div class="subtabs">
      ${allowedMachines.map(m => `
        <button class="subtab ${m.code===state.selectedMachine?'active':''}" onclick="selectMachine('${m.code}')">${m.label}</button>
      `).join('')}
    </div>

    <div class="card">
      <div class="card-head">
        <h2>🏭 ${esc(state.selectedMachine)} — Incoming Work Queue</h2>
        <span class="badge badge-blue">${queue.length} Jobs Ready</span>
      </div>
      ${queue.length === 0 ? '<p class="muted">Is machine par abhi koi pending WIP job nahi hai.</p>' : queue.map(q => {
        const wo = q.workOrder;
        const rec = q.recipe || {};
        return `
          <div class="card" style="background:#f8fafc">
            <div class="card-head">
              <div><strong>${esc(wo.WoNumber)} — ${esc(wo.ItemName)}</strong><div class="muted">PO: ${esc(wo.PoNumber)} • Route: ${esc((wo.MachineRoute||[]).join(' → '))}</div></div>
              <span class="badge badge-green">Target: ${wo.TargetQty}</span>
            </div>
            <form class="stack-form" onsubmit="submitMachineLog(event, ${wo.Id})">
              <div class="form-row">
                <label>Board Size<input id="mSize_${wo.Id}" value="${esc(rec.BoardSizeLabel || '90x144')}" /></label>
                <label>Ply<select id="mPly_${wo.Id}"><option ${rec.Ply===3?'selected':''} value="3">3 Ply</option><option ${rec.Ply===5?'selected':''} value="5">5 Ply</option><option ${rec.Ply===7?'selected':''} value="7">7 Ply</option><option ${rec.Ply===9?'selected':''} value="9">9 Ply</option></select></label>
                <label>Input Qty<input type="number" id="mIn_${wo.Id}" value="${q.suggestedInputQty}" required /></label>
                <label>Output Qty<input type="number" id="mOut_${wo.Id}" value="${q.suggestedInputQty}" required /></label>
                <label>Waste Qty<input type="number" id="mWaste_${wo.Id}" value="0" /></label>
                <label>Ups / Split<input type="number" id="mUps_${wo.Id}" value="${rec.UpsPerBoard||1}" /></label>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
                <label class="chk-inline"><input type="checkbox" id="mFwd_${wo.Id}" checked /> Complete &amp; Forward to Next Machine</label>
                <button type="submit" class="btn btn-primary">Save Entry</button>
              </div>
            </form>
          </div>
        `;
      }).join('')}
    </div>

    <div class="card">
      <div class="card-head"><h3>${esc(state.selectedMachine)} Register (Edit Lock: ${data.editWindowDays} Days)</h3></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Date</th><th>WO / Item</th><th>Size / Ply</th><th>Input</th><th>Output</th><th>Waste</th><th>Action</th></tr></thead>
          <tbody>
            ${logs.map(l => `
              <tr>
                <td>${esc(l.LogDate)}</td>
                <td><strong>${esc(l.ItemName)}</strong><br><span class="muted">${esc(l.WoNumber)} • ${esc(l.OperatorName)}</span></td>
                <td>${esc(l.BoardSize)} • ${l.Ply} Ply</td>
                <td>${l.InputQty}</td>
                <td><strong>${l.OutputQty}</strong></td>
                <td>${l.WasteQty} ${l.HighWasteAlert ? '<span class="badge badge-red">HIGH WASTE</span>' : ''}</td>
                <td><button class="btn btn-outline btn-sm" onclick="openEditLogModal(${l.Id}, ${l.OutputQty}, ${l.WasteQty})">Edit</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.selectMachine = async function(code) {
  state.selectedMachine = code;
  await renderActiveTab();
};

window.submitMachineLog = async function(e, woId) {
  e.preventDefault();
  try {
    const res = await api('/api/machines/stage/' + state.selectedMachine, { method: 'POST', body: JSON.stringify({
      workOrderId: woId,
      boardSize: document.getElementById('mSize_' + woId).value,
      ply: +document.getElementById('mPly_' + woId).value,
      inputQty: +document.getElementById('mIn_' + woId).value,
      outputQty: +document.getElementById('mOut_' + woId).value,
      wasteQty: +document.getElementById('mWaste_' + woId).value,
      upsMultiplier: +document.getElementById('mUps_' + woId).value,
      forwardToNext: document.getElementById('mFwd_' + woId).checked
    }) });
    toast('Saved! Next stage: ' + res.workOrder.CurrentStage);
    await refreshAll();
  } catch (err) { toast(err.message, 'error'); }
};

window.openEditLogModal = function(logId, curOut, curWaste) {
  openModal('Edit Machine Entry #' + logId, `
    <form class="stack-form" onsubmit="submitEditLog(event, ${logId})">
      <div class="form-row">
        <label>Output Qty<input type="number" id="edOut" value="${curOut}" required /></label>
        <label>Waste Qty<input type="number" id="edWaste" value="${curWaste}" required /></label>
      </div>
      <label>Reason (if edit window expired)<input id="edReason" placeholder="e.g. Counting correction" /></label>
      <button type="submit" class="btn btn-primary">Save Changes</button>
    </form>
  `);
};

window.submitEditLog = async function(e, logId) {
  e.preventDefault();
  const out = +document.getElementById('edOut').value;
  const waste = +document.getElementById('edWaste').value;
  const reason = document.getElementById('edReason').value || 'Operator correction';
  try {
    await api('/api/machines/log/edit', { method: 'POST', body: JSON.stringify({ logId, outputQty: out, wasteQty: waste }) });
    closeModal();
    toast('Log updated!');
    await refreshAll();
  } catch (err) {
    if (err.data && err.data.requiresEditRequest) {
      await api('/api/admin/edit-requests', { method: 'POST', body: JSON.stringify({ recordId: logId, newOutputQty: out, newWasteQty: waste, reason }) });
      closeModal();
      toast('Edit window locked! Approval Request sent to Owner/Admin.', 'success');
      await refreshAll();
    } else {
      toast(err.message, 'error');
    }
  }
};

// 4. PRODUCTION ASSISTANT
async function renderDispatch(main) {
  const data = await api('/api/dispatch/queue');
  const pos = data.pos || [];
  const dispatches = data.dispatches || [];

  main.innerHTML = `
    <div class="card">
      <div class="card-head"><h2>🚚 Production Assistant — Confirm Dispatch &amp; Forward to Accounts</h2></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>PO No</th><th>Customer</th><th>Item</th><th>Ordered</th><th>Produced</th><th>Dispatched</th><th>Dispatch Entry</th></tr></thead>
          <tbody>
            ${pos.map(po => po.Items.map(it => {
              const bal = Math.max(0, it.OrderedQty - it.DispatchedQty);
              return `
                <tr>
                  <td><strong>${esc(po.PoNumber)}</strong><br><span class="badge ${po.OrderType==='JOB_WORK'?'badge-amber':'badge-blue'}">${esc(po.OrderType)}</span></td>
                  <td>${esc(po.CustomerName)}</td>
                  <td><strong>${esc(it.ItemName)}</strong></td>
                  <td>${it.OrderedQty}</td>
                  <td>${it.ProducedQty}</td>
                  <td>${it.DispatchedQty}</td>
                  <td>
                    ${bal > 0 ? `
                      <div style="display:flex;gap:6px;flex-wrap:wrap">
                        <input type="number" id="dQty_${it.Id}" value="${Math.min(bal, Math.max(it.ProducedQty - it.DispatchedQty, bal))}" style="width:85px" />
                        <input type="text" id="dVeh_${it.Id}" placeholder="Vehicle No" value="KA02AM3105" style="width:110px" />
                        <button class="btn btn-success btn-sm" onclick="confirmDispatch(${po.Id}, ${it.Id})">Confirm &amp; Forward</button>
                      </div>
                    ` : '<span class="badge badge-green">Fully Dispatched</span>'}
                  </td>
                </tr>
              `;
            }).join('')).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h3>Dispatched &amp; Forwarded to Accounts</h3></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>DC No</th><th>Date</th><th>Customer</th><th>Item</th><th>Qty</th><th>Vehicle</th><th>Billing Status</th></tr></thead>
          <tbody>
            ${dispatches.map(d => `
              <tr>
                <td><strong>${esc(d.DispatchNo)}</strong></td>
                <td>${esc(d.DispatchDate)}</td>
                <td>${esc(d.CustomerName)}</td>
                <td>${esc(d.ItemName)}</td>
                <td><strong>${d.DispatchedQty}</strong></td>
                <td>${esc(d.VehicleNo)}</td>
                <td><span class="badge ${d.BillingStatus==='BILLED'?'badge-green':'badge-amber'}">${esc(d.BillingStatus)}</span></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.confirmDispatch = async function(poId, lineId) {
  try {
    await api('/api/dispatch/confirm', { method: 'POST', body: JSON.stringify({
      poId, poLineItemId: lineId,
      dispatchedQty: +document.getElementById('dQty_' + lineId).value,
      vehicleNo: document.getElementById('dVeh_' + lineId).value
    }) });
    toast('Dispatch confirmed & forwarded to Accounts!');
    await refreshAll();
  } catch (err) { toast(err.message, 'error'); }
};

// 5. ACCOUNTS
async function renderAccounts(main) {
  const data = await api('/api/accounts/queue');
  const pending = data.pendingDispatches || [];
  const bills = data.saleBills || [];

  main.innerHTML = `
    <div class="card">
      <div class="card-head"><h2>🧾 Accounts — Pending Dispatches for Billing</h2></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>DC No</th><th>Customer</th><th>Item</th><th>Qty</th><th>Type</th><th>Rate (Rs)</th><th>Action</th></tr></thead>
          <tbody>
            ${pending.length === 0 ? '<tr><td colspan="7" class="muted">Koi pending dispatch billing ke liye nahi hai.</td></tr>' : pending.map(d => `
              <tr>
                <td><strong>${esc(d.DispatchNo)}</strong><br><span class="muted">${esc(d.ConfirmedByPaName)}</span></td>
                <td>${esc(d.CustomerName)}</td>
                <td>${esc(d.ItemName)}</td>
                <td><strong>${d.DispatchedQty}</strong></td>
                <td><span class="badge ${d.OrderType==='JOB_WORK'?'badge-amber':'badge-blue'}">${esc(d.OrderType)} (${d.OrderType==='JOB_WORK'?'18%':'5%'})</span></td>
                <td><input type="number" step="0.01" id="bRate_${d.Id}" value="${d.OrderType==='JOB_WORK'?'0.50':'19.85'}" style="width:90px" /></td>
                <td><button class="btn btn-primary btn-sm" onclick="generateBill(${d.Id}, '${esc(d.OrderType)}')">Generate Sale Bill</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h3>Generated Sale Invoices</h3></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Invoice No</th><th>Date</th><th>Customer</th><th>Type / HSN</th><th>Qty</th><th>Subtotal</th><th>GST</th><th>Total</th></tr></thead>
          <tbody>
            ${bills.map(b => `
              <tr>
                <td><strong>${esc(b.InvoiceNo)}</strong></td>
                <td>${esc(b.BillDate)}</td>
                <td>${esc(b.CustomerName)}</td>
                <td><span class="badge">${esc(b.SaleType)} (${esc(b.HsnCode)})</span></td>
                <td>${b.TotalQty}</td>
                <td>₹${b.Subtotal}</td>
                <td>₹${(b.Cgst + b.Sgst).toFixed(2)}</td>
                <td><strong>₹${b.TotalAmount}</strong></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.generateBill = async function(dispId, saleType) {
  try {
    const rate = +document.getElementById('bRate_' + dispId).value;
    const res = await api('/api/accounts/bill', { method: 'POST', body: JSON.stringify({ dispatchId: dispId, saleType, rate }) });
    toast('Sale Bill ' + res.saleBill.InvoiceNo + ' generated!');
    await refreshAll();
  } catch (err) { toast(err.message, 'error'); }
};

// 6. STOCK MANAGER
async function renderStock(main) {
  const data = await api('/api/stock/overview');
  const tabs = [
    { id: 'REEL', label: `Reel Stock (${data.reels.length})` },
    { id: '2_PLY', label: `2 Ply (${data.twoPly.length})` },
    { id: 'PAPER_SHEET', label: `Paper (${data.paper.length})` },
    { id: 'CORRUGATED_BOARD', label: `Boards (${data.boards.length})` },
    { id: 'BOX', label: `Boxes (${data.boxes.length})` },
    { id: 'PAD', label: `Pads (${data.pads.length})` },
    { id: 'PURCHASE', label: '📥 Purchase (AI + Manual)' },
    { id: 'SALE', label: '📤 Direct Sale / Reconcile' },
    ...(hasPerm('ADD_PEOPLE') ? [{ id: 'PEOPLE', label: '👥 Add People' }] : [])
  ];

  main.innerHTML = `
    <div class="subtabs">
      ${tabs.map(t => `<button class="subtab ${t.id===state.stockTab?'active':''}" onclick="switchStockTab('${t.id}')">${t.label}</button>`).join('')}
    </div>
    <div id="stockBody"></div>
  `;
  const body = document.getElementById('stockBody');

  if (state.stockTab === 'REEL') {
    body.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h3>Reel Stock (Live from Opening Excel + Purchases + Corrugation)</h3>
          <input id="reelFilter" placeholder="Search Reel No / GSM / Deckle / Bit..." style="max-width:280px" oninput="filterReels()" />
        </div>
        <div class="table-wrap" style="max-height:460px;overflow:auto">
          <table id="reelTable">
            <thead><tr><th>Reel No</th><th>Particulars</th><th>GSM</th><th>Deckle</th><th>BF</th><th>Current Kg</th><th>Rate</th><th>Flag</th></tr></thead>
            <tbody>
              ${data.reels.slice(0, 250).map(r => `
                <tr>
                  <td><strong>${esc(r.ReelNo)}</strong></td>
                  <td>${esc(r.Particulars)}</td>
                  <td>${r.Gsm}</td>
                  <td>${r.DeckleCm} cm</td>
                  <td>${r.Bf}</td>
                  <td><strong>${r.CurrentWeightKg}</strong></td>
                  <td>₹${r.RatePerKg}</td>
                  <td>${r.Status==='EXHAUSTED'?'<span class="badge">EXHAUSTED</span>':r.IsBitReel?'<span class="badge badge-amber">BIT REEL</span>':'<span class="badge badge-green">FULL</span>'}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (['2_PLY', 'PAPER_SHEET', 'CORRUGATED_BOARD', 'BOX', 'PAD'].includes(state.stockTab)) {
    const map = { '2_PLY': data.twoPly, 'PAPER_SHEET': data.paper, 'CORRUGATED_BOARD': data.boards, 'BOX': data.boxes, 'PAD': data.pads };
    const rows = map[state.stockTab] || [];
    body.innerHTML = `
      <div class="card">
        <div class="card-head"><h3>${esc(state.stockTab)} Ledger</h3></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Item Name</th><th>Available Qty</th><th>Updated</th></tr></thead>
            <tbody>
              ${rows.map(r => `<tr><td><strong>${esc(r.ItemName)}</strong></td><td><strong>${r.Qty}</strong></td><td class="muted">${esc(r.UpdatedAt)}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (state.stockTab === 'PURCHASE') {
    body.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <div class="card-head"><h3>🤖 AI Purchase Bill / DC Upload</h3></div>
          <p class="muted">Reel Bill, Delivery Challan, ya Board Purchase PDF/Photo upload karein — system details auto-fill karega.</p>
          <div class="stack-form">
            <input type="file" id="aiFileInput" accept=".pdf,image/*,.txt,.csv" />
            <button type="button" class="btn btn-primary" onclick="runAiBillParse()">✨ Extract Bill with AI</button>
          </div>
          <div id="aiResultNote" class="muted" style="margin-top:8px"></div>
        </div>

        <div class="card">
          <div class="card-head"><h3>📥 Verify &amp; Save Purchase Entry</h3></div>
          <form class="stack-form" onsubmit="submitPurchaseBill(event)">
            <div class="form-row">
              <label>Bill Type<select id="pType"><option value="REEL">REEL Purchase</option><option value="READY_BOARD">READY_BOARD Purchase</option></select></label>
              <label>Entry Mode<select id="pMode"><option value="MANUAL">MANUAL</option><option value="AI_UPLOAD">AI_UPLOAD</option></select></label>
            </div>
            <div class="form-row">
              <label>Supplier Name<input id="pSupp" value="New Rain (Bangalore) Paper Agencies Pvt Ltd" required /></label>
              <label>Invoice No<input id="pInv" placeholder="e.g. NRB/1780/2627" required /></label>
            </div>
            <div class="form-row">
              <label>DC No<input id="pDc" /></label>
              <label>Vehicle No<input id="pVeh" value="KA02AM3105" /></label>
              <label>Total GST (Rs)<input type="number" step="0.01" id="pGst" value="0" /></label>
            </div>
            <label>Line Items (1 per line: <code>Description | ReelNo | GSM | Deckle | BF | Qty | Rate</code>)
              <textarea id="pLines" rows="4">180 G 101.0 cm 22 Bf Kraft | 5323 | 180 | 101 | 22 | 616 | 45.20</textarea>
            </label>
            <button type="submit" class="btn btn-success btn-lg">Confirm &amp; Add to Stock</button>
          </form>
        </div>
      </div>
      <div class="card">
        <div class="card-head"><h3>Recent Purchase Bills</h3></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Invoice No</th><th>Type</th><th>Supplier</th><th>Mode</th><th>Total</th></tr></thead>
            <tbody>${data.purchaseBills.map(b => `<tr><td>${esc(b.BillDate)}</td><td><strong>${esc(b.InvoiceNo)}</strong></td><td>${esc(b.BillType)}</td><td>${esc(b.SupplierName)}</td><td><span class="badge">${esc(b.EntryMode)}</span></td><td>₹${b.TotalAmount}</td></tr>`).join('')}</tbody>
          </table>
        </div>
      </div>
    `;
  } else if (state.stockTab === 'SALE') {
    body.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <div class="card-head"><h3>📤 Direct Sale Entry (Stock Manager)</h3></div>
          <form class="stack-form" onsubmit="submitDirectSale(event)">
            <label>Stock Category<select id="sStage"><option value="BOX">Box Stock</option><option value="PAD">Pads Stock</option><option value="CORRUGATED_BOARD">Board Stock</option></select></label>
            <label>Item Name (exact name)<input id="sItem" value="Gem Paint 4X4 Ltr Box" required /></label>
            <div class="form-row">
              <label>Customer<input id="sCust" value="Andromeda Packaging Private Limited - Unit 2" /></label>
              <label>Qty<input type="number" id="sQty" value="100" required /></label>
              <label>Rate (Rs)<input type="number" step="0.01" id="sRate" value="20" /></label>
            </div>
            <button type="submit" class="btn btn-primary">Save Sale &amp; Deduct Stock</button>
          </form>
        </div>

        <div class="card">
          <div class="card-head"><h3>🔍 Physical Stock Verification / Reconcile</h3></div>
          <form class="stack-form" onsubmit="submitReconcile(event)">
            <label>Stage<select id="rStage"><option value="BOX">BOX</option><option value="PAD">PAD</option><option value="CORRUGATED_BOARD">CORRUGATED_BOARD</option><option value="2_PLY">2_PLY</option><option value="PAPER_SHEET">PAPER_SHEET</option></select></label>
            <label>Item Name<input id="rItem" placeholder="Exact item name" required /></label>
            <div class="form-row">
              <label>Physical Count Qty<input type="number" id="rQty" required /></label>
              <label>Reason<input id="rReason" value="Physical audit match" required /></label>
            </div>
            <button type="submit" class="btn btn-warn">Update Verified Stock</button>
          </form>
        </div>
      </div>
    `;
  } else if (state.stockTab === 'PEOPLE') {
    body.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <div class="card-head"><h3>👥 Add People (Stock Entry Assistant)</h3></div>
          <p class="muted">Jab zarurat ho, Stock Manager apne assistant ke liye temporary/limited ID bana sakta hai (sirf Purchase/Sale entry ke liye).</p>
          <form class="stack-form" onsubmit="submitSubUser(event)">
            <label>Full Name<input id="suName" placeholder="e.g. Ravi (Stock Helper)" required /></label>
            <div class="form-row">
              <label>Username<input id="suUser" placeholder="e.g. stock2" required /></label>
              <label>PIN<input id="suPin" value="5555" required /></label>
            </div>
            <button type="submit" class="btn btn-primary">Create Stock Assistant ID</button>
          </form>
        </div>
        <div class="card">
          <div class="card-head"><h3>Delegated Stock Entry People</h3></div>
          <table>
            <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th></tr></thead>
            <tbody>${(data.subUsers||[]).map(u => `<tr><td><strong>${esc(u.name)}</strong></td><td>${esc(u.username)}</td><td>${esc(u.roleName)}</td><td><span class="badge badge-green">${u.isActive?'ACTIVE':'DISABLED'}</span></td></tr>`).join('')}</tbody>
          </table>
        </div>
      </div>
    `;
  }
}

window.switchStockTab = async function(t) {
  state.stockTab = t;
  await renderActiveTab();
};

window.filterReels = function() {
  const q = document.getElementById('reelFilter').value.toLowerCase();
  document.querySelectorAll('#reelTable tbody tr').forEach(tr => {
    tr.style.display = tr.textContent.toLowerCase().includes(q) ? '' : 'none';
  });
};

window.runAiBillParse = async function() {
  const inp = document.getElementById('aiFileInput');
  const file = inp.files[0];
  let fileName = file ? file.name : 'New_Rain_Reel_Bill.pdf';
  let mimeType = file ? file.type : 'application/pdf';
  let base64Data = '';
  if (file) {
    base64Data = await new Promise(res => {
      const fr = new FileReader();
      fr.onload = () => res((fr.result || '').split(',')[1] || '');
      fr.readAsDataURL(file);
    });
  }
  try {
    const d = await api('/api/stock/ai-parse-bill', { method: 'POST', body: JSON.stringify({ fileName, mimeType, base64Data }) });
    document.getElementById('pType').value = d.billType || 'REEL';
    document.getElementById('pMode').value = 'AI_UPLOAD';
    document.getElementById('pSupp').value = d.supplierName || '';
    document.getElementById('pInv').value = d.invoiceNo || '';
    document.getElementById('pDc').value = d.dcNo || '';
    document.getElementById('pVeh').value = d.vehicleNo || '';
    document.getElementById('pGst').value = ((d.cgst||0)+(d.sgst||0)).toFixed(2);
    document.getElementById('pLines').value = (d.lines || []).map(l => `${l.description} | ${l.reelNo||''} | ${l.gsm||0} | ${l.deckleCm||0} | ${l.bf||0} | ${l.qty||0} | ${l.rate||0}`).join('\n');
    document.getElementById('aiResultNote').textContent = 'Extracted via: ' + d.extractionMode + (d.aiWarning ? ' (' + d.aiWarning + ')' : ' — Form auto-filled! Verify & click Confirm.');
    toast('Bill auto-extracted! Please verify and save.');
  } catch (err) { toast(err.message, 'error'); }
};

window.submitPurchaseBill = async function(e) {
  e.preventDefault();
  const billType = document.getElementById('pType').value;
  const lines = document.getElementById('pLines').value.split('\n').filter(Boolean).map(row => {
    const p = row.split('|').map(x => x.trim());
    return {
      description: p[0] || 'Material',
      reelNo: p[1] || '',
      gsm: +(p[2] || 0),
      deckleCm: +(p[3] || 0),
      bf: +(p[4] || 0),
      qty: +(p[5] || 0),
      unit: billType === 'REEL' ? 'KG' : 'NOS',
      rate: +(p[6] || 0)
    };
  });
  const gst = +document.getElementById('pGst').value;
  try {
    await api('/api/stock/purchase', { method: 'POST', body: JSON.stringify({
      billType, entryMode: document.getElementById('pMode').value,
      supplierName: document.getElementById('pSupp').value,
      invoiceNo: document.getElementById('pInv').value,
      dcNo: document.getElementById('pDc').value,
      vehicleNo: document.getElementById('pVeh').value,
      cgst: gst / 2, sgst: gst / 2, lines
    }) });
    toast('Purchase Bill saved & stock updated!');
    await refreshAll();
  } catch (err) { toast(err.message, 'error'); }
};

window.submitDirectSale = async function(e) {
  e.preventDefault();
  try {
    await api('/api/stock/sale', { method: 'POST', body: JSON.stringify({
      stage: document.getElementById('sStage').value,
      itemName: document.getElementById('sItem').value,
      customerName: document.getElementById('sCust').value,
      qty: +document.getElementById('sQty').value,
      rate: +document.getElementById('sRate').value
    }) });
    toast('Direct Sale recorded!');
    await refreshAll();
  } catch (err) { toast(err.message, 'error'); }
};

window.submitReconcile = async function(e) {
  e.preventDefault();
  try {
    await api('/api/stock/reconcile', { method: 'POST', body: JSON.stringify({
      stage: document.getElementById('rStage').value,
      itemName: document.getElementById('rItem').value,
      physicalQty: +document.getElementById('rQty').value,
      reason: document.getElementById('rReason').value
    }) });
    toast('Stock reconciled!');
    await refreshAll();
  } catch (err) { toast(err.message, 'error'); }
};

window.submitSubUser = async function(e) {
  e.preventDefault();
  try {
    await api('/api/stock/subusers', { method: 'POST', body: JSON.stringify({
      name: document.getElementById('suName').value,
      username: document.getElementById('suUser').value,
      pin: document.getElementById('suPin').value
    }) });
    toast('Stock Entry Assistant ID created!');
    await refreshAll();
  } catch (err) { toast(err.message, 'error'); }
};

// 7. OWNER ADMIN PANEL
async function renderAdmin(main) {
  const data = await api('/api/admin/overview');
  const s = data.settings;

  main.innerHTML = `
    <div class="grid-2">
      <div class="card">
        <div class="card-head"><h2>🛡️ Policy &amp; Edit Window Lock Settings</h2></div>
        <form class="stack-form" onsubmit="saveAdminSettings(event)">
          <div class="form-row">
            <label>Users Data Modify Limit (Days)
              <input type="number" id="admDays" value="${s.editWindowDays}" min="0" />
            </label>
            <label>High Waste Alert Threshold (%)
              <input type="number" step="0.5" id="admWaste" value="${s.wasteAlertPct}" />
            </label>
          </div>
          <label>Gemini API Key (Optional — for Live AI PDF/Photo Bill OCR)
            <input type="password" id="admKey" value="${s.hasGeminiKey ? '********' : ''}" placeholder="AIza..." />
          </label>
          <button type="submit" class="btn btn-primary">Save Governance Settings</button>
        </form>
      </div>

      <div class="card">
        <div class="card-head"><h3>⏳ Operator Edit Requests (After Lock Window)</h3></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>User</th><th>Log #</th><th>New Out/Waste</th><th>Reason</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              ${(data.editRequests||[]).length === 0 ? '<tr><td colspan="6" class="muted">No pending edit requests.</td></tr>' : data.editRequests.map(r => `
                <tr>
                  <td>${esc(r.RequestedByName)}</td>
                  <td>#${r.RecordId}</td>
                  <td>${r.NewOutputQty} / ${r.NewWasteQty}</td>
                  <td>${esc(r.Reason)}</td>
                  <td><span class="badge">${esc(r.Status)}</span></td>
                  <td>
                    ${r.Status==='PENDING' ? `
                      <button class="btn btn-success btn-sm" onclick="resolveEditReq(${r.Id}, 'APPROVED')">Approve</button>
                      <button class="btn btn-danger btn-sm" onclick="resolveEditReq(${r.Id}, 'REJECTED')">Reject</button>
                    ` : esc(r.ReviewedByName || '')}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h3>🔐 User Access &amp; Permissions Matrix (Owner Control)</h3>
        <button class="btn btn-primary btn-sm" onclick="openNewUserModal()">+ Add New User</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Name / Username</th><th>Role</th><th>Status</th><th>Permissions</th><th>Manage</th></tr></thead>
          <tbody>
            ${data.users.map(u => `
              <tr>
                <td><strong>${esc(u.name)}</strong><br><span class="muted">${esc(u.username)}</span></td>
                <td>${esc(u.roleName)}</td>
                <td><span class="badge ${u.isActive?'badge-green':'badge-red'}">${u.isActive?'ACTIVE':'LOCKED'}</span></td>
                <td style="max-width:340px">${(u.permissions||[]).map(p=>`<span class="badge" style="margin:2px">${esc(p)}</span>`).join('')}</td>
                <td>
                  <button class="btn btn-outline btn-sm" onclick='openEditPermsModal(${JSON.stringify(u)})'>Edit Access</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h3>📜 Full Audit Trail</h3></div>
      <div class="table-wrap" style="max-height:320px;overflow:auto">
        <table>
          <thead><tr><th>Time</th><th>User</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
          <tbody>
            ${data.auditLogs.map(a => `<tr><td class="muted">${esc(a.CreatedAt)}</td><td><strong>${esc(a.UserName)}</strong></td><td><span class="badge">${esc(a.Action)}</span></td><td>${esc(a.EntityType)} #${a.EntityId}</td><td>${esc(a.Details)}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.saveAdminSettings = async function(e) {
  e.preventDefault();
  try {
    await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify({
      editWindowDays: +document.getElementById('admDays').value,
      wasteAlertPct: +document.getElementById('admWaste').value,
      geminiApiKey: document.getElementById('admKey').value
    }) });
    toast('Admin settings updated!');
    await refreshAll();
  } catch (err) { toast(err.message, 'error'); }
};

window.resolveEditReq = async function(requestId, decision) {
  try {
    await api('/api/admin/edit-requests/resolve', { method: 'POST', body: JSON.stringify({ requestId, decision }) });
    toast('Request ' + decision);
    await refreshAll();
  } catch (err) { toast(err.message, 'error'); }
};

window.openEditPermsModal = function(u) {
  openModal('Manage Access — ' + u.name, `
    <form class="stack-form" onsubmit="saveUserPerms(event, ${u.id})">
      <label class="chk-inline"><input type="checkbox" id="permActive" ${u.isActive?'checked':''} /> User Account Active</label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;max-height:300px;overflow:auto">
        ${ALL_PERMS.map(p => `
          <label class="chk-inline"><input type="checkbox" class="permChk" value="${p}" ${(u.permissions||[]).includes(p)?'checked':''} /> ${p}</label>
        `).join('')}
      </div>
      <button type="submit" class="btn btn-primary">Save Permissions</button>
    </form>
  `);
};

window.saveUserPerms = async function(e, userId) {
  e.preventDefault();
  const perms = Array.from(document.querySelectorAll('.permChk:checked')).map(c => c.value);
  try {
    await api('/api/admin/users/permissions', { method: 'PUT', body: JSON.stringify({
      userId, isActive: document.getElementById('permActive').checked, permissions: perms
    }) });
    closeModal();
    toast('Permissions updated!');
    await refreshAll();
  } catch (err) { toast(err.message, 'error'); }
};

window.openNewUserModal = function() {
  openModal('Create New Operator / Staff Account', `
    <form class="stack-form" onsubmit="createNewUser(event)">
      <div class="form-row">
        <label>Full Name<input id="nuName" required /></label>
        <label>Username<input id="nuUser" required /></label>
      </div>
      <div class="form-row">
        <label>PIN<input id="nuPin" value="2222" required /></label>
        <label>Role<select id="nuRole">
          <option value="OP_CORRUGATION">Corrugation Operator</option>
          <option value="OP_PASTING">Pasting Operator</option>
          <option value="OP_ROTARY">Rotary Operator</option>
          <option value="OP_PRINTING">Printing Operator</option>
          <option value="OP_SLOTTING">Slotting Operator</option>
          <option value="OP_DIE_CUTTING">Die Cutting Operator</option>
          <option value="OP_PINNING">Pinning Operator</option>
          <option value="OP_HAND_GLUING">Hand Gluing Operator</option>
          <option value="PRODUCTION_HEAD">Production Head</option>
          <option value="PRODUCTION_ASSISTANT">Production Assistant</option>
          <option value="ACCOUNTS">Accounts</option>
          <option value="STOCK_MANAGER">Stock Manager</option>
        </select></label>
      </div>
      <button type="submit" class="btn btn-primary">Create User</button>
    </form>
  `);
};

window.createNewUser = async function(e) {
  e.preventDefault();
  const sel = document.getElementById('nuRole');
  const roleCode = sel.value;
  const roleName = sel.options[sel.selectedIndex].text;
  const defaultPerm = roleCode.startsWith('OP_') ? ['MACHINE_' + roleCode.replace('OP_', '')] : [roleCode];
  try {
    await api('/api/admin/users', { method: 'POST', body: JSON.stringify({
      name: document.getElementById('nuName').value,
      username: document.getElementById('nuUser').value,
      pin: document.getElementById('nuPin').value,
      roleCode, roleName, permissions: defaultPerm
    }) });
    closeModal();
    toast('User created!');
    await refreshAll();
  } catch (err) { toast(err.message, 'error'); }
};

init();
