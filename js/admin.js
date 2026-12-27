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
    orders: [],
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

  function hydrateState(source) {
    state.products = Array.isArray(source?.products) ? deepClone(source.products) : deepClone(DEFAULT_PRODUCTS);
    state.coupons = source?.coupons ? deepClone(source.coupons) : deepClone(DEFAULT_CFG.coupons);
    state.settings = {
      ...pickSettingsFromConfig(DEFAULT_CFG),
      ...(source?.settings || {}),
    };
    loadOrders();
    renderAll();
  }

  function loadOrders() {
    let saved = [];
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_ORDERS) || "[]");
    } catch {
      saved = [];
    }
    const overrideTracking = loadLocalOverride()?.orderTracking || {};
    const mergedMap = new Map();
    DEFAULT_CFG.demoOrders.forEach((o) => mergedMap.set(o.id.toUpperCase(), deepClone(o)));
    Object.values(overrideTracking).forEach((o) => {
      if (o && o.id) mergedMap.set(o.id.toUpperCase(), { ...(mergedMap.get(o.id.toUpperCase()) || {}), ...o });
    });
    saved.forEach((o) => {
      if (o && o.id) mergedMap.set(o.id.toUpperCase(), { ...(mergedMap.get(o.id.toUpperCase()) || {}), ...o });
    });
    state.orders = Array.from(mergedMap.values());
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
        items: Array.isArray(o.items) ? o.items : [],
      };
    });
    return map;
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
    // Also mirror public tracking fields inside local override so index.html updates immediately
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

  function saveOrderStatus(orderId, newIndex) {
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
    toast(`Order ${orderId} updated to "${TRACK_STEPS[newIndex]}"`);
  }

  function unlockAdminShell(sessionPwd = "") {
    document.getElementById("admLockScreen").hidden = true;
    document.getElementById("admAppShell").hidden = false;
    if (sessionPwd) {
      try { sessionStorage.setItem(SESSION_ADMIN_PWD, sessionPwd); } catch { /* ignore */ }
      const cloudPwdInput = document.getElementById("cloudAdminPwd");
      if (cloudPwdInput) cloudPwdInput.value = sessionPwd;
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
  }

  /* --------------------------------------------------------------------------
     Render Functions
  -------------------------------------------------------------------------- */
  function renderCounts() {
    document.getElementById("tabCountProducts").textContent = state.products.length;
    document.getElementById("tabCountCoupons").textContent = Object.keys(state.coupons).length;
    document.getElementById("tabCountOrders").textContent = state.orders.length;
    document.getElementById("admStoreLabel").textContent = state.settings.businessName || "ATOM3D";
  }

  function renderCategorySelects() {
    const filterSel = document.getElementById("admCatFilter");
    const modalSel = document.getElementById("pCategory");
    filterSel.innerHTML = CATEGORIES.map(
      (c) => `<option value="${esc(c)}" ${c === state.prodCat ? "selected" : ""}>${c === "All" ? "All Categories" : esc(c)}</option>`
    ).join("");
    modalSel.innerHTML = CATEGORIES.slice(1)
      .map((c) => `<option value="${esc(c)}">${esc(c)}</option>`)
      .join("");
  }

  function renderProducts() {
    const wrap = document.getElementById("admProdList");
    const q = state.prodSearch.trim().toLowerCase();

    const rows = state.products
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => {
        if (state.prodCat !== "All" && p.category !== state.prodCat) return false;
        if (q && !`${p.name} ${p.category} ${p.material}`.toLowerCase().includes(q)) return false;
        return true;
      });

    if (rows.length === 0) {
      wrap.innerHTML = `<div class="adm-card" style="text-align:center;color:var(--muted)">No matching products. Try clearing search or click <strong>+ Add Product</strong>.</div>`;
      return;
    }

    wrap.innerHTML = rows
      .map(({ p, idx }) => {
        const disc = p.mrp > p.price ? Math.round(((p.mrp - p.price) / p.mrp) * 100) : 0;
        return `
          <div class="prod-row" data-pidx="${idx}">
            <img src="${esc(p.image)}" alt="${esc(p.name)}" />
            <div class="pr-info">
              <strong>${esc(p.name)}${disc > 0 ? `<span class="disc-pill">-${disc}%</span>` : ""}</strong>
              <span class="pr-meta">${esc(p.category)} &bull; ${esc(p.material || "PLA")} &bull; ${p.dispatchHours || 24}h</span>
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

  function renderOrders() {
    const wrap = document.getElementById("admOrderList");
    if (state.orders.length === 0) {
      wrap.innerHTML = `<div class="adm-card" style="text-align:center;color:var(--muted)">No orders recorded yet. Click <strong>+ Add Order Manually</strong> to add a WhatsApp order.</div>`;
      return;
    }
    wrap.innerHTML = state.orders
      .map((o) => {
        const isVerified = Boolean(o.paymentVerified || o.statusIndex >= 1);
        const safeUrl = safeHttpUrl(o.trackingUrl);
        return `
        <div class="order-card" data-order-card="${esc(o.id)}">
          <div class="oc-top">
            <div>
              <strong class="mono">${esc(o.id)}</strong> &bull; ${esc(o.customerName)}
              <span class="pay-status-pill ${isVerified ? "verified" : ""}">
                ${isVerified ? "Payment Verified ✓" : "Pending Verification"}
              </span>
              <div class="oc-meta">${esc(o.city || "")} &bull; ${o.paymentMethod === "cod" ? `COD (Adv ${rupee(o.advanceAmount)}, Bal ${rupee(o.balanceDue)})` : `Full Payment (${rupee(o.total)})`} ${o.utr ? `&bull; UPI Ref: <span class="mono">${esc(o.utr)}</span>` : ""}</div>
            </div>
            <select class="input select-fit" data-order-status="${esc(o.id)}">
              ${TRACK_STEPS.map((st, idx) => `<option value="${idx}" ${idx === o.statusIndex ? "selected" : ""}>${idx + 1}. ${esc(st)}</option>`).join("")}
            </select>
          </div>
          <div class="oc-meta">
            <strong>Items:</strong> ${(o.items || []).map((i) => `${i.qty || 1}× ${esc(i.name)}`).join(", ")}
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
    renderCoupons();
    renderSettings();
    renderOrders();
  }

  /* --------------------------------------------------------------------------
     Add / Edit Product Modal
  -------------------------------------------------------------------------- */
  function openProdModal(editIdx = null) {
    document.getElementById("pEditIdx").value = editIdx === null ? "" : String(editIdx);
    const title = document.getElementById("prodModalTitle");
    if (editIdx === null) {
      title.textContent = "Add New Product";
      document.getElementById("pName").value = "";
      document.getElementById("pCategory").value = CATEGORIES[1] || "Desk & Tech";
      document.getElementById("pPrice").value = 399;
      document.getElementById("pMrp").value = 599;
      document.getElementById("pDispatch").value = 24;
      document.getElementById("pMaterial").value = "Matte PLA+";
      document.getElementById("pBadge").value = "New";
      document.getElementById("pImage").value = "assets/prod-lamp.jpg";
      document.getElementById("pDesc").value = "";
      document.getElementById("pColors").value = "Matte Black, Arctic White, Signal Orange";
      document.getElementById("pSizes").value = "Standard:0, Large:200";
      document.getElementById("pCustomizable").checked = false;
    } else {
      const p = state.products[editIdx];
      title.textContent = `Edit: ${p.name}`;
      document.getElementById("pName").value = p.name;
      document.getElementById("pCategory").value = p.category;
      document.getElementById("pPrice").value = p.price;
      document.getElementById("pMrp").value = p.mrp || p.price;
      document.getElementById("pDispatch").value = p.dispatchHours || 24;
      document.getElementById("pMaterial").value = p.material || "";
      document.getElementById("pBadge").value = p.badge || "";
      document.getElementById("pImage").value = p.image || "";
      document.getElementById("pDesc").value = p.description || "";
      document.getElementById("pColors").value = (p.colors || []).map((c) => c.name).join(", ");
      document.getElementById("pSizes").value = (p.sizes || []).map((s) => `${s.label}:${s.priceDelta || 0}`).join(", ");
      document.getElementById("pCustomizable").checked = Boolean(p.customizable);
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
      `/**\n * LayerCraft Studio — Product Catalog (exported from Admin Dashboard)\n */\n` +
      `window.PRODUCTS = ${JSON.stringify(state.products, null, 2)};\n\n` +
      `window.CATEGORIES = ${JSON.stringify(CATEGORIES, null, 2)};\n\n` +
      `window.CATEGORY_META = ${JSON.stringify(window.CATEGORY_META || {}, null, 2)};\n`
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

    document.getElementById("prodForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const editRaw = document.getElementById("pEditIdx").value;
      const isEdit = editRaw !== "";
      const existing = isEdit ? state.products[Number(editRaw)] : null;

      const name = document.getElementById("pName").value.trim();
      const price = Math.max(1, Number(document.getElementById("pPrice").value) || 1);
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

      const prod = {
        ...(existing || { rating: 4.9, reviews: 12, inStock: true, specs: { Material: "PLA+", Origin: "Made in India" } }),
        id,
        name,
        category: document.getElementById("pCategory").value,
        price,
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
      };

      if (isEdit) state.products[Number(editRaw)] = prod;
      else state.products.unshift(prod);

      saveLocalOverride();
      renderAll();
      closeProdModal();
      toast(isEdit ? `Updated "${name}"!` : `Added "${name}" to storefront!`);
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
      const editBtn = e.target.closest("[data-edit-prod]");
      if (editBtn) {
        openProdModal(Number(editBtn.getAttribute("data-edit-prod")));
        return;
      }
      const delBtn = e.target.closest("[data-del-prod]");
      if (delBtn) {
        const idx = Number(delBtn.getAttribute("data-del-prod"));
        const name = state.products[idx]?.name || "product";
        if (confirm(`Remove "${name}" from the storefront?`)) {
          state.products.splice(idx, 1);
          saveLocalOverride();
          renderAll();
          toast(`Removed "${name}"`);
        }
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

    // Add / Update Order Manually (for WhatsApp orders placed on customer phones)
    const addOrderForm = document.getElementById("addOrderForm");
    document.getElementById("toggleAddOrderBtn")?.addEventListener("click", () => {
      addOrderForm.hidden = !addOrderForm.hidden;
    });
    document.getElementById("cancelAddOrderBtn")?.addEventListener("click", () => {
      addOrderForm.hidden = true;
    });
    addOrderForm?.addEventListener("submit", (e) => {
      e.preventDefault();
      const id = document.getElementById("oId").value.trim().toUpperCase();
      const customerName = document.getElementById("oCustomer").value.trim();
      if (!id || !customerName) return toast("Please enter Order ID and Customer Name.");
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
        city: document.getElementById("oCity").value.trim(),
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
      toast(`Saved order ${id}! Click "Publish Free" to update live site.`);
    });

    // Order Status, Verify Payment & Save Tracking Details
    document.getElementById("admOrderList").addEventListener("change", (e) => {
      const oid = e.target.getAttribute("data-order-status");
      if (oid) saveOrderStatus(oid, Number(e.target.value));
    });

    document.getElementById("admOrderList").addEventListener("click", (e) => {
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
        saveOrderRecord({ ...existing, paymentVerified: nextVerified, statusIndex: nextStatus });
        renderOrders();
        toast(nextVerified ? `Order ${oid} marked Payment Verified ✓!` : `Order ${oid} set back to Pending Verification.`);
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
        saveOrderRecord({
          ...existing,
          courierName,
          trackingNumber,
          trackingUrl: safeHttpUrl(rawUrl),
          eta,
          statusIndex: nextStatus,
          paymentVerified: existing.paymentVerified || nextStatus >= 1,
        });
        renderOrders();
        toast(`Saved tracking for ${oid}! Click "Publish Free" to sync live.`);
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
