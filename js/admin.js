/**
 * LayerCraft Studio — Free Admin Dashboard Logic
 * Works 100% locally (saving to localStorage + exporting products.js / config.js)
 * AND supports optional live cloud sync on Netlify Free Tier via /api/store (Netlify Blobs).
 */
(function () {
  "use strict";

  const STORAGE_OVERRIDE = "layercraft_admin_store_v1";
  const STORAGE_ORDERS = "layercraft_orders_v1";
  const SESSION_ADMIN_PWD = "atom3d_admin_session_pwd";

  const DEFAULT_CFG = deepClone(window.STORE_CONFIG);
  const DEFAULT_PRODUCTS = deepClone(window.PRODUCTS);
  const CATEGORIES = window.CATEGORIES || [];

  const COLOR_HEX_MAP = {
    "matte black": "#1F1F1E",
    "arctic white": "#F2F1EC",
    "signal orange": "#E85D04",
    "terracotta": "#C26D4A",
    "sage grey": "#7E8B82",
    "ocean blue": "#2A5C8A",
    "silk gold": "#C9A24B",
    "warm ivory": "#F0EDE2",
    "olive clay": "#6F7862",
    "silk emerald": "#1F7A5C",
    "carbon black": "#1C1C1B",
    "safety orange": "#E85D04",
  };

  const TRACK_STEPS = [
    "Order Placed",
    "Payment Verified",
    "3D Printing in Studio",
    "Quality Check & Packing",
    "Shipped via Courier",
    "Delivered",
  ];

  let cloudAvailable = false;

  const state = {
    products: [],
    coupons: {},
    settings: {},
    categories: [],
    categoryMeta: {},
    categoryOrder: {},
    openPickerCat: "Limited Time Deals",
    orders: [],
    cloudOrders: [],
    prodSearch: "",
    prodCat: "All",
  };

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function rupee(n) {
    return "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");
  }

  function toast(msg) {
    const wrap = document.getElementById("admToastWrap");
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  function loadLocalOverride() {
    try {
      const raw = localStorage.getItem(STORAGE_OVERRIDE);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function saveLocalOverride() {
    const payload = {
      updatedAt: new Date().toISOString(),
      products: state.products,
      coupons: state.coupons,
      settings: state.settings,
      categories: state.categories,
      categoryMeta: state.categoryMeta,
      categoryOrder: state.categoryOrder,
    };
    try {
      localStorage.setItem(STORAGE_OVERRIDE, JSON.stringify(payload));
    } catch {
      toast("Storage full! Try using an image path/URL instead of a large upload.");
    }
    document.getElementById("admStoreLabel").textContent = state.settings.businessName || "ATOM3D";
  }

  function pickSettingsFromConfig(cfg) {
    return {
      businessName: cfg.businessName,
      tagline: cfg.tagline,
      supportEmail: cfg.supportEmail,
      supportPhone: cfg.supportPhone,
      whatsappNumber: cfg.whatsappNumber,
      cityState: cfg.cityState,
      dispatchNote: cfg.dispatchNote,
      codAdvanceFee: cfg.codAdvanceFee,
      freeShippingThreshold: cfg.freeShippingThreshold,
      standardShippingFee: cfg.standardShippingFee,
      upiId: cfg.upiId,
      upiPayeeName: cfg.upiPayeeName,
      upiQrImagePath: cfg.upiQrImagePath || "",
    };
  }

  function ensureBuiltInCategories() {
    const defaultMeta = window.CATEGORY_META || {};
    if (!state.categories.includes("BTS")) {
      const girlIdx = state.categories.indexOf("Girls' Pick");
      if (girlIdx !== -1) state.categories.splice(girlIdx + 1, 0, "BTS");
      else state.categories.push("BTS");
    }
    if (!state.categoryMeta["BTS"] && defaultMeta["BTS"]) {
      state.categoryMeta["BTS"] = deepClone(defaultMeta["BTS"]);
    }
  }

  function hydrateState(source) {
    state.products = Array.isArray(source?.products) ? deepClone(source.products) : deepClone(DEFAULT_PRODUCTS);
    state.coupons = source?.coupons ? deepClone(source.coupons) : deepClone(DEFAULT_CFG.coupons);
    state.settings = {
      ...pickSettingsFromConfig(DEFAULT_CFG),
      ...(source?.settings || {}),
    };
    state.categories = Array.isArray(source?.categories) && source.categories.length
      ? deepClone(source.categories)
      : deepClone(CATEGORIES);
    state.categoryMeta = source?.categoryMeta && typeof source.categoryMeta === "object"
      ? deepClone(source.categoryMeta)
      : deepClone(window.CATEGORY_META || {});
    state.categoryOrder = source?.categoryOrder && typeof source.categoryOrder === "object"
      ? deepClone(source.categoryOrder)
      : {};
    ensureBuiltInCategories();
    loadOrders();
    renderAll();
  }

  function getAdminPassword() {
    let saved = "";
    try { saved = sessionStorage.getItem(SESSION_ADMIN_PWD) || ""; } catch { /* ignore */ }
    const inputVal = document.getElementById("cloudAdminPwd")?.value || "";
    return saved || inputVal;
  }

  function copyText(text, successMsg) {
    const done = () => toast(successMsg || "Copied!");
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done, () => {
        fallbackCopyText(text);
        done();
      });
      return;
    }
    fallbackCopyText(text);
    done();
  }

  function fallbackCopyText(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch { /* ignore */ }
    ta.remove();
  }

  function formatOrderDate(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function mergeOrderLists(base, incoming) {
    const mergedMap = new Map();
    const put = (o) => {
      if (!o || !o.id) return;
      const key = o.id.toUpperCase();
      const prev = mergedMap.get(key) || {};
      const next = { ...prev };
      Object.entries(o).forEach(([k, v]) => {
        if (v !== undefined && v !== null && !(v === "" && prev[k])) {
          next[k] = v;
        }
      });
      // Keep richer items array (with color/size/customText/price) if incoming is sparse
      if (Array.isArray(o.items) && o.items.length > 0) {
        const incomingHasMeta = o.items.some((i) => i.color || i.size || i.customText);
        const prevHasMeta = Array.isArray(prev.items) && prev.items.some((i) => i.color || i.size || i.customText);
        next.items = !incomingHasMeta && prevHasMeta ? prev.items : o.items;
      }
      mergedMap.set(key, next);
    };
    base.forEach(put);
    incoming.forEach(put);
    return Array.from(mergedMap.values()).sort((a, b) =>
      String(b?.createdAt || "").localeCompare(String(a?.createdAt || ""))
    );
  }

  function loadOrders() {
    let saved = [];
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_ORDERS) || "[]");
    } catch {
      saved = [];
    }
    const overrideTracking = Object.values(loadLocalOverride()?.orderTracking || {});
    const base = mergeOrderLists(DEFAULT_CFG.demoOrders, overrideTracking);
    const withLocal = mergeOrderLists(base, saved);
    state.orders = mergeOrderLists(withLocal, state.cloudOrders);
  }

  function safeHttpUrl(url) {
    const raw = String(url || "").trim();
    if (!raw) return "";
    if (/^https?:\/\//i.test(raw)) return raw;
    return "";
  }

  function buildPublicOrderTracking() {
    const map = {};
    state.orders.forEach((o) => {
      if (!o || !o.id) return;
      map[o.id.toUpperCase()] = {
        id: o.id.toUpperCase(),
        customerName: o.customerName || "Customer",
        city: o.city || "",
        paymentMethod: o.paymentMethod || "prepaid",
        total: Number(o.total) || 0,
        advanceAmount: Number(o.advanceAmount) || 0,
        balanceDue: Number(o.balanceDue) || 0,
        statusIndex: Number(o.statusIndex) || 0,
        paymentVerified: Boolean(o.paymentVerified || o.statusIndex >= 1),
        courierName: o.courierName || "",
        trackingNumber: o.trackingNumber || "",
        trackingUrl: safeHttpUrl(o.trackingUrl),
        eta: o.eta || "",
        items: Array.isArray(o.items)
          ? o.items.map((i) => ({ name: i.name, qty: i.qty || 1, color: i.color || "", size: i.size || "", price: Number(i.price) || 0 }))
          : [],
      };
    });
    return map;
  }

  async function fetchCloudOrders({ silent = false } = {}) {
    if (!cloudAvailable) return false;
    const pwd = getAdminPassword();
    if (!pwd) return false;
    try {
      const res = await fetch("/api/store", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Password": pwd,
          "X-Admin-Action": "list-orders",
        },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok || !Array.isArray(data.orders)) {
        if (!silent) toast(data.error || "Could not load orders from Netlify.");
        return false;
      }
      state.cloudOrders = data.orders;
      loadOrders();
      renderCounts();
      renderOrders();
      if (!silent) toast(`Loaded ${data.orders.length} live order${data.orders.length === 1 ? "" : "s"} from Netlify!`);
      return true;
    } catch {
      if (!silent) toast("Could not reach Netlify to refresh orders.");
      return false;
    }
  }

  async function syncOrderToCloud(orderObj) {
    if (!cloudAvailable) return false;
    const pwd = getAdminPassword();
    if (!pwd) return false;
    try {
      const res = await fetch("/api/store", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Password": pwd,
          "X-Admin-Action": "save-order",
        },
        body: JSON.stringify({ order: orderObj }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok && data.order) {
        const idUpper = data.order.id.toUpperCase();
        const idx = state.cloudOrders.findIndex((o) => (o.id || "").toUpperCase() === idUpper);
        if (idx !== -1) state.cloudOrders[idx] = data.order;
        else state.cloudOrders.unshift(data.order);
        loadOrders();
        renderCounts();
        renderOrders();
        return true;
      }
      toast(data.error || "Saved locally, but failed to sync to Netlify.");
      return false;
    } catch {
      toast("Saved locally (Netlify unreachable right now).");
      return false;
    }
  }

  function saveOrderRecord(orderObj) {
    let saved = [];
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_ORDERS) || "[]");
    } catch {
      saved = [];
    }
    const idUpper = orderObj.id.toUpperCase();
    const idx = saved.findIndex((o) => (o.id || "").toUpperCase() === idUpper);
    if (idx !== -1) {
      saved[idx] = { ...saved[idx], ...orderObj };
    } else {
      saved.unshift(orderObj);
    }
    localStorage.setItem(STORAGE_ORDERS, JSON.stringify(saved));

    const cIdx = state.cloudOrders.findIndex((o) => (o.id || "").toUpperCase() === idUpper);
    if (cIdx !== -1) {
      state.cloudOrders[cIdx] = { ...state.cloudOrders[cIdx], ...orderObj };
    }

    // Also mirror ONLY non-PII public tracking fields inside local override so index.html updates immediately
    const existingOverride = loadLocalOverride() || {};
    loadOrders();
    try {
      localStorage.setItem(
        STORAGE_OVERRIDE,
        JSON.stringify({
          ...existingOverride,
          updatedAt: new Date().toISOString(),
          products: state.products,
          coupons: state.coupons,
          settings: state.settings,
          orderTracking: buildPublicOrderTracking(),
        })
      );
    } catch {
      /* ignore quota */
    }
  }

  async function saveOrderStatus(orderId, newIndex) {
    const existing = state.orders.find((o) => o.id.toUpperCase() === orderId.toUpperCase());
    if (!existing) return;
    const updated = {
      ...existing,
      statusIndex: newIndex,
      paymentVerified: newIndex >= 1 ? true : Boolean(existing.paymentVerified),
    };
    saveOrderRecord(updated);
    renderOrders();
    renderCounts();
    const synced = await syncOrderToCloud(updated);
    toast(`Order ${orderId} updated to "${TRACK_STEPS[newIndex]}"${synced ? " (live!)" : ""}`);
  }

  function unlockAdminShell(sessionPwd = "") {
    document.getElementById("admLockScreen").hidden = true;
    document.getElementById("admAppShell").hidden = false;
    if (sessionPwd) {
      try { sessionStorage.setItem(SESSION_ADMIN_PWD, sessionPwd); } catch { /* ignore */ }
      const cloudPwdInput = document.getElementById("cloudAdminPwd");
      if (cloudPwdInput) cloudPwdInput.value = sessionPwd;
      if (cloudAvailable) fetchCloudOrders({ silent: true });
    }
  }

  function lockAdminShell() {
    try { sessionStorage.removeItem(SESSION_ADMIN_PWD); } catch { /* ignore */ }
    document.getElementById("admAppShell").hidden = true;
    document.getElementById("admLockScreen").hidden = false;
    const pwdInput = document.getElementById("admLoginPwd");
    if (pwdInput) pwdInput.value = "";
    const err = document.getElementById("admLockErr");
    if (err) err.hidden = true;
  }

  async function verifyAdminPassword(pwd) {
    const res = await fetch("/api/store", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Password": pwd,
        "X-Admin-Action": "verify",
      },
      body: JSON.stringify({}),
    });
    const json = await res.json().catch(() => ({}));
    return { ok: Boolean(res.ok && json.ok), error: json.error || "Incorrect admin password." };
  }

  async function detectCloudMode() {
    const pill = document.getElementById("admModePill");
    const subtitle = document.getElementById("admLockSubtitle");
    const lockForm = document.getElementById("admLockForm");
    const localGate = document.getElementById("admLocalGate");

    try {
      const res = await fetch("/api/store", { cache: "no-store" });
      if (!res.ok) throw new Error("no-api");
      const json = await res.json();
      if (json && json.cloudEnabled) {
        cloudAvailable = true;
        pill.textContent = "Netlify Cloud Locked";
        pill.classList.add("cloud");

        if (json.data && !loadLocalOverride()) {
          hydrateState(json.data);
          if (json.data.orderTracking) {
            const map = new Map(state.orders.map((o) => [o.id.toUpperCase(), o]));
            Object.values(json.data.orderTracking).forEach((o) => {
              if (o && o.id) map.set(o.id.toUpperCase(), { ...(map.get(o.id.toUpperCase()) || {}), ...o });
            });
            state.orders = Array.from(map.values());
            renderCounts();
            renderOrders();
          }
        }

        let savedPwd = "";
        try { savedPwd = sessionStorage.getItem(SESSION_ADMIN_PWD) || ""; } catch { /* ignore */ }
        if (savedPwd) {
          const check = await verifyAdminPassword(savedPwd).catch(() => ({ ok: false }));
          if (check.ok) {
            unlockAdminShell(savedPwd);
            return;
          }
          try { sessionStorage.removeItem(SESSION_ADMIN_PWD); } catch { /* ignore */ }
        }

        subtitle.textContent = "Protected by Netlify server-side password verification.";
        lockForm.hidden = false;
        localGate.hidden = true;
        return;
      }
      subtitle.textContent = "ADMIN_PASSWORD is not set in Netlify yet — opening local preview.";
      lockForm.hidden = true;
      localGate.hidden = false;
    } catch {
      subtitle.textContent = "Local preview on your computer.";
      lockForm.hidden = true;
      localGate.hidden = false;
    }
  }

  /* --------------------------------------------------------------------------
     Tabs
  -------------------------------------------------------------------------- */
  function switchTab(name) {
    document.querySelectorAll(".adm-tab").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-tab") === name);
    });
    document.querySelectorAll(".adm-panel").forEach((p) => {
      p.hidden = p.id !== `panel-${name}`;
    });
    if (name === "orders" && cloudAvailable) {
      fetchCloudOrders({ silent: true });
    }
  }

  /* --------------------------------------------------------------------------
     Render Functions
  -------------------------------------------------------------------------- */
  function renderCounts() {
    document.getElementById("tabCountProducts").textContent = state.products.length;
    const catCountEl = document.getElementById("tabCountCats");
    if (catCountEl) catCountEl.textContent = Math.max(0, state.categories.length - 1);
    document.getElementById("tabCountCoupons").textContent = Object.keys(state.coupons).length;
    document.getElementById("tabCountOrders").textContent = state.orders.length;
    document.getElementById("admStoreLabel").textContent = state.settings.businessName || "ATOM3D";
  }

  function getProductCategories(p) {
    if (!p) return [];
    const set = new Set();
    if (p.category && p.category !== "All") set.add(p.category);
    if (Array.isArray(p.categories)) {
      p.categories.forEach((c) => {
        if (c && c !== "All") set.add(c);
      });
    }
    if (Array.isArray(p.audience)) {
      if (p.audience.includes("boys")) set.add("Boyz' Picks");
      if (p.audience.includes("girlies")) set.add("Girls' Pick");
    }
    state.categories.forEach((cat) => {
      if (cat === "All") return;
      const meta = state.categoryMeta[cat];
      if (meta && Array.isArray(meta.productIds) && meta.productIds.includes(p.id)) {
        set.add(cat);
      }
    });
    return Array.from(set).filter((c) => state.categories.includes(c));
  }

  function matchesAdminCategory(p, cat) {
    if (cat === "All") return true;
    if (p.category === cat) return true;
    if (Array.isArray(p.categories) && p.categories.includes(cat)) return true;
    if (cat === "Boyz' Picks" && Array.isArray(p.audience) && p.audience.includes("boys")) return true;
    if (cat === "Girls' Pick" && Array.isArray(p.audience) && p.audience.includes("girlies")) return true;
    const meta = state.categoryMeta[cat];
    if (meta && Array.isArray(meta.productIds) && meta.productIds.includes(p.id)) return true;
    return false;
  }

  function getOrderedRowsForCategory(cat) {
    const base = state.products
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => matchesAdminCategory(p, cat));
    const order = state.categoryOrder[cat];
    if (!Array.isArray(order) || order.length === 0) return base;
    const pos = new Map(order.map((id, i) => [id, i]));
    return base.sort((a, b) => {
      const ia = pos.has(a.p.id) ? pos.get(a.p.id) : 9999;
      const ib = pos.has(b.p.id) ? pos.get(b.p.id) : 9999;
      return ia - ib;
    });
  }

  function moveProductInCategory(prodId, direction) {
    const cat = state.prodCat;
    const orderedIds = getOrderedRowsForCategory(cat).map(({ p }) => p.id);
    const i = orderedIds.indexOf(prodId);
    if (i === -1) return;
    const target = i + direction;
    if (target < 0 || target >= orderedIds.length) return;
    [orderedIds[i], orderedIds[target]] = [orderedIds[target], orderedIds[i]];
    state.categoryOrder[cat] = orderedIds;
    saveLocalOverride();
    renderProducts();
    toast(`Updated order for "${cat}"`);
  }

  function reorderProductByDrag(draggedId, targetId) {
    if (!draggedId || !targetId || draggedId === targetId) return;
    const cat = state.prodCat;
    const orderedIds = getOrderedRowsForCategory(cat).map(({ p }) => p.id);
    const fromIdx = orderedIds.indexOf(draggedId);
    const toIdx = orderedIds.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const [moved] = orderedIds.splice(fromIdx, 1);
    orderedIds.splice(toIdx, 0, moved);
    state.categoryOrder[cat] = orderedIds;
    saveLocalOverride();
    renderProducts();
    toast(`Rearranged "${cat}" grid order!`);
  }

  function isInAnyDealCategory(prodId) {
    return state.categories.some((c) => {
      const m = state.categoryMeta[c];
      return m?.isDeal && Array.isArray(m.productIds) && m.productIds.includes(prodId);
    });
  }

  function formatCatOptionLabel(cat) {
    const meta = state.categoryMeta[cat] || {};
    if (meta.isDeal) return `🔥 ${cat}`;
    if (meta.theme === "bts" || cat.toLowerCase() === "bts") return `💜 ${cat}`;
    return cat;
  }

  function renderCategorySelects() {
    const filterSel = document.getElementById("admCatFilter");
    const modalSel = document.getElementById("pCategory");
    const multiWrap = document.getElementById("pMultiCatsChecklist");
    const allCats = state.categories.filter((c) => c !== "All");

    filterSel.innerHTML = state.categories.map(
      (c) => `<option value="${esc(c)}" ${c === state.prodCat ? "selected" : ""}>${c === "All" ? "All Categories" : esc(formatCatOptionLabel(c))}</option>`
    ).join("");
    modalSel.innerHTML = allCats
      .map((c) => `<option value="${esc(c)}">${esc(formatCatOptionLabel(c))}</option>`)
      .join("");
    if (multiWrap) {
      multiWrap.innerHTML = allCats
        .map(
          (c) => `<label class="cp-check"><input type="checkbox" name="pMultiCat" value="${esc(c)}" /><span>${esc(formatCatOptionLabel(c))}</span></label>`
        )
        .join("");
    }
  }

  function renderProducts() {
    const wrap = document.getElementById("admProdList");
    const hint = document.getElementById("admOrderHint");
    const q = state.prodSearch.trim().toLowerCase();

    if (hint) {
      hint.innerHTML = q
        ? `Clear search to rearrange the <strong>${esc(state.prodCat)}</strong> grid order.`
        : `Arranging grid order for <strong>${esc(state.prodCat)}</strong> — use <strong>↑ / ↓</strong> buttons or drag <strong>⋮⋮</strong> handles. Click <strong>Publish Free</strong> when done!`;
    }

    const rows = getOrderedRowsForCategory(state.prodCat).filter(({ p }) => {
      if (q && !`${p.name} ${p.category} ${p.material}`.toLowerCase().includes(q)) return false;
      return true;
    });

    if (rows.length === 0) {
      wrap.innerHTML = `<div class="adm-card" style="text-align:center;color:var(--muted)">No matching products in <strong>${esc(state.prodCat)}</strong>. Try clearing search or add products in <strong>Categories &amp; Deals</strong>.</div>`;
      return;
    }

    const canReorder = !q;
    wrap.innerHTML = rows
      .map(({ p, idx }, pos) => {
        const effPrice = isInAnyDealCategory(p.id) && Number(p.dealPrice) > 0 ? Number(p.dealPrice) : Number(p.price);
        const disc = p.mrp > effPrice ? Math.round(((p.mrp - effPrice) / p.mrp) * 100) : 0;
        const inDeal = isInAnyDealCategory(p.id);
        const prodCats = getProductCategories(p);
        const catSummary = prodCats.length ? prodCats.join(" • ") : p.category;
        return `
          <div class="prod-row" data-pidx="${idx}" data-pid="${esc(p.id)}" ${canReorder ? 'draggable="true"' : ""}>
            <div class="reorder-col">
              <button type="button" class="move-btn" data-move-prod="${esc(p.id)}" data-dir="-1" title="Move up" ${!canReorder || pos === 0 ? "disabled" : ""}>▲</button>
              <span class="drag-handle" title="Drag to reorder">⋮⋮</span>
              <button type="button" class="move-btn" data-move-prod="${esc(p.id)}" data-dir="1" title="Move down" ${!canReorder || pos === rows.length - 1 ? "disabled" : ""}>▼</button>
            </div>
            <img src="${esc(p.image)}" alt="${esc(p.name)}" />
            <div class="pr-info">
              <strong>${esc(p.name)}${disc > 0 ? `<span class="disc-pill">-${disc}%</span>` : ""}${inDeal ? `<span class="deal-mini-pill">🔥 DEAL ${p.dealPrice ? rupee(p.dealPrice) : ""}</span>` : ""}</strong>
              <span class="pr-meta">#${pos + 1} in ${esc(state.prodCat)} &bull; ${esc(catSummary)} &bull; ${esc(p.material || "PLA")}</span>
            </div>
            <div class="pr-prices">
              <div>
                <label>Price (₹)</label>
                <input type="number" min="1" value="${p.price}" data-inline-price="${idx}" />
              </div>
              <div>
                <label>MRP (₹)</label>
                <input type="number" min="0" value="${p.mrp || p.price}" data-inline-mrp="${idx}" />
              </div>
            </div>
            <div class="pr-actions">
              <button type="button" class="btn btn-outline btn-sm" data-edit-prod="${idx}">Edit</button>
              <button type="button" class="btn btn-danger-outline btn-sm" data-del-prod="${idx}">Delete</button>
            </div>
          </div>`;
      })
      .join("");
  }

  function renderCategoryManager() {
    const wrap = document.getElementById("admCatMgrList");
    if (!wrap) return;
    const builtIn = new Set(["All", "Boyz' Picks", "Girls' Pick"]);

    wrap.innerHTML = state.categories
      .map((cat, idx) => {
        if (cat === "All") return "";
        const meta = state.categoryMeta[cat] || { short: cat, subtitle: "", image: "assets/prod-lamp.jpg" };
        const isDeal = Boolean(meta.isDeal);
        const supportsPicker = isDeal || Array.isArray(meta.productIds);
        const isOpen = state.openPickerCat === cat;
        const selectedIds = new Set(Array.isArray(meta.productIds) ? meta.productIds : []);
        const count = state.products.filter((p) => matchesAdminCategory(p, cat)).length;

        const pickerHtml = isOpen
          ? `<div class="cm-picker">
              <div class="row-end" style="justify-content:space-between;">
                <span style="font-size:12.5px;color:var(--ink-2)"><strong>Select products to show in ${isDeal ? "🔥 " : ""}${esc(cat)}</strong>${isDeal ? " (enter optional special Deal Price ₹):" : ":"}</span>
                <button type="button" class="btn btn-outline btn-sm" data-toggle-picker="${esc(cat)}">Done</button>
              </div>
              <div class="cm-prod-grid">
                ${state.products
                  .map((p) => {
                    const checked = selectedIds.has(p.id);
                    return `
                      <div class="cm-prod-item">
                        <label>
                          <input type="checkbox" data-cat-pick="${esc(cat)}" data-prod-id="${esc(p.id)}" ${checked ? "checked" : ""} />
                          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(p.name)}</span>
                        </label>
                        ${
                          isDeal
                            ? `<input type="number" class="cm-deal-price-input" min="1" placeholder="₹${p.price}" value="${p.dealPrice || ""}" data-set-deal-price="${esc(p.id)}" title="Deal price (₹) — leave blank to use ₹${p.price}" />`
                            : `<small class="mono" style="color:var(--muted)">₹${p.price}</small>`
                        }
                      </div>`;
                  })
                  .join("")}
              </div>
            </div>`
          : "";

        return `
          <div class="cat-mgr-card ${isDeal ? "is-deal" : ""}">
            <div class="cm-top">
              <div class="cm-left">
                <img src="${esc(meta.image || "assets/prod-lamp.jpg")}" alt="${esc(cat)}" />
                <div>
                  <strong>${isDeal ? "🔥 " : meta.theme === "bts" || cat.toLowerCase() === "bts" ? "💜 " : ""}${esc(cat)}${isDeal ? `<span class="deal-mini-pill">ANIMATED FLAMES</span>` : ""}${meta.theme === "bts" || cat.toLowerCase() === "bts" ? `<span class="disc-pill" style="background:rgba(168,85,247,0.2);color:#e9d5ff;border-color:rgba(168,85,247,0.45);">BORAHAE FX</span>` : ""}</strong>
                  <div class="pr-meta">${esc(meta.subtitle || "Category")} &bull; ${count} product${count === 1 ? "" : "s"}</div>
                </div>
              </div>
              <div class="cm-actions">
                <button type="button" class="move-btn" data-move-cat="${idx}" data-dir="-1" title="Move category left/up" ${idx <= 1 ? "disabled" : ""}>▲</button>
                <button type="button" class="move-btn" data-move-cat="${idx}" data-dir="1" title="Move category right/down" ${idx >= state.categories.length - 1 ? "disabled" : ""}>▼</button>
                ${supportsPicker || !builtIn.has(cat) ? `<button type="button" class="btn btn-primary btn-sm" data-toggle-picker="${esc(cat)}">${isOpen ? "Hide Picker" : isDeal ? "Select Deal Products" : "Pick Products"}</button>` : ""}
                <button type="button" class="btn btn-outline btn-sm" data-jump-reorder="${esc(cat)}">Arrange Grid</button>
                ${!builtIn.has(cat) && cat !== "Limited Time Deals" ? `<button type="button" class="btn btn-danger-outline btn-sm" data-del-cat="${esc(cat)}">Delete</button>` : ""}
              </div>
            </div>
            ${pickerHtml}
          </div>`;
      })
      .join("");
  }

  function renderCoupons() {
    const wrap = document.getElementById("admCouponList");
    const checklist = document.getElementById("cProductsChecklist");
    if (checklist) {
      checklist.innerHTML = state.products
        .map(
          (p) =>
            `<label class="cp-check"><input type="checkbox" name="cProdId" value="${esc(p.id)}" /><span>${esc(p.name)}</span></label>`
        )
        .join("");
    }

    const entries = Object.entries(state.coupons);
    if (entries.length === 0) {
      wrap.innerHTML = `<div class="adm-card" style="text-align:center;color:var(--muted)">No coupon codes active. Add one above!</div>`;
      return;
    }
    wrap.innerHTML = entries
      .map(([code, c]) => {
        const typeDesc =
          c.type === "percent"
            ? `${c.value}% OFF`
            : c.type === "flat"
              ? `${rupee(c.value)} OFF`
              : "FREE SHIPPING";
        const scopedIds = Array.isArray(c.productIds) ? c.productIds.filter(Boolean) : [];
        const scopeBadge = scopedIds.length
          ? `<span class="scope-pill">Only: ${esc(
              scopedIds
                .map((id) => state.products.find((p) => p.id === id)?.name || id)
                .join(", ")
            )}</span>`
          : `<span class="scope-pill all">Entire Cart</span>`;
        return `
          <div class="coupon-row">
            <div>
              <span class="coupon-code">${esc(code)}</span>
              <strong>${typeDesc}</strong>
              ${scopeBadge}
              <span style="color:var(--muted);font-size:13px;margin-left:8px;">Min order ${rupee(c.minOrder)} &bull; ${esc(c.label)}</span>
            </div>
            <button type="button" class="btn btn-danger-outline btn-sm" data-del-coupon="${esc(code)}">Remove</button>
          </div>`;
      })
      .join("");
  }

  function renderSettings() {
    const s = state.settings;
    document.getElementById("sBusinessName").value = s.businessName || "";
    document.getElementById("sCityState").value = s.cityState || "";
    document.getElementById("sTagline").value = s.tagline || "";
    document.getElementById("sDispatchNote").value = s.dispatchNote || "";
    document.getElementById("sCodAdvance").value = s.codAdvanceFee ?? 50;
    document.getElementById("sFreeShip").value = s.freeShippingThreshold ?? 999;
    document.getElementById("sShipFee").value = s.standardShippingFee ?? 69;
    document.getElementById("sUpiId").value = s.upiId || "";
    document.getElementById("sUpiName").value = s.upiPayeeName || "";
    document.getElementById("sQrPath").value = s.upiQrImagePath || "";
    document.getElementById("sWhatsapp").value = s.whatsappNumber || "";
    document.getElementById("sPhone").value = s.supportPhone || "";
    document.getElementById("sEmail").value = s.supportEmail || "";
  }

  function formatShippingLabel(o) {
    const lines = [
      `Order ID: ${o.id}`,
      `Name: ${o.customerName || "Customer"}`,
    ];
    if (o.phone) lines.push(`Phone: ${o.phone}`);
    if (o.email) lines.push(`Email: ${o.email}`);
    const addrMain = o.addressLine1 || o.address || o.city || "";
    if (addrMain) lines.push(`Address: ${addrMain}`);
    if (o.landmark && !String(addrMain).toLowerCase().includes(String(o.landmark).toLowerCase())) {
      lines.push(`Landmark: ${o.landmark}`);
    }
    const cityState = [o.cityName, o.stateName].filter(Boolean).join(", ") || o.city || "";
    if (cityState && !String(addrMain).includes(cityState)) lines.push(`City/State: ${cityState}`);
    if (o.pincode && !String(addrMain).includes(String(o.pincode))) lines.push(`PIN Code: ${o.pincode}`);
    if (o.paymentMethod === "cod") {
      lines.push(`COD Balance to Collect: ${rupee(o.balanceDue)}`);
    } else {
      lines.push(`Payment: Prepaid Full (${rupee(o.total)})`);
    }
    return lines.join("\n");
  }

  function renderOrders() {
    const wrap = document.getElementById("admOrderList");
    if (state.orders.length === 0) {
      wrap.innerHTML = `<div class="adm-card" style="text-align:center;color:var(--muted)">No orders recorded yet. New customer orders placed on your site appear here automatically, or click <strong>+ Add Order Manually</strong> to add a WhatsApp order.</div>`;
      return;
    }
    wrap.innerHTML = state.orders
      .map((o) => {
        const isVerified = Boolean(o.paymentVerified || o.statusIndex >= 1);
        const safeUrl = safeHttpUrl(o.trackingUrl);
        const placedStr = formatOrderDate(o.createdAt);
        const rawDigits = String(o.phone || "").replace(/\D/g, "");
        const hasRealPhone = rawDigits.length >= 10 && !String(o.phone || "").includes("X");
        const waPhone = rawDigits.length === 10 ? `91${rawDigits}` : rawDigits;
        const waMsg = encodeURIComponent(`Hi ${o.customerName || ""}, regarding your ATOM3D order ${o.id}: `);

        const primaryAddr = o.addressLine1 || o.address || "";
        const showLandmark = o.landmark && o.landmark.trim();
        const cityStateLine = [o.cityName, o.stateName].filter(Boolean).join(", ") || o.city || "";
        const showCityState = cityStateLine && (!primaryAddr || !primaryAddr.includes(cityStateLine));
        const showPincode = o.pincode && (!primaryAddr || !primaryAddr.includes(String(o.pincode)));
        const hasAnyFullAddr = Boolean(o.addressLine1 || o.address || o.landmark || o.pincode);

        const subtotalVal = Number(o.subtotal) > 0 ? Number(o.subtotal) : null;
        const discountVal = Number(o.discount) > 0 ? Number(o.discount) : 0;
        const shippingVal = o.shipping !== undefined && o.shipping !== null ? Number(o.shipping) : null;
        const itemsList = Array.isArray(o.items) ? o.items : [];

        return `
        <div class="order-card" data-order-card="${esc(o.id)}">
          <div class="oc-top">
            <div>
              <div class="oc-id-row">
                <strong class="mono">${esc(o.id)}</strong> &bull; <strong>${esc(o.customerName)}</strong>
                <span class="pay-status-pill ${isVerified ? "verified" : ""}">
                  ${isVerified ? "Payment Verified ✓" : "Pending Verification"}
                </span>
              </div>
              <div class="oc-date">${placedStr ? `Placed: ${esc(placedStr)}` : "Placed date not recorded"}</div>
            </div>
            <select class="input select-fit" data-order-status="${esc(o.id)}">
              ${TRACK_STEPS.map((st, idx) => `<option value="${idx}" ${idx === o.statusIndex ? "selected" : ""}>${idx + 1}. ${esc(st)}</option>`).join("")}
            </select>
          </div>

          <div class="oc-info-grid">
            <div class="oc-info-box">
              <div class="oc-info-head">
                <span class="oc-info-label">Customer &amp; Contact</span>
              </div>
              <div class="oc-detail-row"><span>Name</span><strong>${esc(o.customerName || "—")}</strong></div>
              <div class="oc-detail-row"><span>Phone</span><strong class="mono">${o.phone ? esc(o.phone) : `<em class="oc-muted">Not provided</em>`}</strong></div>
              <div class="oc-detail-row"><span>Email</span><strong>${o.email ? `<a href="mailto:${esc(o.email)}" style="text-decoration:underline">${esc(o.email)}</a>` : `<em class="oc-muted">Not provided</em>`}</strong></div>
              ${
                hasRealPhone
                  ? `<div class="oc-contact-links">
                      <a href="tel:${esc(rawDigits)}" class="oc-mini-link">Call</a>
                      <a href="https://wa.me/${esc(waPhone)}?text=${waMsg}" target="_blank" rel="noopener noreferrer" class="oc-mini-link wa">WhatsApp</a>
                    </div>`
                  : ""
              }
            </div>

            <div class="oc-info-box">
              <div class="oc-info-head">
                <span class="oc-info-label">Delivery Address</span>
                <button type="button" class="oc-link-btn" data-copy-address="${esc(o.id)}">Copy Label</button>
              </div>
              ${
                primaryAddr
                  ? `<p class="oc-addr-text">${esc(primaryAddr)}</p>`
                  : cityStateLine
                    ? `<p class="oc-addr-text">${esc(cityStateLine)}</p>`
                    : `<p class="oc-muted" style="margin:0">Address not provided</p>`
              }
              ${showLandmark ? `<div class="oc-landmark"><strong>Landmark:</strong> ${esc(o.landmark)}</div>` : ""}
              ${showCityState ? `<div class="oc-muted">${esc(cityStateLine)}</div>` : ""}
              ${showPincode ? `<div class="oc-detail-row" style="margin-top:4px"><span>PIN Code</span><strong class="mono">${esc(o.pincode)}</strong></div>` : ""}
              ${!hasAnyFullAddr ? `<div class="oc-muted" style="margin-top:4px">Only city/state saved (older or demo order).</div>` : ""}
            </div>

            <div class="oc-info-box">
              <div class="oc-info-head">
                <span class="oc-info-label">Payment Details</span>
              </div>
              <div class="oc-detail-row"><span>Mode</span><strong>${o.paymentMethod === "cod" ? "COD (Advance + Balance)" : "Full Prepaid (UPI)"}</strong></div>
              <div class="oc-detail-row">
                <span>UPI Reference No.</span>
                <strong>
                  ${
                    o.utr
                      ? `<span class="oc-utr-row"><span class="mono">${esc(o.utr)}</span><button type="button" class="oc-link-btn" data-copy-utr="${esc(o.utr)}">Copy</button></span>`
                      : `<em class="oc-muted">Not provided</em>`
                  }
                </strong>
              </div>
              ${subtotalVal !== null ? `<div class="oc-detail-row"><span>Subtotal</span><strong>${rupee(subtotalVal)}</strong></div>` : ""}
              ${discountVal > 0 ? `<div class="oc-detail-row"><span>Discount${o.couponCode ? ` (${esc(o.couponCode)})` : ""}</span><strong style="color:var(--green)">−${rupee(discountVal)}</strong></div>` : ""}
              ${shippingVal !== null ? `<div class="oc-detail-row"><span>Shipping</span><strong>${shippingVal === 0 ? "FREE" : rupee(shippingVal)}</strong></div>` : ""}
              <div class="oc-detail-row total-row"><span>Grand Total</span><strong>${rupee(o.total)}</strong></div>
              ${
                o.paymentMethod === "cod"
                  ? `<div class="oc-detail-row"><span>Advance Paid</span><strong>${rupee(o.advanceAmount)}</strong></div>
                     <div class="oc-detail-row"><span>Balance on Delivery</span><strong style="color:var(--accent-hover)">${rupee(o.balanceDue)}</strong></div>`
                  : `<div class="oc-detail-row"><span>Paid Now</span><strong style="color:var(--green)">${rupee(o.advanceAmount || o.total)}</strong></div>`
              }
            </div>
          </div>

          <div class="oc-items-box">
            <span class="oc-info-label">Items Ordered (${itemsList.reduce((s, i) => s + (Number(i.qty) || 1), 0)})</span>
            <ul class="oc-items-list">
              ${itemsList
                .map((i) => {
                  const qty = Number(i.qty) || 1;
                  const variants = [i.color ? `Color: ${i.color}` : "", i.size ? `Size: ${i.size}` : ""].filter(Boolean).join(" • ");
                  const linePrice = Number(i.price) > 0 ? rupee(Number(i.price) * qty) : "";
                  return `
                  <li class="oc-item-row">
                    <div>
                      <strong>${qty}× ${esc(i.name)}</strong>
                      ${variants ? `<div class="oc-item-meta">${esc(variants)}</div>` : ""}
                      ${i.customText ? `<div class="oc-item-note">Custom Note: "${esc(i.customText)}"</div>` : ""}
                    </div>
                    ${linePrice ? `<strong class="mono">${linePrice}</strong>` : ""}
                  </li>`;
                })
                .join("")}
            </ul>
          </div>

          <div class="oc-track-box">
            <div class="oc-track-grid">
              <div>
                <label>Courier Name</label>
                <input type="text" class="input" data-o-courier="${esc(o.id)}" value="${esc(o.courierName || "")}" placeholder="e.g. Delhivery, DTDC" />
              </div>
              <div>
                <label>Tracking ID / AWB</label>
                <input type="text" class="input mono" data-o-awb="${esc(o.id)}" value="${esc(o.trackingNumber || "")}" placeholder="e.g. DLV984512" />
              </div>
              <div>
                <label>Shipment Tracking Link (https://...)</label>
                <input type="url" class="input" data-o-url="${esc(o.id)}" value="${esc(o.trackingUrl || "")}" placeholder="https://www.delhivery.com/track/..." />
              </div>
              <div>
                <label>ETA / Status Note</label>
                <input type="text" class="input" data-o-eta="${esc(o.id)}" value="${esc(o.eta || "")}" placeholder="Est. Delivery: 2 Jan" />
              </div>
            </div>
            <div class="oc-track-actions">
              <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
                <button type="button" class="btn ${isVerified ? "btn-outline" : "btn-verify"} btn-sm" data-verify-order="${esc(o.id)}">
                  ${isVerified ? "Verified ✓ (Undo)" : "✓ Mark Payment Verified"}
                </button>
                ${safeUrl ? `<a href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">Open Link &nearr;</a>` : ""}
              </div>
              <button type="button" class="btn btn-dark btn-sm" data-save-tracking="${esc(o.id)}">Save Tracking Details</button>
            </div>
          </div>
        </div>`;
      })
      .join("");
  }

  function renderAll() {
    renderCounts();
    renderCategorySelects();
    renderProducts();
    renderCategoryManager();
    renderCoupons();
    renderSettings();
    renderOrders();
  }

  /* --------------------------------------------------------------------------
     Add / Edit Product Modal
  -------------------------------------------------------------------------- */
  function syncMultiCatChecks(selectedSet) {
    document.querySelectorAll('input[name="pMultiCat"]').forEach((cb) => {
      cb.checked = selectedSet.has(cb.value);
    });
  }

  function openProdModal(editIdx = null) {
    renderCategorySelects();
    document.getElementById("pEditIdx").value = editIdx === null ? "" : String(editIdx);
    const title = document.getElementById("prodModalTitle");
    const catSelect = document.getElementById("pCategory");
    const allCats = state.categories.filter((c) => c !== "All");

    if (editIdx === null) {
      title.textContent = "Add New Product";
      const defaultCat = state.prodCat !== "All" && allCats.includes(state.prodCat)
        ? state.prodCat
        : (allCats.find((c) => !state.categoryMeta[c]?.isDeal && c !== "Boyz' Picks" && c !== "Girls' Pick") || allCats[0] || "Desk & Tech");
      document.getElementById("pName").value = "";
      catSelect.value = defaultCat;
      document.getElementById("pPrice").value = 399;
      document.getElementById("pDealPrice").value = "";
      document.getElementById("pMrp").value = 599;
      document.getElementById("pDispatch").value = 24;
      document.getElementById("pMaterial").value = "Matte PLA+";
      document.getElementById("pBadge").value = "New";
      document.getElementById("pImage").value = "assets/prod-lamp.jpg";
      document.getElementById("pDesc").value = "";
      document.getElementById("pColors").value = "Matte Black, Arctic White, Signal Orange";
      document.getElementById("pSizes").value = "Standard:0, Large:200";
      document.getElementById("pCustomizable").checked = false;
      syncMultiCatChecks(new Set([defaultCat]));
    } else {
      const p = state.products[editIdx];
      title.textContent = `Edit: ${p.name}`;
      document.getElementById("pName").value = p.name;
      catSelect.value = allCats.includes(p.category) ? p.category : (allCats[0] || "");
      document.getElementById("pPrice").value = p.price;
      document.getElementById("pDealPrice").value = p.dealPrice || "";
      document.getElementById("pMrp").value = p.mrp || p.price;
      document.getElementById("pDispatch").value = p.dispatchHours || 24;
      document.getElementById("pMaterial").value = p.material || "";
      document.getElementById("pBadge").value = p.badge || "";
      document.getElementById("pImage").value = p.image || "";
      document.getElementById("pDesc").value = p.description || "";
      document.getElementById("pColors").value = (p.colors || []).map((c) => c.name).join(", ");
      document.getElementById("pSizes").value = (p.sizes || []).map((s) => `${s.label}:${s.priceDelta || 0}`).join(", ");
      document.getElementById("pCustomizable").checked = Boolean(p.customizable);
      syncMultiCatChecks(new Set(getProductCategories(p)));
    }
    updateDiscountPreview();
    document.getElementById("prodModal").hidden = false;
  }

  function closeProdModal() {
    document.getElementById("prodModal").hidden = true;
  }

  function updateDiscountPreview() {
    const price = Number(document.getElementById("pPrice").value) || 0;
    const mrp = Number(document.getElementById("pMrp").value) || 0;
    const el = document.getElementById("pDiscountPreview");
    if (mrp > price && price > 0) {
      el.textContent = `Shows "Save ${Math.round(((mrp - price) / mrp) * 100)}%" on storefront`;
    } else {
      el.textContent = "No discount badge shown (MRP <= Price)";
    }
  }

  function resizeImageToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const maxW = 640;
          const scale = Math.min(1, maxW / img.width);
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", 0.78));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /* --------------------------------------------------------------------------
     Export Ready-to-Deploy Static Files (₹0 Forever)
  -------------------------------------------------------------------------- */
  function downloadFile(filename, content) {
    const blob = new Blob([content], { type: "text/javascript;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function buildProductsJs() {
    return (
      `/**\n * ATOM3D — Product Catalog (exported from Admin Dashboard)\n */\n` +
      `window.PRODUCTS = ${JSON.stringify(state.products, null, 2)};\n\n` +
      `window.CATEGORIES = ${JSON.stringify(state.categories, null, 2)};\n\n` +
      `window.CATEGORY_META = ${JSON.stringify(state.categoryMeta, null, 2)};\n`
    );
  }

  function buildConfigJs() {
    const merged = {
      ...DEFAULT_CFG,
      ...state.settings,
      coupons: state.coupons,
    };
    return (
      `/**\n * LayerCraft Studio — Store Configuration (exported from Admin Dashboard)\n */\n` +
      `window.STORE_CONFIG = ${JSON.stringify(merged, null, 2)};\n`
    );
  }

  /* --------------------------------------------------------------------------
     Events
  -------------------------------------------------------------------------- */
  function bindEvents() {
    // Admin Lock Screen controls
    document.getElementById("admLocalEnterBtn")?.addEventListener("click", () => {
      unlockAdminShell("");
    });
    document.getElementById("admLogoutBtn")?.addEventListener("click", () => {
      lockAdminShell();
      if (!cloudAvailable) {
        document.getElementById("admLockForm").hidden = true;
        document.getElementById("admLocalGate").hidden = false;
      }
    });
    document.getElementById("admLockForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const pwd = document.getElementById("admLoginPwd").value;
      const err = document.getElementById("admLockErr");
      const btn = document.getElementById("admUnlockBtn");
      err.hidden = true;
      btn.disabled = true;
      btn.textContent = "Verifying...";
      try {
        const result = await verifyAdminPassword(pwd);
        btn.disabled = false;
        btn.textContent = "Unlock Admin Panel";
        if (!result.ok) {
          err.hidden = false;
          err.textContent = result.error;
          return;
        }
        unlockAdminShell(pwd);
        toast("Admin unlocked!");
      } catch {
        btn.disabled = false;
        btn.textContent = "Unlock Admin Panel";
        err.hidden = false;
        err.textContent = "Could not reach Netlify verification endpoint.";
      }
    });

    document.querySelectorAll(".adm-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.getAttribute("data-tab")));
    });
    document.getElementById("quickPublishJumpBtn").addEventListener("click", () => switchTab("publish"));

    // Product search & filter
    document.getElementById("admProdSearch").addEventListener("input", (e) => {
      state.prodSearch = e.target.value;
      renderProducts();
    });
    document.getElementById("admCatFilter").addEventListener("change", (e) => {
      state.prodCat = e.target.value;
      renderProducts();
    });

    // Add product modal
    document.getElementById("addProductBtn").addEventListener("click", () => openProdModal(null));
    document.getElementById("closeProdModalBtn").addEventListener("click", closeProdModal);
    document.getElementById("cancelProdModalBtn").addEventListener("click", closeProdModal);
    document.getElementById("pPrice").addEventListener("input", updateDiscountPreview);
    document.getElementById("pMrp").addEventListener("input", updateDiscountPreview);

    document.getElementById("pImageFile").addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const dataUrl = await resizeImageToDataUrl(file);
        document.getElementById("pImage").value = dataUrl;
        toast("Photo resized & ready!");
      } catch {
        toast("Could not read image file.");
      }
    });

    // Keep primary category auto-checked inside multi-category checklist
    document.getElementById("pCategory").addEventListener("change", (e) => {
      const val = e.target.value;
      document.querySelectorAll('input[name="pMultiCat"]').forEach((cb) => {
        if (cb.value === val) cb.checked = true;
      });
    });

    document.getElementById("prodForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const editRaw = document.getElementById("pEditIdx").value;
      const isEdit = editRaw !== "";
      const existing = isEdit ? state.products[Number(editRaw)] : null;

      const name = document.getElementById("pName").value.trim();
      const primaryCategory = document.getElementById("pCategory").value;
      const checkedCats = Array.from(document.querySelectorAll('input[name="pMultiCat"]:checked')).map((el) => el.value);
      const selectedCats = Array.from(new Set([primaryCategory, ...checkedCats].filter((c) => c && c !== "All")));

      const price = Math.max(1, Number(document.getElementById("pPrice").value) || 1);
      const dealRaw = Number(document.getElementById("pDealPrice").value) || 0;
      const dealPrice = dealRaw > 0 && dealRaw < price ? dealRaw : undefined;
      const mrp = Math.max(price, Number(document.getElementById("pMrp").value) || price);
      const colors = document
        .getElementById("pColors")
        .value.split(",")
        .map((c) => c.trim())
        .filter(Boolean)
        .map((c) => ({ name: c, hex: COLOR_HEX_MAP[c.toLowerCase()] || "#666662" }));

      const sizes = document
        .getElementById("pSizes")
        .value.split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((pair) => {
          const [label, delta] = pair.split(":");
          return { label: (label || "Standard").trim(), priceDelta: Number(delta) || 0 };
        });

      const id = existing
        ? existing.id
        : name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" + Math.floor(100 + Math.random() * 900);

      const audience = [];
      if (selectedCats.includes("Boyz' Picks")) audience.push("boys");
      if (selectedCats.includes("Girls' Pick")) audience.push("girlies");

      const prod = {
        ...(existing || { rating: 4.9, reviews: 12, inStock: true, specs: { Material: "PLA+", Origin: "Made in India" } }),
        id,
        name,
        category: primaryCategory,
        categories: selectedCats,
        price,
        ...(dealPrice ? { dealPrice } : {}),
        mrp,
        dispatchHours: Math.max(1, Number(document.getElementById("pDispatch").value) || 24),
        material: document.getElementById("pMaterial").value.trim() || "Matte PLA+",
        badge: document.getElementById("pBadge").value.trim(),
        badgeType: existing?.badgeType || "accent",
        image: document.getElementById("pImage").value.trim() || "assets/prod-lamp.jpg",
        description: document.getElementById("pDesc").value.trim(),
        colors: colors.length ? colors : [{ name: "Matte Black", hex: "#1F1F1E" }],
        sizes: sizes.length ? sizes : [{ label: "Standard", priceDelta: 0 }],
        customizable: document.getElementById("pCustomizable").checked,
        audience,
      };
      if (!dealPrice) delete prod.dealPrice;

      // Keep categoryMeta[cat].productIds cleanly synced two-way
      state.categories.forEach((cat) => {
        if (cat === "All" || cat === "Boyz' Picks" || cat === "Girls' Pick") return;
        const meta = state.categoryMeta[cat];
        if (!meta) return;
        const managesIds = Boolean(meta.isDeal || Array.isArray(meta.productIds));
        if (!managesIds) return;
        const idSet = new Set(Array.isArray(meta.productIds) ? meta.productIds : []);
        if (selectedCats.includes(cat)) idSet.add(id);
        else idSet.delete(id);
        meta.productIds = Array.from(idSet);
      });

      if (isEdit) state.products[Number(editRaw)] = prod;
      else state.products.unshift(prod);

      saveLocalOverride();
      renderAll();
      closeProdModal();
      toast(isEdit ? `Updated "${name}" (${selectedCats.length} categor${selectedCats.length === 1 ? "y" : "ies"})!` : `Added "${name}" to ${selectedCats.length} categor${selectedCats.length === 1 ? "y" : "ies"}!`);
    });

    // Inline price / MRP changes + edit/delete buttons
    document.getElementById("admProdList").addEventListener("change", (e) => {
      const pAttr = e.target.getAttribute("data-inline-price");
      const mAttr = e.target.getAttribute("data-inline-mrp");
      if (pAttr !== null) {
        const idx = Number(pAttr);
        state.products[idx].price = Math.max(1, Number(e.target.value) || 1);
        saveLocalOverride();
        renderProducts();
        toast(`Saved price ${rupee(state.products[idx].price)} for "${state.products[idx].name}"`);
      } else if (mAttr !== null) {
        const idx = Number(mAttr);
        state.products[idx].mrp = Math.max(0, Number(e.target.value) || 0);
        saveLocalOverride();
        renderProducts();
        toast(`Saved MRP ${rupee(state.products[idx].mrp)} for "${state.products[idx].name}"`);
      }
    });

    document.getElementById("admProdList").addEventListener("click", (e) => {
      const moveBtn = e.target.closest("[data-move-prod]");
      if (moveBtn) {
        moveProductInCategory(
          moveBtn.getAttribute("data-move-prod"),
          Number(moveBtn.getAttribute("data-dir"))
        );
        return;
      }
      const editBtn = e.target.closest("[data-edit-prod]");
      if (editBtn) {
        openProdModal(Number(editBtn.getAttribute("data-edit-prod")));
        return;
      }
      const delBtn = e.target.closest("[data-del-prod]");
      if (delBtn) {
        const idx = Number(delBtn.getAttribute("data-del-prod"));
        const prod = state.products[idx];
        const name = prod?.name || "product";
        if (confirm(`Remove "${name}" from the storefront?`)) {
          if (prod?.id) {
            Object.values(state.categoryMeta).forEach((m) => {
              if (m && Array.isArray(m.productIds)) {
                m.productIds = m.productIds.filter((pid) => pid !== prod.id);
              }
            });
            Object.keys(state.categoryOrder).forEach((c) => {
              if (Array.isArray(state.categoryOrder[c])) {
                state.categoryOrder[c] = state.categoryOrder[c].filter((pid) => pid !== prod.id);
              }
            });
          }
          state.products.splice(idx, 1);
          saveLocalOverride();
          renderAll();
          toast(`Removed "${name}"`);
        }
      }
    });

    // Desktop drag-and-drop reorder inside Products tab
    let draggedProdId = null;
    const prodListEl = document.getElementById("admProdList");
    prodListEl.addEventListener("dragstart", (e) => {
      const row = e.target.closest(".prod-row[data-pid]");
      if (!row) return;
      draggedProdId = row.getAttribute("data-pid");
      row.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
    });
    prodListEl.addEventListener("dragover", (e) => {
      const row = e.target.closest(".prod-row[data-pid]");
      if (!row || !draggedProdId) return;
      e.preventDefault();
      prodListEl.querySelectorAll(".drag-over").forEach((el) => el.classList.remove("drag-over"));
      if (row.getAttribute("data-pid") !== draggedProdId) row.classList.add("drag-over");
    });
    prodListEl.addEventListener("drop", (e) => {
      const row = e.target.closest(".prod-row[data-pid]");
      if (!row || !draggedProdId) return;
      e.preventDefault();
      const targetId = row.getAttribute("data-pid");
      prodListEl.querySelectorAll(".drag-over, .dragging").forEach((el) => el.classList.remove("drag-over", "dragging"));
      reorderProductByDrag(draggedProdId, targetId);
      draggedProdId = null;
    });
    prodListEl.addEventListener("dragend", () => {
      draggedProdId = null;
      prodListEl.querySelectorAll(".drag-over, .dragging").forEach((el) => el.classList.remove("drag-over", "dragging"));
    });

    // Categories & Limited Time Deals Manager
    document.getElementById("ncImageFile")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        document.getElementById("ncImage").value = await resizeImageToDataUrl(file);
        toast("Category thumbnail ready!");
      } catch {
        toast("Could not read image.");
      }
    });

    document.getElementById("addCatForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = document.getElementById("ncName").value.trim();
      if (!name) return toast("Enter a category name.");
      if (state.categories.some((c) => c.toLowerCase() === name.toLowerCase())) {
        return toast(`Category "${name}" already exists.`);
      }
      const subtitle = document.getElementById("ncSubtitle").value.trim() || "Curated 3D prints";
      const image = document.getElementById("ncImage").value.trim() || "assets/prod-lamp.jpg";
      const isDeal = document.getElementById("ncIsDeal").checked;
      state.categories.push(name);
      state.categoryMeta[name] = {
        short: name,
        subtitle,
        image,
        isDeal,
        productIds: [],
      };
      state.openPickerCat = name;
      saveLocalOverride();
      renderAll();
      e.target.reset();
      toast(`Created category "${name}"! Pick products below.`);
    });

    document.getElementById("admCatMgrList")?.addEventListener("click", (e) => {
      const moveCat = e.target.closest("[data-move-cat]");
      if (moveCat) {
        const idx = Number(moveCat.getAttribute("data-move-cat"));
        const dir = Number(moveCat.getAttribute("data-dir"));
        const target = idx + dir;
        if (target >= 1 && target < state.categories.length) {
          [state.categories[idx], state.categories[target]] = [state.categories[target], state.categories[idx]];
          saveLocalOverride();
          renderAll();
          toast("Updated category order!");
        }
        return;
      }
      const togglePicker = e.target.closest("[data-toggle-picker]");
      if (togglePicker) {
        const cat = togglePicker.getAttribute("data-toggle-picker");
        state.openPickerCat = state.openPickerCat === cat ? "" : cat;
        renderCategoryManager();
        return;
      }
      const jumpReorder = e.target.closest("[data-jump-reorder]");
      if (jumpReorder) {
        state.prodCat = jumpReorder.getAttribute("data-jump-reorder");
        renderCategorySelects();
        renderProducts();
        switchTab("products");
        return;
      }
      const delCat = e.target.closest("[data-del-cat]");
      if (delCat) {
        const cat = delCat.getAttribute("data-del-cat");
        if (confirm(`Delete category "${cat}"? (Products inside stay safe in All.)`)) {
          state.categories = state.categories.filter((c) => c !== cat);
          delete state.categoryMeta[cat];
          delete state.categoryOrder[cat];
          if (state.prodCat === cat) state.prodCat = "All";
          saveLocalOverride();
          renderAll();
          toast(`Deleted "${cat}"`);
        }
      }
    });

    document.getElementById("admCatMgrList")?.addEventListener("change", (e) => {
      const pick = e.target.getAttribute("data-cat-pick");
      if (pick) {
        const prodId = e.target.getAttribute("data-prod-id");
        if (!state.categoryMeta[pick]) state.categoryMeta[pick] = { short: pick, subtitle: "", image: "assets/prod-lamp.jpg", productIds: [] };
        const arr = new Set(Array.isArray(state.categoryMeta[pick].productIds) ? state.categoryMeta[pick].productIds : []);
        if (e.target.checked) arr.add(prodId);
        else arr.delete(prodId);
        state.categoryMeta[pick].productIds = Array.from(arr);
        const prodObj = state.products.find((item) => item.id === prodId);
        if (prodObj) {
          const catSet = new Set(Array.isArray(prodObj.categories) ? prodObj.categories : [prodObj.category].filter(Boolean));
          if (e.target.checked) catSet.add(pick);
          else if (prodObj.category !== pick) catSet.delete(pick);
          prodObj.categories = Array.from(catSet);
        }
        saveLocalOverride();
        renderCounts();
        renderProducts();
        toast(e.target.checked ? `Added to "${pick}"!` : `Removed from "${pick}"`);
        return;
      }
      const dealPriceId = e.target.getAttribute("data-set-deal-price");
      if (dealPriceId) {
        const p = state.products.find((item) => item.id === dealPriceId);
        if (!p) return;
        const val = Number(e.target.value) || 0;
        if (val > 0 && val < p.price) p.dealPrice = val;
        else delete p.dealPrice;
        saveLocalOverride();
        renderProducts();
        toast(val > 0 ? `Deal price set to ${rupee(val)} for "${p.name}"` : `Reset deal price for "${p.name}"`);
      }
    });

    // Coupons scope toggle
    document.getElementById("cScope")?.addEventListener("change", (e) => {
      document.getElementById("cProductsWrap").hidden = e.target.value !== "specific";
    });

    // Coupons
    document.getElementById("addCouponForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const code = document.getElementById("cCode").value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (!code) return toast("Enter a valid coupon code (letters/numbers).");
      const type = document.getElementById("cType").value;
      const value = Math.max(0, Number(document.getElementById("cValue").value) || 0);
      const minOrder = Math.max(0, Number(document.getElementById("cMin").value) || 0);
      const scope = document.getElementById("cScope").value;
      const productIds =
        scope === "specific"
          ? Array.from(document.querySelectorAll('input[name="cProdId"]:checked')).map((el) => el.value)
          : [];
      if (scope === "specific" && productIds.length === 0) {
        return toast("Please check at least one product for this coupon.");
      }
      const targetNames = productIds
        .map((id) => state.products.find((p) => p.id === id)?.name || id)
        .join(", ");
      const autoLabel =
        type === "percent"
          ? productIds.length
            ? `${value}% off ${targetNames}`
            : `${value}% off orders ₹${minOrder}+`
          : type === "flat"
            ? productIds.length
              ? `₹${value} off ${targetNames}`
              : `₹${value} off orders ₹${minOrder}+`
            : productIds.length
              ? `Free delivery with ${targetNames}`
              : `Free delivery on ₹${minOrder}+`;
      const label = document.getElementById("cLabel").value.trim() || autoLabel;
      const couponObj = { type, value, minOrder, label };
      if (productIds.length > 0) couponObj.productIds = productIds;
      state.coupons[code] = couponObj;
      saveLocalOverride();
      renderAll();
      e.target.reset();
      document.getElementById("cProductsWrap").hidden = true;
      toast(`Coupon ${code} saved!`);
    });

    document.getElementById("admCouponList").addEventListener("click", (e) => {
      const del = e.target.closest("[data-del-coupon]");
      if (!del) return;
      const code = del.getAttribute("data-del-coupon");
      delete state.coupons[code];
      saveLocalOverride();
      renderAll();
      toast(`Removed coupon ${code}`);
    });

    // Settings
    document.getElementById("settingsForm").addEventListener("submit", (e) => {
      e.preventDefault();
      state.settings = {
        businessName: document.getElementById("sBusinessName").value.trim() || DEFAULT_CFG.businessName,
        cityState: document.getElementById("sCityState").value.trim(),
        tagline: document.getElementById("sTagline").value.trim(),
        dispatchNote: document.getElementById("sDispatchNote").value.trim(),
        codAdvanceFee: Math.max(0, Number(document.getElementById("sCodAdvance").value) || 0),
        freeShippingThreshold: Math.max(0, Number(document.getElementById("sFreeShip").value) || 0),
        standardShippingFee: Math.max(0, Number(document.getElementById("sShipFee").value) || 0),
        upiId: document.getElementById("sUpiId").value.trim() || DEFAULT_CFG.upiId,
        upiPayeeName: document.getElementById("sUpiName").value.trim() || DEFAULT_CFG.upiPayeeName,
        upiQrImagePath: document.getElementById("sQrPath").value.trim(),
        whatsappNumber: document.getElementById("sWhatsapp").value.replace(/\D/g, ""),
        supportPhone: document.getElementById("sPhone").value.trim(),
        supportEmail: document.getElementById("sEmail").value.trim(),
      };
      saveLocalOverride();
      toast("Store settings saved!");
    });

    // Refresh Orders button
    document.getElementById("refreshOrdersBtn")?.addEventListener("click", async () => {
      if (cloudAvailable) {
        await fetchCloudOrders({ silent: false });
      } else {
        loadOrders();
        renderCounts();
        renderOrders();
        toast("Refreshed local preview orders.");
      }
    });

    // Add / Update Order Manually (for WhatsApp orders placed on customer phones)
    const addOrderForm = document.getElementById("addOrderForm");
    document.getElementById("toggleAddOrderBtn")?.addEventListener("click", () => {
      addOrderForm.hidden = !addOrderForm.hidden;
    });
    document.getElementById("cancelAddOrderBtn")?.addEventListener("click", () => {
      addOrderForm.hidden = true;
    });
    addOrderForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = document.getElementById("oId").value.trim().toUpperCase();
      const customerName = document.getElementById("oCustomer").value.trim();
      if (!id || !customerName) return toast("Please enter Order ID and Customer Name.");
      const phone = document.getElementById("oPhone")?.value.trim() || "";
      const email = document.getElementById("oEmail")?.value.trim() || "";
      const city = document.getElementById("oCity").value.trim();
      const pincode = document.getElementById("oPincode")?.value.replace(/\D/g, "").slice(0, 6) || "";
      const addressLine1 = document.getElementById("oAddressLine1")?.value.trim() || "";
      const landmark = document.getElementById("oLandmark")?.value.trim() || "";
      const address = [
        addressLine1,
        landmark ? `Landmark: ${landmark}` : "",
        city,
        pincode ? `PIN: ${pincode}` : "",
      ].filter(Boolean).join(", ");
      const method = document.getElementById("oMethod").value;
      const total = Math.max(0, Number(document.getElementById("oTotal").value) || 0);
      const codAdv = Math.min(Number(state.settings.codAdvanceFee) || 50, total);
      const statusIndex = Number(document.getElementById("oStatus").value) || 0;
      const rawUrl = document.getElementById("oTrackUrl").value.trim();
      if (rawUrl && !safeHttpUrl(rawUrl)) {
        return toast("Tracking link must start with https:// or http://");
      }
      const itemsText = document.getElementById("oItems").value.trim() || "Custom 3D Printed Order";
      const orderObj = {
        id,
        createdAt: new Date().toISOString(),
        customerName,
        phone,
        email,
        addressLine1,
        landmark,
        city,
        pincode,
        address,
        paymentMethod: method,
        total,
        advanceAmount: method === "cod" ? codAdv : total,
        balanceDue: method === "cod" ? Math.max(0, total - codAdv) : 0,
        utr: document.getElementById("oUtr").value.trim(),
        statusIndex,
        paymentVerified: statusIndex >= 1,
        courierName: document.getElementById("oCourier").value.trim(),
        trackingNumber: document.getElementById("oTrackNum").value.trim(),
        trackingUrl: safeHttpUrl(rawUrl),
        eta: statusIndex >= 4 ? "Shipped — track using link below" : "In progress at ATOM3D",
        items: [{ name: itemsText, qty: 1, price: total }],
      };
      saveOrderRecord(orderObj);
      renderCounts();
      renderOrders();
      addOrderForm.reset();
      addOrderForm.hidden = true;
      const synced = await syncOrderToCloud(orderObj);
      toast(synced ? `Saved order ${id} live to Netlify!` : `Saved order ${id}! Click "Publish Free" to update live site.`);
    });

    // Order Status, Verify Payment, Copy Buttons & Save Tracking Details
    document.getElementById("admOrderList").addEventListener("change", (e) => {
      const oid = e.target.getAttribute("data-order-status");
      if (oid) saveOrderStatus(oid, Number(e.target.value));
    });

    document.getElementById("admOrderList").addEventListener("click", async (e) => {
      const copyAddrBtn = e.target.closest("[data-copy-address]");
      if (copyAddrBtn) {
        const oid = copyAddrBtn.getAttribute("data-copy-address");
        const existing = state.orders.find((o) => o.id.toUpperCase() === oid.toUpperCase());
        if (existing) copyText(formatShippingLabel(existing), `Copied shipping details for ${oid}!`);
        return;
      }

      const copyUtrBtn = e.target.closest("[data-copy-utr]");
      if (copyUtrBtn) {
        const utr = copyUtrBtn.getAttribute("data-copy-utr");
        copyText(utr, `Copied UPI Ref: ${utr}`);
        return;
      }

      const verifyBtn = e.target.closest("[data-verify-order]");
      if (verifyBtn) {
        const oid = verifyBtn.getAttribute("data-verify-order");
        const existing = state.orders.find((o) => o.id.toUpperCase() === oid.toUpperCase());
        if (!existing) return;
        const currentlyVerified = Boolean(existing.paymentVerified || existing.statusIndex >= 1);
        const nextVerified = !currentlyVerified;
        const nextStatus = nextVerified
          ? Math.max(1, existing.statusIndex || 0)
          : 0;
        const updated = { ...existing, paymentVerified: nextVerified, statusIndex: nextStatus };
        saveOrderRecord(updated);
        renderOrders();
        const synced = await syncOrderToCloud(updated);
        toast(
          (nextVerified ? `Order ${oid} marked Payment Verified ✓!` : `Order ${oid} set back to Pending Verification.`) +
          (synced ? " (live!)" : "")
        );
        return;
      }

      const saveBtn = e.target.closest("[data-save-tracking]");
      if (saveBtn) {
        const oid = saveBtn.getAttribute("data-save-tracking");
        const existing = state.orders.find((o) => o.id.toUpperCase() === oid.toUpperCase());
        if (!existing) return;
        const courierName = document.querySelector(`[data-o-courier="${oid}"]`)?.value.trim() || "";
        const trackingNumber = document.querySelector(`[data-o-awb="${oid}"]`)?.value.trim() || "";
        const rawUrl = document.querySelector(`[data-o-url="${oid}"]`)?.value.trim() || "";
        const eta = document.querySelector(`[data-o-eta="${oid}"]`)?.value.trim() || "";

        if (rawUrl && !safeHttpUrl(rawUrl)) {
          return toast("Tracking link must start with https:// or http://");
        }
        const nextStatus = rawUrl && existing.statusIndex < 4 ? 4 : existing.statusIndex;
        const updated = {
          ...existing,
          courierName,
          trackingNumber,
          trackingUrl: safeHttpUrl(rawUrl),
          eta,
          statusIndex: nextStatus,
          paymentVerified: existing.paymentVerified || nextStatus >= 1,
        };
        saveOrderRecord(updated);
        renderOrders();
        const synced = await syncOrderToCloud(updated);
        toast(synced ? `Saved tracking for ${oid} live!` : `Saved tracking for ${oid}! Click "Publish Free" to sync live.`);
      }
    });

    // Cloud Save (Netlify Free Tier Blobs)
    document.getElementById("cloudSaveBtn").addEventListener("click", async () => {
      const pwd = document.getElementById("cloudAdminPwd").value;
      const status = document.getElementById("cloudStatus");
      status.hidden = false;
      status.className = "cloud-status";
      if (!pwd) {
        status.className = "cloud-status error";
        status.textContent = "Please enter your ADMIN_PASSWORD first.";
        return;
      }
      status.textContent = "Saving live to Netlify...";
      try {
        const res = await fetch("/api/store", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Admin-Password": pwd },
          body: JSON.stringify({
            products: state.products,
            coupons: state.coupons,
            settings: state.settings,
            categories: state.categories,
            categoryMeta: state.categoryMeta,
            categoryOrder: state.categoryOrder,
            orderTracking: buildPublicOrderTracking(),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          status.className = "cloud-status error";
          status.textContent = data.error || "Could not connect to /api/store. Deploy to Netlify first or use Option 2 (Download Files) below.";
          return;
        }
        status.textContent = `Live! All customers now see your updates (saved at ${new Date(data.savedAt).toLocaleTimeString()}).`;
        toast("Saved live to Netlify!");
      } catch {
        status.className = "cloud-status error";
        status.textContent = "Local preview has no Netlify server yet. Use Option 2 (Download files) for instant free static publishing, or deploy to Netlify to enable live sync.";
      }
    });

    // Static file downloads
    document.getElementById("downloadProductsBtn").addEventListener("click", () => {
      downloadFile("products.js", buildProductsJs());
      toast("Downloaded products.js — replace js/products.js");
    });
    document.getElementById("downloadConfigBtn").addEventListener("click", () => {
      downloadFile("config.js", buildConfigJs());
      toast("Downloaded config.js — replace js/config.js");
    });
    document.getElementById("resetDefaultsBtn").addEventListener("click", () => {
      if (confirm("Clear all local Admin edits and revert to js/products.js & js/config.js?")) {
        localStorage.removeItem(STORAGE_OVERRIDE);
        hydrateState(null);
        toast("Reset to original store files.");
      }
    });
  }

  /* --------------------------------------------------------------------------
     Init
  -------------------------------------------------------------------------- */
  hydrateState(loadLocalOverride());
  bindEvents();
  detectCloudMode();
})();
