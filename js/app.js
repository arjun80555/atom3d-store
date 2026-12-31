/**
 * LayerCraft Studio — Storefront Application Logic
 * Handles easy navigation, live search, filtering, cart (localStorage),
 * 3-step Checkout with ₹50 Advance Cash on Delivery, Custom STL Quote Calculator,
 * and live Order Tracking.
 */
(function () {
  "use strict";

  const CFG = window.STORE_CONFIG;
  const PRODUCTS = window.PRODUCTS;
  const CATEGORIES = window.CATEGORIES;

  const CAT_META = window.CATEGORY_META || {};

  const STORAGE_CART = "layercraft_cart_v1";
  const STORAGE_ORDERS = "layercraft_orders_v1";
  const STORAGE_COUPON = "layercraft_coupon_v1";

  const state = {
    category: "All",
    search: "",
    under500: false,
    priceRange: "all", // "all" | "under300" | "under500" | "500to1000" | "1000plus"
    customOnly: false,
    fastOnly: false,
    sort: "featured",
    cart: loadJSON(STORAGE_CART, []),
    couponCode: loadJSON(STORAGE_COUPON, null),
    orders: loadOrders(),
    cloudTracking: {},
    categoryOrder: {},
    // Product modal temporary selection
    pmProductId: null,
    pmColorIdx: 0,
    pmSizeIdx: 0,
    pmQty: 1,
    pmCustomText: "",
    // Checkout state
    coStep: 1,
    coAddress: {
      name: "", phone: "", email: "", line1: "", landmark: "", city: "", state: "Tamil Nadu", pincode: ""
    },
    coPayMethod: "prepaid", // "prepaid" (direct full payment) | "cod" (optional ₹50 advance)
    coUtr: "",
    coPendingOrderId: "",
    coConfirmedOrder: null,
    // Custom quote
    qColorIdx: 0,
    qFile: null,
  };

  /* --------------------------------------------------------------------------
     Helpers
  -------------------------------------------------------------------------- */
  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      /* ignore quota errors */
    }
  }

  function loadOrders() {
    const saved = loadJSON(STORAGE_ORDERS, []);
    const demoIds = new Set(CFG.demoOrders.map((o) => o.id));
    return [...saved.filter((o) => !demoIds.has(o.id)), ...CFG.demoOrders];
  }

  function rupee(amount) {
    const n = Math.round(Number(amount) || 0);
    return "₹" + n.toLocaleString("en-IN");
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function toast(msg) {
    const wrap = document.getElementById("toastContainer");
    const el = document.createElement("div");
    el.className = "toast";
    el.innerHTML = `<span class="toast-dot"></span><span>${esc(msg)}</span>`;
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(8px)";
      el.style.transition = "all 0.2s";
      setTimeout(() => el.remove(), 220);
    }, 2600);
  }

  function getProduct(id) {
    return PRODUCTS.find((p) => p.id === id);
  }

  function calcCartTotals() {
    const subtotal = state.cart.reduce((sum, item) => sum + item.unitPrice * item.qty, 0);
    let discount = 0;
    let freeShipByCoupon = false;
    let activeCoupon = null;

    if (state.couponCode && CFG.coupons[state.couponCode]) {
      const c = CFG.coupons[state.couponCode];
      const scopedIds = Array.isArray(c.productIds) ? c.productIds.filter(Boolean) : [];
      const eligibleSubtotal =
        scopedIds.length > 0
          ? state.cart
              .filter((item) => scopedIds.includes(item.productId))
              .reduce((sum, item) => sum + item.unitPrice * item.qty, 0)
          : subtotal;

      const hasEligibleProduct = scopedIds.length === 0 || eligibleSubtotal > 0;
      if (hasEligibleProduct && subtotal >= c.minOrder) {
        activeCoupon = { code: state.couponCode, ...c };
        if (c.type === "percent") discount = Math.round((eligibleSubtotal * c.value) / 100);
        if (c.type === "flat") discount = Math.min(c.value, eligibleSubtotal);
        if (c.type === "shipping") freeShipByCoupon = true;
      }
    }

    const afterDiscount = Math.max(0, subtotal - discount);
    const shipping =
      state.cart.length === 0 || freeShipByCoupon || afterDiscount >= CFG.freeShippingThreshold
        ? 0
        : CFG.standardShippingFee;

    const total = afterDiscount + shipping;
    const codAdvance = total > 0 ? Math.min(CFG.codAdvanceFee, total) : 0;
    const codBalance = Math.max(0, total - codAdvance);

    return {
      subtotal,
      discount,
      shipping,
      total,
      codAdvance,
      codBalance,
      activeCoupon,
      itemCount: state.cart.reduce((s, i) => s + i.qty, 0),
    };
  }

  /* --------------------------------------------------------------------------
     Populate Config Text
  -------------------------------------------------------------------------- */
  function hydrateConfigBindings() {
    document.querySelectorAll("[data-config]").forEach((el) => {
      const key = el.getAttribute("data-config");
      if (CFG[key] !== undefined) el.textContent = CFG[key];
    });
    // Keep hero mosaic prices synced with live Admin edits
    document.querySelectorAll(".hm-tile[data-open-product]").forEach((tile) => {
      const prod = getProduct(tile.getAttribute("data-open-product"));
      const priceEl = tile.querySelector(".hm-label strong");
      if (prod && priceEl) priceEl.textContent = rupee(getEffectivePrice(prod));
    });
    document.getElementById("yearNow").textContent = new Date().getFullYear();
  }

  /* --------------------------------------------------------------------------
     Navigation & Category Strips
  -------------------------------------------------------------------------- */
  function flameSvg(sizeClass = "sm") {
    return `<svg class="flame-svg ${sizeClass}" viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <linearGradient id="flm-${sizeClass}" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stop-color="#dc2626"/>
          <stop offset="55%" stop-color="#f97316"/>
          <stop offset="100%" stop-color="#fde047"/>
        </linearGradient>
      </defs>
      <path d="M12 2C12.8 5.4 16.4 7.3 17.8 11.2C18.5 13.1 18.2 15.8 16.8 17.7C15.5 19.6 13.8 21 11.9 21C8.3 21 5.6 18 5.6 14.3C5.6 11.4 7.2 8.7 9.1 7.2C8.8 8.9 9.3 10.1 10.1 10.6C9.6 7.4 10.6 4.4 12 2Z" fill="url(#flm-${sizeClass})"/>
      <path class="flame-inner" d="M12 10.5C12.8 12.2 14.4 13.4 14.4 15.7C14.4 17.6 13.2 19 11.8 19C10.2 19 9.1 17.7 9.1 15.9C9.1 14 10.5 12.3 12 10.5Z" fill="#fef9c3"/>
    </svg>`;
  }

  function getDealCategoryName() {
    return CATEGORIES.find((c) => CAT_META[c]?.isDeal) || "";
  }

  function isProductInDealCategory(p, catName = "") {
    if (!p) return false;
    if (catName && CAT_META[catName]?.isDeal) {
      const ids = Array.isArray(CAT_META[catName].productIds) ? CAT_META[catName].productIds : [];
      return ids.includes(p.id);
    }
    return CATEGORIES.some((c) => {
      const meta = CAT_META[c];
      return meta?.isDeal && Array.isArray(meta.productIds) && meta.productIds.includes(p.id);
    });
  }

  function getEffectivePrice(p) {
    if (!p) return 0;
    const hasDeal = isProductInDealCategory(p);
    if (hasDeal && Number(p.dealPrice) > 0 && Number(p.dealPrice) < Number(p.price)) {
      return Number(p.dealPrice);
    }
    return Number(p.price) || 0;
  }

  function getOldPrice(p) {
    if (!p) return 0;
    const eff = getEffectivePrice(p);
    const base = Math.max(Number(p.mrp) || 0, Number(p.price) || 0);
    return base > eff ? base : 0;
  }

  function matchesCategory(p, cat) {
    if (cat === "All") return true;
    if (p.category === cat) return true;
    if (Array.isArray(p.categories) && p.categories.includes(cat)) return true;
    if (cat === "Boyz' Picks" && Array.isArray(p.audience) && p.audience.includes("boys")) return true;
    if (cat === "Girls' Pick" && Array.isArray(p.audience) && p.audience.includes("girlies")) return true;
    const meta = CAT_META[cat];
    if (meta && Array.isArray(meta.productIds) && meta.productIds.includes(p.id)) return true;
    return false;
  }

  function sortByCategoryOrder(list, cat) {
    const order = state.categoryOrder && Array.isArray(state.categoryOrder[cat]) ? state.categoryOrder[cat] : null;
    if (!order || order.length === 0) return list;
    const pos = new Map(order.map((id, i) => [id, i]));
    return [...list].sort((a, b) => {
      const ia = pos.has(a.id) ? pos.get(a.id) : 9999;
      const ib = pos.has(b.id) ? pos.get(b.id) : 9999;
      return ia - ib;
    });
  }

  function getCategoryStats(cat) {
    const items = PRODUCTS.filter((p) => matchesCategory(p, cat));
    const minPrice = items.length ? Math.min(...items.map((p) => getEffectivePrice(p))) : 0;
    return { count: items.length, minPrice };
  }

  function renderCategoryNavs() {
    const headerStrip = document.getElementById("headerCatStrip");
    const shopPills = document.getElementById("shopFilterPills");
    const mobileCats = document.getElementById("mobileCatLinks");
    const footerCats = document.getElementById("footerCatLinks");
    const visualRail = document.getElementById("catVisualRail");
    const sheetCatGrid = document.getElementById("sheetCatGrid");

    const boysCountEl = document.getElementById("vibeCountBoys");
    const girliesCountEl = document.getElementById("vibeCountGirlies");
    const btsCountEl = document.getElementById("vibeCountBts");
    if (boysCountEl) boysCountEl.textContent = `(${getCategoryStats("Boyz' Picks").count})`;
    if (girliesCountEl) girliesCountEl.textContent = `(${getCategoryStats("Girls' Pick").count})`;
    if (btsCountEl) btsCountEl.textContent = `(${getCategoryStats("BTS").count})`;

    const getCatFlags = (cat) => {
      const meta = CAT_META[cat] || {};
      const isDeal = Boolean(meta.isDeal);
      const isBts = meta.theme === "bts" || /\bbts\b|bangtan|borahae/i.test(cat);
      const isGamer = /gamer|game|gaming|rgb/i.test(cat);
      return { meta, isDeal, isBts, isGamer };
    };

    const getCatPrefix = (cat) => {
      const { isDeal, isBts, isGamer } = getCatFlags(cat);
      if (isDeal) return "🔥 ";
      if (isBts) return "💜 ";
      if (isGamer) return "🎮 ";
      return "";
    };

    const buildCatButton = (cat, cls) => {
      const { isDeal, isBts, isGamer } = getCatFlags(cat);
      const extraCls = isDeal ? "deal-tab" : isBts ? "bts-tab" : isGamer ? "gamer-tab" : "";
      return `<button type="button" class="${cls} ${extraCls} ${state.category === cat ? "active" : ""}" data-cat="${esc(cat)}">${getCatPrefix(cat)}${esc(cat)}</button>`;
    };

    headerStrip.innerHTML = CATEGORIES.map((c) => buildCatButton(c, "cat-strip-btn")).join("");
    shopPills.innerHTML = CATEGORIES.map((c) => buildCatButton(c, "pill-btn")).join("");
    mobileCats.innerHTML = CATEGORIES.map((c) => {
      const st = getCategoryStats(c);
      return `<button type="button" class="mobile-nav-link mobile-cat-row ${state.category === c ? "active" : ""}" data-cat="${esc(c)}"><span>${getCatPrefix(c)}${esc(c)}</span><span class="cat-count-pill">${st.count}</span></button>`;
    }).join("");
    footerCats.innerHTML = CATEGORIES.slice(1)
      .map((c) => `<li><a href="#shop" data-cat="${esc(c)}">${esc(c)}</a></li>`)
      .join("");

    if (visualRail) {
      visualRail.innerHTML = CATEGORIES.map((cat) => {
        const { meta, isDeal, isBts, isGamer } = getCatFlags(cat);
        const st = getCategoryStats(cat);
        const extraCls = isDeal ? "deal-card-tab" : isBts ? "bts-card-tab" : isGamer ? "gamer-card-tab" : "";
        return `
          <button type="button" class="cat-vcard ${extraCls} ${state.category === cat ? "active" : ""}" data-cat="${esc(cat)}" role="listitem">
            <span class="cat-vcard-img ${isBts ? "is-logo-contain" : ""}">
              <img src="${esc(meta.image || "assets/prod-lamp.jpg")}" alt="${esc(cat)}" loading="lazy" />
            </span>
            <strong class="cat-vcard-title">${getCatPrefix(cat)}${esc(meta.short || cat)}</strong>
            <span class="cat-vcard-meta">${st.count} item${st.count === 1 ? "" : "s"}</span>
          </button>`;
      }).join("");
    }

    if (sheetCatGrid) {
      sheetCatGrid.innerHTML = CATEGORIES.map((cat) => {
        const { meta, isBts } = getCatFlags(cat);
        const st = getCategoryStats(cat);
        return `
          <button type="button" class="sheet-cat-card ${isBts ? "bts-card-tab" : ""} ${state.category === cat ? "active" : ""}" data-cat="${esc(cat)}">
            <img src="${esc(meta.image || "assets/prod-lamp.jpg")}" alt="${esc(cat)}" class="${isBts ? "is-logo-contain" : ""}" />
            <div class="sheet-cat-info">
              <strong>${getCatPrefix(cat)}${esc(meta.short || cat)}</strong>
              <span>${esc(meta.subtitle || "")}</span>
              <small>${st.count} item${st.count === 1 ? "" : "s"} • From ${rupee(st.minPrice)}</small>
            </div>
          </button>`;
      }).join("");
    }

    renderHotDealsSpotlight();
  }

  function selectCategory(cat, scrollToShop = false) {
    const prevCat = state.category;
    state.category = cat;
    renderCategoryNavs();
    renderCatalog();
    closeMobileMenu();
    closeSheet("catSheet");
    applyVibeMode(cat, cat !== prevCat && cat !== "All");
    if (scrollToShop) {
      const delay = cat !== "All" && cat !== prevCat ? 240 : 0;
      setTimeout(() => {
        document.getElementById("shop").scrollIntoView({ behavior: "smooth", block: "start" });
      }, delay);
    }
  }

  /* --------------------------------------------------------------------------
     Product Catalog Filtering & Rendering
  -------------------------------------------------------------------------- */
  function matchesPriceFilter(p) {
    const eff = getEffectivePrice(p);
    if (state.under500 && eff > 500) return false;
    if (state.priceRange === "under300") return eff <= 300;
    if (state.priceRange === "under500") return eff <= 500;
    if (state.priceRange === "500to1000") return eff >= 500 && eff <= 1000;
    if (state.priceRange === "1000plus") return eff > 1000;
    return true;
  }

  function getFilteredProducts() {
    const q = state.search.trim().toLowerCase();
    let list = PRODUCTS.filter((p) => {
      if (!matchesCategory(p, state.category)) return false;
      if (!matchesPriceFilter(p)) return false;
      if (state.customOnly && !p.customizable) return false;
      if (state.fastOnly && p.dispatchHours > 24) return false;
      if (q) {
        const hay = `${p.name} ${p.category} ${p.material} ${p.description} ${p.badge || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (state.sort === "price-asc") list.sort((a, b) => getEffectivePrice(a) - getEffectivePrice(b));
    else if (state.sort === "price-desc") list.sort((a, b) => getEffectivePrice(b) - getEffectivePrice(a));
    else if (state.sort === "rating") list.sort((a, b) => b.rating - a.rating || b.reviews - a.reviews);
    else if (state.sort === "fast") list.sort((a, b) => a.dispatchHours - b.dispatchHours);
    else list = sortByCategoryOrder(list, state.category);

    return list;
  }

  const PRICE_LABELS = {
    under300: "Under ₹300",
    under500: "Under ₹500",
    "500to1000": "₹500 – ₹1,000",
    "1000plus": "₹1,000+",
  };

  function getActiveFilterChips() {
    const chips = [];
    if (state.category !== "All") chips.push({ key: "category", label: state.category });
    if (state.priceRange !== "all") chips.push({ key: "priceRange", label: PRICE_LABELS[state.priceRange] || state.priceRange });
    else if (state.under500) chips.push({ key: "under500", label: "Under ₹500" });
    if (state.customOnly) chips.push({ key: "customOnly", label: "Customizable" });
    if (state.fastOnly) chips.push({ key: "fastOnly", label: "24h Dispatch" });
    if (state.search.trim()) chips.push({ key: "search", label: `"${state.search.trim()}"` });
    if (state.sort !== "featured") {
      const sortNames = {
        "price-asc": "Price: Low→High",
        "price-desc": "Price: High→Low",
        rating: "Top Rated",
        fast: "Fastest Dispatch",
      };
      chips.push({ key: "sort", label: sortNames[state.sort] || state.sort });
    }
    return chips;
  }

  function renderActiveFilterBar(listCount) {
    const bar = document.getElementById("activeFiltersBar");
    const badge = document.getElementById("filterActiveCount");
    const chips = getActiveFilterChips();

    if (badge) {
      badge.hidden = chips.length === 0;
      badge.textContent = chips.length;
    }

    if (!bar) return;
    if (chips.length === 0) {
      bar.hidden = true;
      bar.innerHTML = "";
      return;
    }

    bar.hidden = false;
    bar.innerHTML = `
      ${chips.map((c) => `<button type="button" class="af-chip" data-clear-filter="${esc(c.key)}">${esc(c.label)} <span aria-hidden="true">&times;</span></button>`).join("")}
      <button type="button" class="af-clear-all" id="afClearAllBtn">Clear all (${listCount})</button>
    `;
  }

  function syncFilterControls() {
    document.getElementById("under500Toggle").checked = state.under500 || state.priceRange === "under500";
    document.getElementById("customOnlyToggle").checked = state.customOnly;
    const fastEl = document.getElementById("fastDispatchToggle");
    if (fastEl) fastEl.checked = state.fastOnly;
    document.getElementById("sortSelect").value = state.sort;
    const clearBtn = document.getElementById("searchClearBtn");
    if (clearBtn) clearBtn.hidden = !state.search.trim();
  }

  function buildProductCardHtml(p, idx, forceDeal = false) {
    const isDeal = forceDeal || isProductInDealCategory(p);
    const effPrice = getEffectivePrice(p);
    const oldPrice = getOldPrice(p);
    const savePct = oldPrice > effPrice ? Math.round(((oldPrice - effPrice) / oldPrice) * 100) : 0;

    const swatches = (p.colors || [])
      .slice(0, 4)
      .map((c) => `<span class="swatch-dot" title="${esc(c.name)}" style="background:${c.hex}"></span>`)
      .join("");
    const more = (p.colors || []).length > 4 ? `<span class="pc-swatch-more">+${p.colors.length - 4}</span>` : "";

    const priceHtml = isDeal
      ? `<div class="deal-price-stage">
          ${oldPrice > effPrice ? `<div class="deal-old-row"><span class="deal-old-price">${rupee(oldPrice)}</span><span class="deal-off-tag">-${savePct}% OFF</span></div>` : ""}
          <div class="deal-new-wrap">
            ${flameSvg("sm")}
            <span class="deal-new-price">${rupee(effPrice)}</span>
          </div>
        </div>`
      : `<div class="pc-price-row">
          <div>
            <span class="pc-price">${rupee(effPrice)}</span>
            ${oldPrice > effPrice ? `<span class="pc-mrp">${rupee(oldPrice)}</span>` : ""}
          </div>
          <span class="pc-cod-tag">UPI &bull; COD</span>
        </div>`;

    return `
      <article class="product-card ${isDeal ? "is-deal" : ""} card-enter" style="--stagger:${Math.min(idx, 11) * 45}ms" data-product-id="${esc(p.id)}">
        <div class="pc-media" data-open-product="${esc(p.id)}">
          <img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy" />
          ${
            isDeal
              ? `<span class="deal-badge-flame">${flameSvg("xs")} HOT DEAL</span>${savePct > 0 ? `<span class="deal-save-pill">SAVE ${savePct}%</span>` : ""}`
              : p.badge
                ? `<span class="pc-badge ${esc(p.badgeType || "")}">${esc(p.badge)}</span>`
                : ""
          }
          <button type="button" class="pc-quick" data-open-product="${esc(p.id)}">Quick View</button>
        </div>
        <div class="pc-body">
          <div class="pc-meta">
            <span>${esc(p.category)}</span>
            <span class="pc-rating">★ ${(p.rating || 4.8).toFixed(1)} (${p.reviews || 0})</span>
          </div>
          <h3 class="pc-title" data-open-product="${esc(p.id)}">${esc(p.name)}</h3>
          <div class="pc-material">${esc(p.material)} • ${p.dispatchHours || 24}h dispatch</div>
          <div class="pc-swatches" aria-label="Available filament colors">${swatches}${more}</div>
          <div class="pc-bottom">
            ${priceHtml}
            <div class="pc-actions">
              <button type="button" class="btn ${isDeal ? "btn-primary" : "btn-dark"} btn-sm" data-quick-add="${esc(p.id)}">
                + Add to Cart
              </button>
              <button type="button" class="btn btn-outline btn-sm" data-open-product="${esc(p.id)}" aria-label="Options for ${esc(p.name)}">
                Options
              </button>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  function renderHotDealsSpotlight() {
    const sec = document.getElementById("hotDealsSection");
    if (!sec) return;
    const dealCat = getDealCategoryName();
    if (!dealCat) {
      sec.hidden = true;
      return;
    }
    const items = sortByCategoryOrder(
      PRODUCTS.filter((p) => matchesCategory(p, dealCat)),
      dealCat
    );
    if (items.length === 0) {
      sec.hidden = true;
      return;
    }
    const meta = CAT_META[dealCat] || {};
    const embers = Array.from({ length: 12 }, (_, i) => {
      const left = 6 + i * 8;
      const delay = (i * 0.31).toFixed(2);
      return `<span class="deal-ember" style="left:${left}%;animation-delay:${delay}s"></span>`;
    }).join("");

    sec.hidden = false;
    sec.innerHTML = `
      <div class="container">
        <div class="deals-banner">
          ${embers}
          <div class="deals-head">
            <div>
              <div class="deals-title-row">
                ${flameSvg("lg")}
                <h2>${esc(dealCat)}</h2>
              </div>
              <p class="deals-subtitle">${esc(meta.subtitle || "Hot limited-time price drops — grab them before they're gone!")}</p>
            </div>
            <button type="button" class="btn btn-outline btn-sm" data-cat="${esc(dealCat)}">View all deals (${items.length}) &rarr;</button>
          </div>
          <div class="deals-grid">
            ${items.map((p, i) => buildProductCardHtml(p, i, true)).join("")}
          </div>
        </div>
      </div>
    `;
  }

  function renderCatalog() {
    const grid = document.getElementById("productGrid");
    const empty = document.getElementById("emptyCatalog");
    const summary = document.getElementById("catalogSummary");
    const list = getFilteredProducts();

    const parts = [];
    if (state.category !== "All") parts.push(`in ${state.category}`);
    if (state.priceRange !== "all") parts.push(PRICE_LABELS[state.priceRange]);
    else if (state.under500) parts.push("under ₹500");
    if (state.customOnly) parts.push("customizable");
    if (state.fastOnly) parts.push("24h dispatch");
    if (state.search.trim()) parts.push(`matching "${state.search.trim()}"`);

    summary.textContent = `Showing ${list.length} of ${PRODUCTS.length} items${parts.length ? " " + parts.join(" • ") : ""}`;
    renderActiveFilterBar(list.length);
    syncFilterControls();

    if (list.length === 0) {
      grid.innerHTML = "";
      empty.hidden = false;
      return;
    }

    empty.hidden = true;
    const viewingDealCat = Boolean(CAT_META[state.category]?.isDeal);
    grid.innerHTML = list.map((p, idx) => buildProductCardHtml(p, idx, viewingDealCat)).join("");
  }

  /* --------------------------------------------------------------------------
     Live Search Dropdown
  -------------------------------------------------------------------------- */
  function renderSearchDropdown() {
    const box = document.getElementById("searchResults");
    const q = state.search.trim().toLowerCase();
    if (!q) {
      box.hidden = true;
      return;
    }

    const matches = PRODUCTS.filter((p) =>
      `${p.name} ${p.category} ${p.material}`.toLowerCase().includes(q)
    ).slice(0, 6);

    if (matches.length === 0) {
      box.innerHTML = `<div class="sr-empty">No prints matching "<strong>${esc(state.search)}</strong>"</div>`;
    } else {
      box.innerHTML = matches
        .map(
          (p) => `
          <button type="button" class="sr-item" data-sr-pick="${esc(p.id)}">
            <img src="${esc(p.image)}" alt="" />
            <div class="sr-item-info">
              <strong>${esc(p.name)}</strong>
              <span>${esc(p.category)} • ${esc(p.material)}</span>
            </div>
            <span class="sr-item-price">${rupee(getEffectivePrice(p))}</span>
          </button>`
        )
        .join("");
    }
    box.hidden = false;
  }

  /* --------------------------------------------------------------------------
     Product Detail Quick-View Modal
  -------------------------------------------------------------------------- */
  function openProductModal(id) {
    const p = getProduct(id);
    if (!p) return;
    state.pmProductId = id;
    state.pmColorIdx = 0;
    state.pmSizeIdx = Math.max(0, p.sizes.findIndex((s) => s.priceDelta === 0));
    state.pmQty = 1;
    state.pmCustomText = "";
    renderProductModal();
    document.getElementById("productModal").hidden = false;
    document.body.style.overflow = "hidden";
  }

  function renderProductModal() {
    const p = getProduct(state.pmProductId);
    if (!p) return;
    const size = p.sizes[state.pmSizeIdx] || p.sizes[0];
    const color = p.colors[state.pmColorIdx] || p.colors[0];
    const isDeal = isProductInDealCategory(p);
    const basePrice = getEffectivePrice(p);
    const unitPrice = basePrice + (size.priceDelta || 0);
    const lineTotal = unitPrice * state.pmQty;
    const mrpUnit = (getOldPrice(p) || p.mrp || p.price) + (size.priceDelta || 0);
    const savePct = mrpUnit > unitPrice ? Math.round(((mrpUnit - unitPrice) / mrpUnit) * 100) : 0;
    const codBal = Math.max(0, lineTotal - CFG.codAdvanceFee);

    const specsHtml = Object.entries(p.specs)
      .map(([k, v]) => `<div class="pm-spec-item"><span>${esc(k.replace(/([A-Z])/g, " $1"))}</span><strong>${esc(v)}</strong></div>`)
      .join("");

    document.getElementById("pmBody").innerHTML = `
      <div class="pm-gallery">
        <img src="${esc(p.image)}" alt="${esc(p.name)}" />
        <div class="pm-specs">${specsHtml}</div>
      </div>
      <div class="pm-details">
        <div class="pm-breadcrumb">Shop &rsaquo; ${esc(p.category)} &rsaquo; ${esc(p.name)}</div>
        <h2 id="pmTitle">${esc(p.name)}</h2>
        <div class="pm-rating-row">
          <strong>★ ${p.rating.toFixed(1)}</strong>
          <span>${p.reviews} reviews</span>
          <span>•</span>
          <span>Dispatches in ${p.dispatchHours} hrs</span>
        </div>
        <div class="pm-price-box">
          ${
            isDeal
              ? `<div class="deal-new-wrap">${flameSvg("sm")}<span class="deal-new-price">${rupee(unitPrice)}</span></div>`
              : `<span class="pm-price">${rupee(unitPrice)}</span>`
          }
          ${mrpUnit > unitPrice ? `<span class="${isDeal ? "deal-old-price" : "pm-mrp"}">${rupee(mrpUnit)}</span><span class="pm-save">Save ${savePct}%</span>` : ""}
        </div>
        <p class="pm-desc">${esc(p.description)}</p>

        <div class="field">
          <span class="pm-option-label">Filament Color: <span>${esc(color.name)}</span></span>
          <div class="swatch-row">
            ${p.colors
              .map(
                (c, i) => `<button type="button" class="swatch-choice ${i === state.pmColorIdx ? "active" : ""}" style="background:${c.hex}" data-pm-color="${i}" title="${esc(c.name)}" aria-label="Color ${esc(c.name)}"></button>`
              )
              .join("")}
          </div>
        </div>

        <div class="field">
          <span class="pm-option-label">Size / Pack Option:</span>
          <div class="pm-size-row">
            ${p.sizes
              .map((s, i) => {
                const pr = basePrice + (s.priceDelta || 0);
                return `<button type="button" class="size-btn ${i === state.pmSizeIdx ? "active" : ""}" data-pm-size="${i}">${esc(s.label)} — ${rupee(pr)}</button>`;
              })
              .join("")}
          </div>
        </div>

        ${
          p.customizable
            ? `<div class="field">
                <label for="pmCustomInput">${esc(p.customLabel || "Custom Note")}</label>
                <input type="text" id="pmCustomInput" maxlength="40" placeholder="${esc(p.customPlaceholder || "Enter custom text")}" value="${esc(state.pmCustomText)}" />
              </div>`
            : ""
        }

        <div class="pm-cod-box">
          <strong>Direct Full Payment (UPI)</strong> for fastest dispatch &bull; Or choose <strong>Cash on Delivery</strong> (${rupee(CFG.codAdvanceFee)} advance, ${rupee(codBal)} on delivery) at checkout.
        </div>

        <div class="pm-buy-row">
          <div class="qty-stepper" aria-label="Quantity">
            <button type="button" data-pm-qty="-1" aria-label="Decrease quantity">−</button>
            <span>${state.pmQty}</span>
            <button type="button" data-pm-qty="1" aria-label="Increase quantity">+</button>
          </div>
          <button type="button" class="btn btn-dark" id="pmAddCartBtn">Add to Cart • ${rupee(lineTotal)}</button>
          <button type="button" class="btn btn-primary" id="pmBuyNowBtn">Buy Now</button>
        </div>
      </div>
    `;

    const customInput = document.getElementById("pmCustomInput");
    if (customInput) {
      customInput.addEventListener("input", (e) => {
        state.pmCustomText = e.target.value;
      });
    }
  }

  /* --------------------------------------------------------------------------
     Cart Management
  -------------------------------------------------------------------------- */
  function addToCart(productId, opts = {}) {
    const p = getProduct(productId);
    if (!p) return;
    const color = p.colors[opts.colorIdx ?? 0] || p.colors[0];
    const size = p.sizes[opts.sizeIdx ?? Math.max(0, p.sizes.findIndex((s) => s.priceDelta === 0))] || p.sizes[0];
    const qty = Math.max(1, opts.qty || 1);
    const customText = (opts.customText || "").trim();
    const unitPrice = getEffectivePrice(p) + (size.priceDelta || 0);

    const key = `${p.id}__${color.name}__${size.label}__${customText}`;
    const existing = state.cart.find((item) => item.key === key);
    if (existing) {
      existing.qty += qty;
    } else {
      state.cart.push({
        key,
        productId: p.id,
        name: p.name,
        image: p.image,
        color: color.name,
        size: size.label,
        customText,
        unitPrice,
        qty,
      });
    }

    saveJSON(STORAGE_CART, state.cart);
    renderCart();
    toast(`Added "${p.name}" to cart`);
  }

  function updateCartQty(key, delta) {
    const idx = state.cart.findIndex((i) => i.key === key);
    if (idx === -1) return;
    state.cart[idx].qty += delta;
    if (state.cart[idx].qty <= 0) state.cart.splice(idx, 1);
    saveJSON(STORAGE_CART, state.cart);
    renderCart();
  }

  function removeCartItem(key) {
    state.cart = state.cart.filter((i) => i.key !== key);
    saveJSON(STORAGE_CART, state.cart);
    renderCart();
  }

  function renderCart() {
    const totals = calcCartTotals();
    document.getElementById("cartCount").textContent = totals.itemCount;
    document.getElementById("mbnCartCount").textContent = totals.itemCount;
    document.getElementById("cartHeadSub").textContent = `${totals.itemCount} item${totals.itemCount === 1 ? "" : "s"}`;

    // Free shipping bar
    const sp = document.getElementById("shippingProgress");
    const remain = Math.max(0, CFG.freeShippingThreshold - totals.subtotal);
    const pct = Math.min(100, (totals.subtotal / CFG.freeShippingThreshold) * 100);
    if (totals.itemCount === 0) {
      sp.innerHTML = `Free delivery on orders <strong>${rupee(CFG.freeShippingThreshold)}+</strong> • Direct UPI full payment &amp; COD available`;
    } else if (remain > 0) {
      sp.innerHTML = `Add <strong>${rupee(remain)}</strong> more for <strong>FREE shipping!</strong><div class="sp-bar"><div class="sp-fill" style="width:${pct}%"></div></div>`;
    } else {
      sp.innerHTML = `<strong style="color:var(--green)">🎉 You unlocked FREE pan-India shipping!</strong><div class="sp-bar"><div class="sp-fill" style="width:100%"></div></div>`;
    }

    const wrap = document.getElementById("cartItemsWrap");
    const footer = document.getElementById("cartFooter");

    if (state.cart.length === 0) {
      wrap.innerHTML = `
        <div class="cart-empty">
          <h3>Your cart is empty</h3>
          <p>Browse our 3D printed lamps, organizers, dragons &amp; personalized gifts. Pay directly in full via UPI, or pick optional Cash on Delivery (₹${CFG.codAdvanceFee} adv).</p>
          <button type="button" class="btn btn-primary" id="cartBrowseBtn">Explore Shop</button>
        </div>`;
      footer.innerHTML = "";
      document.getElementById("cartBrowseBtn")?.addEventListener("click", () => {
        closeCart();
        document.getElementById("shop").scrollIntoView({ behavior: "smooth" });
      });
      return;
    }

    wrap.innerHTML = state.cart
      .map(
        (item) => `
        <div class="cart-item">
          <img src="${esc(item.image)}" alt="${esc(item.name)}" />
          <div>
            <div class="ci-top">
              <h4 class="ci-title">${esc(item.name)}</h4>
              <button type="button" class="ci-remove" data-remove-key="${esc(item.key)}">Remove</button>
            </div>
            <div class="ci-meta">
              ${esc(item.color)} • ${esc(item.size)}
              ${item.customText ? `<br><span class="ci-custom">Note: "${esc(item.customText)}"</span>` : ""}
            </div>
            <div class="ci-bottom">
              <div class="qty-stepper">
                <button type="button" data-qty-key="${esc(item.key)}" data-delta="-1" aria-label="Decrease">−</button>
                <span>${item.qty}</span>
                <button type="button" data-qty-key="${esc(item.key)}" data-delta="1" aria-label="Increase">+</button>
              </div>
              <span class="ci-price">${rupee(item.unitPrice * item.qty)}</span>
            </div>
          </div>
        </div>`
      )
      .join("");

    footer.innerHTML = `
      <form class="coupon-row" id="couponForm">
        <input type="text" id="couponInput" placeholder="Coupon (try FIRST10 or PRINT50)" value="${esc(state.couponCode || "")}" />
        <button type="submit" class="btn btn-outline btn-sm">${state.couponCode ? "Change" : "Apply"}</button>
      </form>
      <div id="couponMsg" class="coupon-msg" ${totals.activeCoupon ? "" : "hidden"}>
        ${totals.activeCoupon ? `Applied <strong>${esc(totals.activeCoupon.code)}</strong> — ${esc(totals.activeCoupon.label)} <button type="button" id="removeCouponBtn" style="border:0;background:none;color:var(--danger);text-decoration:underline;padding:0;margin-left:4px;font-size:11.5px;">Remove</button>` : ""}
      </div>

      <div class="sum-row"><span>Subtotal</span><span>${rupee(totals.subtotal)}</span></div>
      ${totals.discount > 0 ? `<div class="sum-row" style="color:var(--green)"><span>Discount</span><span>−${rupee(totals.discount)}</span></div>` : ""}
      <div class="sum-row"><span>Shipping</span><span>${totals.shipping === 0 ? "FREE" : rupee(totals.shipping)}</span></div>
      <div class="sum-row total"><span>Order Total</span><span>${rupee(totals.total)}</span></div>

      <div class="cod-summary-pill">
        <span>Full UPI: <strong>${rupee(totals.total)}</strong></span>
        <span>Or COD: <strong>${rupee(totals.codAdvance)}</strong> adv</span>
      </div>

      <button type="button" class="btn btn-primary btn-lg btn-block" id="proceedCheckoutBtn">
        Proceed to Checkout &rarr;
      </button>
    `;

    document.getElementById("couponForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const raw = document.getElementById("couponInput").value.trim().toUpperCase();
      const msgEl = document.getElementById("couponMsg");
      if (!raw) {
        state.couponCode = null;
        saveJSON(STORAGE_COUPON, null);
        renderCart();
        return;
      }
      const c = CFG.coupons[raw];
      if (!c) {
        msgEl.hidden = false;
        msgEl.className = "coupon-msg error";
        msgEl.textContent = "Invalid coupon code. Try FIRST10, PRINT50, or FREESHIP.";
        return;
      }
      const scopedIds = Array.isArray(c.productIds) ? c.productIds.filter(Boolean) : [];
      if (scopedIds.length > 0) {
        const hasMatch = state.cart.some((item) => scopedIds.includes(item.productId));
        if (!hasMatch) {
          const names = scopedIds
            .map((id) => getProduct(id)?.name || id)
            .join(" or ");
          msgEl.hidden = false;
          msgEl.className = "coupon-msg error";
          msgEl.textContent = `${raw} only applies when ${names} is in your cart.`;
          return;
        }
      }
      if (totals.subtotal < c.minOrder) {
        msgEl.hidden = false;
        msgEl.className = "coupon-msg error";
        msgEl.textContent = `${raw} requires a minimum subtotal of ${rupee(c.minOrder)}.`;
        return;
      }
      state.couponCode = raw;
      saveJSON(STORAGE_COUPON, raw);
      renderCart();
      toast(`Coupon ${raw} applied!`);
    });

    document.getElementById("removeCouponBtn")?.addEventListener("click", () => {
      state.couponCode = null;
      saveJSON(STORAGE_COUPON, null);
      renderCart();
    });

    document.getElementById("proceedCheckoutBtn")?.addEventListener("click", () => {
      closeCart();
      openCheckout();
    });
  }

  function openCart() {
    document.getElementById("cartBackdrop").hidden = false;
    document.getElementById("cartDrawer").hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeCart() {
    document.getElementById("cartBackdrop").hidden = true;
    document.getElementById("cartDrawer").hidden = true;
    document.body.style.overflow = "";
  }

  function openMobileMenu() {
    document.getElementById("menuBackdrop").hidden = false;
    document.getElementById("mobileMenu").hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeMobileMenu() {
    document.getElementById("menuBackdrop").hidden = true;
    document.getElementById("mobileMenu").hidden = true;
    document.body.style.overflow = "";
  }

  /* --------------------------------------------------------------------------
     Mobile Bottom Sheets (Category Explorer & Filter/Sort)
  -------------------------------------------------------------------------- */
  function openSheet(sheetId) {
    closeMobileMenu();
    closeCart();
    const bd = document.getElementById(`${sheetId}Backdrop`);
    const sh = document.getElementById(sheetId);
    if (!sh) return;
    if (sheetId === "filterSheet") renderFilterSheet();
    if (bd) bd.hidden = false;
    sh.hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeSheet(sheetId) {
    const bd = document.getElementById(`${sheetId}Backdrop`);
    const sh = document.getElementById(sheetId);
    if (bd) bd.hidden = true;
    if (sh) sh.hidden = true;
    if (
      document.getElementById("catSheet").hidden &&
      document.getElementById("filterSheet").hidden &&
      document.getElementById("cartDrawer").hidden &&
      document.getElementById("mobileMenu").hidden
    ) {
      document.body.style.overflow = "";
    }
  }

  function renderFilterSheet() {
    const sortWrap = document.getElementById("sheetSortOptions");
    const catWrap = document.getElementById("sheetFilterCats");
    const priceWrap = document.getElementById("sheetPriceOptions");
    const customCb = document.getElementById("sfCustomToggle");
    const fastCb = document.getElementById("sfFastToggle");
    const applyBtn = document.getElementById("sfApplyBtn");
    const subtitle = document.getElementById("filterSheetSubtitle");

    const sorts = [
      { id: "featured", label: "Featured" },
      { id: "price-asc", label: "Price: Low → High" },
      { id: "price-desc", label: "Price: High → Low" },
      { id: "rating", label: "Highest Rated ★" },
      { id: "fast", label: "Fastest Dispatch" },
    ];
    sortWrap.innerHTML = sorts
      .map((s) => `<button type="button" class="sheet-opt-btn ${state.sort === s.id ? "active" : ""}" data-sf-sort="${s.id}">${esc(s.label)}</button>`)
      .join("");

    catWrap.innerHTML = CATEGORIES.map(
      (c) => `<button type="button" class="pill-btn ${state.category === c ? "active" : ""}" data-sf-cat="${esc(c)}">${esc(c)}</button>`
    ).join("");

    const prices = [
      { id: "all", label: "Any Price" },
      { id: "under300", label: "Under ₹300" },
      { id: "under500", label: "Under ₹500" },
      { id: "500to1000", label: "₹500 – ₹1,000" },
      { id: "1000plus", label: "₹1,000+" },
    ];
    const effectivePrice = state.priceRange !== "all" ? state.priceRange : state.under500 ? "under500" : "all";
    priceWrap.innerHTML = prices
      .map((pr) => `<button type="button" class="pill-btn ${effectivePrice === pr.id ? "active" : ""}" data-sf-price="${pr.id}">${esc(pr.label)}</button>`)
      .join("");

    customCb.checked = state.customOnly;
    fastCb.checked = state.fastOnly;

    const count = getFilteredProducts().length;
    applyBtn.textContent = `Show ${count} Product${count === 1 ? "" : "s"}`;
    subtitle.textContent = `${count} matching item${count === 1 ? "" : "s"} right now`;
  }

  function resetAllFilters() {
    state.category = "All";
    state.search = "";
    state.under500 = false;
    state.priceRange = "all";
    state.customOnly = false;
    state.fastOnly = false;
    state.sort = "featured";
    document.getElementById("globalSearch").value = "";
    applyVibeMode("All", false);
    renderCategoryNavs();
    renderCatalog();
  }

  /* --------------------------------------------------------------------------
     Checkout Flow (3 Steps with ₹50 Advance Cash on Delivery)
  -------------------------------------------------------------------------- */
  function openCheckout() {
    if (state.cart.length === 0) {
      toast("Your cart is empty — add a 3D print first!");
      return;
    }
    state.coStep = 1;
    state.coPendingOrderId = `A3D-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    state.coConfirmedOrder = null;
    renderCheckout();
    document.getElementById("checkoutModal").hidden = false;
    document.body.style.overflow = "hidden";
  }

  function buildRealUpiQrSvg(upiUri) {
    // Real scannable ISO/IEC 18004 QR code via qrcode-generator (zero payment gateway fee!)
    if (typeof window.qrcode === "function") {
      try {
        const qr = window.qrcode(0, "M");
        qr.addData(upiUri);
        qr.make();
        return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
      } catch {
        /* fall through to fallback notice */
      }
    }
    return `<div class="qr-offline">Use your UPI ID or the app buttons to pay.</div>`;
  }

  function renderOrderSummaryPanel(totals, payMethod) {
    const items = state.cart
      .map((i) => `<div class="co-mini-item"><span>${i.qty}× ${esc(i.name)} <small style="color:var(--muted)">(${esc(i.color)})</small></span><span>${rupee(i.unitPrice * i.qty)}</span></div>`)
      .join("");
    const payNow = payMethod === "cod" ? totals.codAdvance : totals.total;
    const payLater = payMethod === "cod" ? totals.codBalance : 0;

    return `
      <aside class="co-panel">
        <h4>Order Summary (${totals.itemCount})</h4>
        ${items}
        <hr style="border:0;border-top:1px solid var(--border);margin:10px 0;">
        <div class="sum-row"><span>Subtotal</span><span>${rupee(totals.subtotal)}</span></div>
        ${totals.discount > 0 ? `<div class="sum-row" style="color:var(--green)"><span>Discount</span><span>−${rupee(totals.discount)}</span></div>` : ""}
        <div class="sum-row"><span>Delivery</span><span>${totals.shipping === 0 ? "FREE" : rupee(totals.shipping)}</span></div>
        <div class="sum-row total"><span>Total</span><span>${rupee(totals.total)}</span></div>
        <div class="cod-summary-pill" style="flex-direction:column;align-items:stretch;gap:4px;">
          <div style="display:flex;justify-content:space-between"><span>Pay Now (UPI):</span><strong style="color:var(--accent-hover)">${rupee(payNow)}</strong></div>
          <div style="display:flex;justify-content:space-between"><span>Pay on Delivery:</span><strong>${rupee(payLater)}</strong></div>
        </div>
        <p style="margin:6px 0 0;font-size:11.5px;color:var(--muted)">Estimated dispatch: 24–72 hrs from ${esc(CFG.cityState)}.</p>
      </aside>
    `;
  }

  function renderCheckout() {
    const stepper = document.getElementById("coStepper");
    stepper.querySelectorAll(".co-step").forEach((el) => {
      const s = Number(el.getAttribute("data-step"));
      el.classList.toggle("active", s === state.coStep);
      el.classList.toggle("done", s < state.coStep);
    });

    const body = document.getElementById("coBody");
    const totals = calcCartTotals();

    if (state.coStep === 1) {
      const a = state.coAddress;
      body.innerHTML = `
        <div class="co-layout">
          <form id="coAddressForm" novalidate>
            <div class="quote-form-grid">
              <div class="field">
                <label for="coName">Full Name *</label>
                <input type="text" id="coName" value="${esc(a.name)}" placeholder="e.g., Arjun Mehta" required />
              </div>
              <div class="field">
                <label for="coPhone">Mobile Number (10 digits) *</label>
                <input type="tel" id="coPhone" maxlength="10" value="${esc(a.phone)}" placeholder="9876543210" required />
              </div>
            </div>
            <div class="field">
              <label for="coEmail">Email (optional, for receipt)</label>
              <input type="email" id="coEmail" value="${esc(a.email)}" placeholder="arjun@example.com" />
            </div>
            <div class="field">
              <label for="coLine1">House / Flat No., Building & Street *</label>
              <input type="text" id="coLine1" value="${esc(a.line1)}" placeholder="Flat 302, Green Park Residency, MG Road" required />
            </div>
            <div class="field">
              <label for="coLandmark">Landmark (optional)</label>
              <input type="text" id="coLandmark" value="${esc(a.landmark)}" placeholder="Near Metro Station" />
            </div>
            <div class="quote-form-grid">
              <div class="field">
                <label for="coCity">City / District *</label>
                <input type="text" id="coCity" value="${esc(a.city)}" placeholder="Chennai" required />
              </div>
              <div class="field">
                <label for="coPincode">PIN Code (6 digits) *</label>
                <input type="text" id="coPincode" maxlength="6" value="${esc(a.pincode)}" placeholder="600001" required />
              </div>
            </div>
            <div class="field">
              <label for="coState">State / UT *</label>
              <select id="coState">
                ${CFG.indianStates.map((st) => `<option value="${esc(st)}" ${st === a.state ? "selected" : ""}>${esc(st)}</option>`).join("")}
              </select>
            </div>
            <p class="co-err" id="coErr" hidden></p>
            <div class="co-nav-row">
              <button type="button" class="btn btn-outline" data-close-modal="checkoutModal">Back to Shop</button>
              <button type="submit" class="btn btn-primary btn-lg">Continue to Payment &rarr;</button>
            </div>
          </form>
          ${renderOrderSummaryPanel(totals, state.coPayMethod)}
        </div>
      `;

      document.getElementById("coAddressForm").addEventListener("submit", (e) => {
        e.preventDefault();
        const name = document.getElementById("coName").value.trim();
        const phone = document.getElementById("coPhone").value.replace(/\D/g, "");
        const email = document.getElementById("coEmail").value.trim();
        const line1 = document.getElementById("coLine1").value.trim();
        const landmark = document.getElementById("coLandmark").value.trim();
        const city = document.getElementById("coCity").value.trim();
        const pincode = document.getElementById("coPincode").value.replace(/\D/g, "");
        const st = document.getElementById("coState").value;

        const err = document.getElementById("coErr");
        if (name.length < 2) return showCoErr(err, "Please enter your full name.");
        if (!/^[6-9]\d{9}$/.test(phone)) return showCoErr(err, "Please enter a valid 10-digit Indian mobile number.");
        if (line1.length < 6) return showCoErr(err, "Please enter your complete street address.");
        if (city.length < 2) return showCoErr(err, "Please enter your city.");
        if (!/^\d{6}$/.test(pincode)) return showCoErr(err, "Please enter a valid 6-digit PIN code.");

        state.coAddress = { name, phone, email, line1, landmark, city, state: st, pincode };
        state.coStep = 2;
        renderCheckout();
      });
      return;
    }

    if (state.coStep === 2) {
      const isCod = state.coPayMethod === "cod";
      const amountNow = isCod ? totals.codAdvance : totals.total;
      const amountLater = isCod ? totals.codBalance : 0;
      const orderRef = state.coPendingOrderId || `A3D-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const txNote = `${orderRef} ${isCod ? "COD50" : "FULL"}`;
      const queryParams =
        `pa=${encodeURIComponent(CFG.upiId)}` +
        `&pn=${encodeURIComponent(CFG.upiPayeeName)}` +
        `&tr=${encodeURIComponent(orderRef)}` +
        `&tn=${encodeURIComponent(txNote)}` +
        `&am=${Number(amountNow).toFixed(2)}` +
        `&cu=INR`;

      const upiUri = `upi://pay?${queryParams}`;
      const qrMarkup = CFG.upiQrImagePath
        ? `<img src="${esc(CFG.upiQrImagePath)}" alt="UPI QR code to pay ${rupee(amountNow)}" />`
        : buildRealUpiQrSvg(upiUri);

      body.innerHTML = `
        <div class="co-layout">
          <form id="coPayForm" novalidate>
            <div class="zero-fee-banner">
              <span class="zf-dot"></span>
              <span><strong>0% Fee Direct UPI Gateway</strong> — 100% goes straight to <strong>${esc(CFG.businessName)}</strong> (${esc(CFG.upiId)})</span>
            </div>

            <div class="pay-option ${!isCod ? "selected" : ""}" data-select-pay="prepaid">
              <div class="pay-option-head">
                <label><input type="radio" name="payMethod" value="prepaid" ${!isCod ? "checked" : ""} /> Direct Full Payment (UPI)</label>
                <span class="pay-badge">RECOMMENDED &bull; FASTEST</span>
              </div>
              <p class="pay-desc">Pay the full <strong>${rupee(totals.total)}</strong> directly now via GPay, PhonePe, or Paytm. Priority dispatch with <strong>₹0 due on delivery</strong>.</p>
            </div>

            <div class="pay-option ${isCod ? "selected" : ""}" data-select-pay="cod">
              <div class="pay-option-head">
                <label><input type="radio" name="payMethod" value="cod" ${isCod ? "checked" : ""} /> Cash on Delivery (${rupee(CFG.codAdvanceFee)} Advance)</label>
                <span class="pay-badge" style="color:var(--ink);background:var(--bg-soft);border-color:var(--border-strong);">OPTIONAL</span>
              </div>
              <p class="pay-desc">Pay just <strong>${rupee(totals.codAdvance)}</strong> advance now via UPI to confirm. Pay remaining <strong>${rupee(totals.codBalance)}</strong> in cash or UPI at delivery.</p>
            </div>

            <div class="upi-box">
              <div class="qr-frame" id="upiQrFrame">
                ${qrMarkup}
                <span class="qr-caption">Scan to pay ${rupee(amountNow)}</span>
                <small style="display:block;font-size:9.5px;color:var(--green);font-weight:600;margin-top:2px;">Ref: ${esc(orderRef)}</small>
              </div>
              <div>
                <div class="upi-math-row">
                  <div class="math-tile now">
                    <span>${isCod ? "Advance Fee Now" : "Full Payment Now"}</span>
                    <strong>${rupee(amountNow)}</strong>
                  </div>
                  <div class="math-tile later">
                    <span>Pay on Delivery</span>
                    <strong>${rupee(amountLater)}</strong>
                  </div>
                </div>

                <div class="upi-id-row">
                  <span class="upi-id-pill">${esc(CFG.upiId)}</span>
                  <button type="button" class="btn btn-outline btn-sm" id="copyUpiBtn">Copy UPI ID</button>
                </div>

                <small style="display:block;font-size:11px;color:var(--muted);margin:0 0 6px;">Tap an app button below to copy UPI ID &amp; follow the steps (or scan the QR):</small>
                <div class="upi-app-grid" aria-label="Copy UPI ID to pay with a UPI app">
                  <button type="button" class="upi-app-btn" data-upi-app="GPay">GPay</button>
                  <button type="button" class="upi-app-btn" data-upi-app="PhonePe">PhonePe</button>
                  <button type="button" class="upi-app-btn" data-upi-app="Paytm">Paytm</button>
                  <button type="button" class="upi-app-btn primary" data-upi-app="UPI">Any UPI</button>
                </div>

                <div class="upi-guide-box" id="upiGuideBox" hidden></div>

                <div class="field" style="margin-bottom:0">
                  <label for="coUtr">UPI Reference Number *</label>
                  <input type="text" id="coUtr" maxlength="22" value="${esc(state.coUtr)}" placeholder="Enter UPI Reference Number after paying ${rupee(amountNow)}" />
                  <small style="display:block;font-size:11.5px;color:var(--muted);margin-top:4px;">After paying in GPay / PhonePe / Paytm, enter your <strong>UPI Reference Number</strong> above so we can verify your payment fast.</small>
                </div>
              </div>
            </div>

            <p class="co-err" id="coErr" hidden></p>
            <div class="co-nav-row">
              <button type="button" class="btn btn-outline" id="coBackToAddr">&larr; Edit Address</button>
              <button type="submit" class="btn btn-primary btn-lg">
                ${isCod ? `Submit COD Order (${rupee(amountNow)} Adv)` : `Submit Order (${rupee(amountNow)} Paid)`}
              </button>
            </div>
          </form>
          ${renderOrderSummaryPanel(totals, state.coPayMethod)}
        </div>
      `;

      body.querySelectorAll("[data-select-pay]").forEach((el) => {
        el.addEventListener("click", () => {
          const val = el.getAttribute("data-select-pay");
          if (state.coPayMethod !== val) {
            state.coPayMethod = val;
            renderCheckout();
          }
        });
      });

      const copyText = (text) => {
        if (navigator.clipboard?.writeText) {
          return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
        }
        fallbackCopy(text);
      };
      const fallbackCopy = (text) => {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); } catch { /* ignore */ }
        ta.remove();
      };

      document.getElementById("copyUpiBtn")?.addEventListener("click", () => {
        copyText(CFG.upiId);
        toast(`UPI ID copied! Paste ${CFG.upiId} in Pay anyone & pay ${rupee(amountNow)}`);
      });

      // Copy UPI ID + show simple Pay Anyone instruction message + highlight UTR field
      body.querySelectorAll("[data-upi-app]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const appName = btn.getAttribute("data-upi-app");
          const guide = document.getElementById("upiGuideBox");
          const utrInput = document.getElementById("coUtr");
          const paySection = appName === "GPay" ? "GPay → Pay anyone" : appName === "PhonePe" ? "PhonePe → To Mobile / UPI ID" : appName === "Paytm" ? "Paytm → To UPI ID" : "your UPI app → Pay anyone";

          copyText(CFG.upiId);

          if (guide) {
            guide.hidden = false;
            guide.innerHTML =
              `<strong>UPI ID copied!</strong> Paste <code>${esc(CFG.upiId)}</code> in <strong>${esc(paySection)}</strong>, ` +
              `pay <strong>${rupee(amountNow)}</strong>, then fill the <strong>UPI Reference Number *</strong> below for payment confirmation.`;
          }

          if (utrInput) {
            utrInput.classList.remove("utr-highlight");
            void utrInput.offsetWidth;
            utrInput.classList.add("utr-highlight");
            utrInput.focus({ preventScroll: true });
          }

          toast(`UPI ID copied! Paste in ${paySection} & pay ${rupee(amountNow)}`);
        });
      });

      document.getElementById("coBackToAddr")?.addEventListener("click", () => {
        state.coUtr = document.getElementById("coUtr").value.trim();
        state.coStep = 1;
        renderCheckout();
      });

      document.getElementById("coPayForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const utr = document.getElementById("coUtr").value.trim();
        const err = document.getElementById("coErr");
        const submitBtn = e.currentTarget.querySelector('button[type="submit"]');
        if (utr.length < 6) {
          return showCoErr(
            err,
            `Please enter your UPI Reference Number after paying ${rupee(amountNow)} (min 6 characters).`
          );
        }

        state.coUtr = utr;
        const orderId = state.coPendingOrderId || `A3D-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
        const addr = state.coAddress;
        const order = {
          id: orderId,
          createdAt: new Date().toISOString(),
          statusIndex: 0, // Order Placed (Advance verification pending)
          paymentVerified: false,
          customerName: addr.name,
          phone: addr.phone,
          email: addr.email || "",
          addressLine1: addr.line1,
          landmark: addr.landmark || "",
          cityName: addr.city,
          stateName: addr.state,
          pincode: addr.pincode,
          address: `${addr.line1}${addr.landmark ? ", Landmark: " + addr.landmark : ""}, ${addr.city}, ${addr.state} - ${addr.pincode}`,
          city: `${addr.city}, ${addr.state}`,
          paymentMethod: state.coPayMethod,
          couponCode: totals.activeCoupon?.code || "",
          subtotal: totals.subtotal,
          discount: totals.discount,
          shipping: totals.shipping,
          total: totals.total,
          advanceAmount: amountNow,
          balanceDue: amountLater,
          utr,
          items: state.cart.map((i) => ({
            name: i.name,
            qty: i.qty,
            color: i.color,
            size: i.size,
            customText: i.customText,
            price: i.unitPrice,
          })),
          eta: "Est. Dispatch: Within 24–72 hrs",
        };

        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = "Placing Order...";
        }

        let syncedToCloud = false;
        try {
          const res = await fetch("/api/store", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "place-order", order }),
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data.ok) {
            syncedToCloud = true;
          }
        } catch {
          syncedToCloud = false;
        }

        order.syncedToCloud = syncedToCloud;

        const existingSaved = loadJSON(STORAGE_ORDERS, []);
        existingSaved.unshift(order);
        saveJSON(STORAGE_ORDERS, existingSaved);
        state.orders = loadOrders();
        state.coConfirmedOrder = order;

        // Clear cart
        state.cart = [];
        state.couponCode = null;
        saveJSON(STORAGE_CART, []);
        saveJSON(STORAGE_COUPON, null);
        renderCart();

        state.coStep = 3;
        renderCheckout();
        toast(syncedToCloud ? `Order ${orderId} sent to store admin!` : `Order ${orderId} confirmed!`);
      });
      return;
    }

    // Step 3: Order Confirmed
    const o = state.coConfirmedOrder;
    const isCod = o.paymentMethod === "cod";
    const waText = encodeURIComponent(
      `Hi ${CFG.businessName}! I just placed order *${o.id}*.\n` +
        `Name: ${o.customerName}\n` +
        `Phone: ${o.phone}\n` +
        (o.email ? `Email: ${o.email}\n` : "") +
        `Method: ${isCod ? "COD (₹50 Advance)" : "Full Prepaid UPI"}\n` +
        `Advance/Paid Now: ${rupee(o.advanceAmount)} (UPI Ref: ${o.utr})\n` +
        `Balance on Delivery: ${rupee(o.balanceDue)}\n` +
        `Items: ${o.items.map((i) => `${i.qty}x ${i.name} (${i.color}, ${i.size}${i.customText ? `, Note: "${i.customText}"` : ""})`).join(", ")}\n` +
        `Address: ${o.address}`
    );

    body.innerHTML = `
      <div class="confirm-wrap">
        <div class="confirm-icon">✓</div>
        <h3>Order Received — Verification Pending</h3>
        <p style="margin:0;color:var(--muted)">Thank you, <strong>${esc(o.customerName)}</strong>. We saved your UPI Reference Number (<code>${esc(o.utr)}</code>). We will quickly confirm the <strong>${rupee(o.advanceAmount)}</strong> credit in our UPI app and start 3D printing right away!</p>
        <div class="confirm-id">Order ID: ${esc(o.id)}</div>

        <div class="confirm-summary">
          <div class="sum-row"><span>Payment Status</span><strong style="color:var(--accent-hover)">Pending UPI Verification</strong></div>
          <div class="sum-row"><span>Payment Mode</span><strong>${isCod ? "Cash on Delivery (₹50 Advance)" : "Direct Full Payment (UPI)"}</strong></div>
          <div class="sum-row"><span>Amount Submitted (UPI Ref: ${esc(o.utr)})</span><strong>${rupee(o.advanceAmount)}</strong></div>
          <div class="sum-row"><span>Balance Payable on Delivery</span><strong style="color:var(--green)">${rupee(o.balanceDue)}</strong></div>
          <div class="sum-row total"><span>Grand Total</span><span>${rupee(o.total)}</span></div>
          <p style="margin:10px 0 0;font-size:12.5px;color:var(--muted)"><strong>Delivering to:</strong> ${esc(o.address)}</p>
        </div>

        <p style="margin:0 0 14px;font-size:13px;color:var(--ink-2)"><strong>Next step:</strong> Tap below to share your order &amp; UPI Reference Number on WhatsApp for fastest verification.</p>

        <div class="confirm-actions">
          <a href="https://wa.me/${esc(CFG.whatsappNumber)}?text=${waText}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-lg">Confirm on WhatsApp &rarr;</a>
          <button type="button" class="btn btn-outline" id="printReceiptBtn">Print Receipt</button>
          <button type="button" class="btn btn-dark" id="trackThisOrderBtn">Track This Order</button>
        </div>
      </div>
    `;

    document.getElementById("printReceiptBtn")?.addEventListener("click", () => window.print());
    document.getElementById("trackThisOrderBtn")?.addEventListener("click", () => {
      document.getElementById("checkoutModal").hidden = true;
      openTrackModal(o.id);
    });
  }

  function showCoErr(el, msg) {
    el.hidden = false;
    el.textContent = msg;
  }

  /* --------------------------------------------------------------------------
     Order Tracking Modal
  -------------------------------------------------------------------------- */
  const TRACK_STEPS = [
    "Order Placed",
    "Payment Verified",
    "3D Printing in Studio",
    "Quality Check & Packing",
    "Shipped via Courier",
    "Delivered",
  ];

  function openTrackModal(prefillId = "") {
    document.getElementById("trackModal").hidden = false;
    document.body.style.overflow = "hidden";
    if (prefillId) {
      document.getElementById("trackInput").value = prefillId;
      renderTrackResult(prefillId);
    }
  }

  function safeHttpUrl(url) {
    const raw = String(url || "").trim();
    return /^https?:\/\//i.test(raw) ? raw : "";
  }

  function renderTrackResult(rawId) {
    const id = rawId.trim().toUpperCase();
    const out = document.getElementById("trackResult");

    // Check local orders + Admin local overrides + live Netlify cloud tracking map
    const localOverrideTracking = loadJSON(STORAGE_ADMIN_OVERRIDE, null)?.orderTracking || {};
    const cloudRecord = state.cloudTracking[id] || localOverrideTracking[id] || null;
    const localOrder = state.orders.find((o) => o.id.toUpperCase() === id) || null;
    const order = localOrder && cloudRecord
      ? { ...localOrder, ...cloudRecord, items: cloudRecord.items?.length ? cloudRecord.items : localOrder.items }
      : cloudRecord || localOrder;

    if (!order) {
      out.innerHTML = `<div class="track-card" style="text-align:center;color:var(--muted)">No order found for <strong>${esc(id)}</strong>. Check the ID or try <code>LC-2026-1001</code>.</div>`;
      return;
    }

    const isVerified = Boolean(order.paymentVerified || order.statusIndex >= 1);
    const trackUrl = safeHttpUrl(order.trackingUrl);

    const stepsHtml = TRACK_STEPS.map((label, i) => {
      const cls = i < order.statusIndex ? "done" : i === order.statusIndex ? "current" : "";
      const sym = i < order.statusIndex ? "✓" : i + 1;
      return `<div class="t-step ${cls}"><span class="t-dot">${sym}</span><span>${esc(label)}</span></div>`;
    }).join("");

    const shipmentBox =
      order.courierName || order.trackingNumber || trackUrl
        ? `<div class="shipment-box">
            <div class="ship-head">
              <div>
                <span class="ship-label">Shipment Tracking</span>
                <strong>${esc(order.courierName || "Courier Partner")}${order.trackingNumber ? ` &bull; <span class="mono-sm">${esc(order.trackingNumber)}</span>` : ""}</strong>
              </div>
              ${order.trackingNumber ? `<button type="button" class="btn btn-outline btn-sm" id="copyAwbBtn" data-awb="${esc(order.trackingNumber)}">Copy ID</button>` : ""}
            </div>
            ${
              trackUrl
                ? `<a href="${esc(trackUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-block">Track Shipment Live &nearr;</a>`
                : `<small style="color:var(--muted)">Courier link will appear here as soon as your parcel is handed over.</small>`
            }
          </div>`
        : "";

    out.innerHTML = `
      <div class="track-card">
        <div class="track-meta">
          <div>
            <strong>${esc(order.id)}</strong> • ${esc(order.customerName)}
            <div style="margin-top:4px;">
              <span class="track-pay-pill ${isVerified ? "verified" : ""}">
                ${isVerified ? "Payment Verified ✓" : "Pending UPI Verification"}
              </span>
            </div>
          </div>
          <div style="color:var(--green);font-weight:600">${esc(order.eta || "In progress")}</div>
        </div>
        <div class="track-steps">${stepsHtml}</div>
        ${shipmentBox}
        <div style="padding-top:10px;border-top:1px solid var(--border);font-size:13px;display:grid;gap:4px;">
          <div><strong>Items:</strong> ${(order.items || []).map((i) => `${i.qty || 1}× ${esc(i.name)}`).join(", ")}</div>
          <div><strong>Payment:</strong> ${order.paymentMethod === "cod" ? `COD — Advance ${rupee(order.advanceAmount)}, Balance on Delivery ${rupee(order.balanceDue)}` : `Direct Full Payment — ${rupee(order.total)}`}</div>
          ${order.city ? `<div><strong>Destination:</strong> ${esc(order.city)}</div>` : ""}
        </div>
      </div>
    `;

    document.getElementById("copyAwbBtn")?.addEventListener("click", (ev) => {
      const awb = ev.currentTarget.getAttribute("data-awb");
      navigator.clipboard?.writeText(awb).then(
        () => toast(`Copied Tracking ID: ${awb}`),
        () => toast(`Tracking ID: ${awb}`)
      );
    });
  }

  /* --------------------------------------------------------------------------
     Custom 3D Print Quote Calculator
  -------------------------------------------------------------------------- */
  function initCustomQuote() {
    const matSel = document.getElementById("qMaterial");
    const qualSel = document.getElementById("qQuality");
    const swatches = document.getElementById("qColorSwatches");

    matSel.innerHTML = CFG.customPrint.materials
      .map((m) => `<option value="${esc(m.id)}">${esc(m.name)} — ${esc(m.note)}</option>`)
      .join("");
    qualSel.innerHTML = CFG.customPrint.qualities
      .map((q) => `<option value="${esc(q.id)}" ${q.id === "standard" ? "selected" : ""}>${esc(q.name)} (${esc(q.desc)})</option>`)
      .join("");
    swatches.innerHTML = CFG.customPrint.colors
      .map(
        (c, i) => `<button type="button" class="swatch-choice ${i === state.qColorIdx ? "active" : ""}" style="background:${c.hex}" data-q-color="${i}" title="${esc(c.name)}" aria-label="${esc(c.name)}"></button>`
      )
      .join("");

    swatches.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-q-color]");
      if (!btn) return;
      state.qColorIdx = Number(btn.getAttribute("data-q-color"));
      swatches.querySelectorAll(".swatch-choice").forEach((el, idx) => el.classList.toggle("active", idx === state.qColorIdx));
    });

    const recalc = () => {
      const mat = CFG.customPrint.materials.find((m) => m.id === matSel.value) || CFG.customPrint.materials[0];
      const weight = Math.max(1, Math.min(5000, Number(document.getElementById("qWeight").value) || 50));
      const qty = Math.max(1, Math.min(100, Number(document.getElementById("qQty").value) || 1));
      const infill = Number(document.getElementById("qInfill").value) || 20;
      document.getElementById("qInfillLabel").textContent = `${infill}%`;

      // Exact per-gram pricing: PLA Pro+ = ₹5/g, ABS = ₹8/g
      const rate = Number(mat.ratePerGram) || CFG.customPrint.ratePerGramBase || 5;
      const unitEst = Math.round(weight * rate);
      const total = unitEst * qty;

      document.getElementById("qEstimatePrice").textContent = rupee(total);
      document.getElementById("qEstimateRange").textContent =
        qty > 1
          ? `${weight} g × ₹${rate}/g (${mat.name}) = ${rupee(unitEst)}/unit × ${qty} • Final weight confirmed after slicing`
          : `${weight} g × ₹${rate}/g (${mat.name}) • Exact weight & quote confirmed after slicing`;
    };

    ["qMaterial", "qQuality", "qWeight", "qQty", "qInfill"].forEach((id) => {
      document.getElementById(id).addEventListener("input", recalc);
    });
    recalc();

    // File dropzone
    const dz = document.getElementById("stlDropzone");
    const fileInput = document.getElementById("stlFileInput");
    const setFile = (file) => {
      if (!file) return;
      const maxBytes = 8 * 1024 * 1024;
      if (file.size > maxBytes) {
        state.qFile = null;
        fileInput.value = "";
        dz.classList.remove("has-file");
        document.getElementById("dropzoneTitle").textContent = "File exceeds 8 MB direct upload limit";
        document.getElementById("dropzoneMeta").textContent = "Please upload it to Google Drive and paste the link above instead.";
        toast("File is over 8 MB — please paste a Drive link!");
        return;
      }
      state.qFile = file;
      dz.classList.add("has-file");
      document.getElementById("dropzoneTitle").textContent = `Selected: ${file.name}`;
      document.getElementById("dropzoneMeta").textContent = `${(file.size / 1024 / 1024).toFixed(2)} MB • Ready to send`;
    };
    fileInput.addEventListener("change", () => setFile(fileInput.files[0]));
    dz.addEventListener("dragover", (e) => {
      e.preventDefault();
      dz.classList.add("dragover");
    });
    dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
    dz.addEventListener("drop", (e) => {
      e.preventDefault();
      dz.classList.remove("dragover");
      const file = e.dataTransfer.files[0];
      if (file) {
        try {
          const dt = new DataTransfer();
          dt.items.add(file);
          fileInput.files = dt.files;
        } catch {
          /* fallback for older browsers */
        }
        setFile(file);
      }
    });

    // Submit custom order request (Netlify Forms -> emails straight to store owner!)
    document.getElementById("customQuoteForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const modelLink = document.getElementById("qModelLink").value.trim();
      const name = document.getElementById("qName").value.trim();
      const phone = document.getElementById("qPhone").value.replace(/\D/g, "");
      const email = document.getElementById("qEmail").value.trim();
      const notes = document.getElementById("qNotes").value.trim();
      const fb = document.getElementById("qFeedback");
      const submitBtn = document.getElementById("qSubmitBtn");

      if (!modelLink && !state.qFile) {
        fb.hidden = false;
        fb.className = "quote-feedback error";
        fb.textContent = "Please paste a 3D model link OR upload a 3D file (.STL / .OBJ / .3MF / .STEP / .ZIP).";
        return;
      }
      if (name.length < 2) {
        fb.hidden = false;
        fb.className = "quote-feedback error";
        fb.textContent = "Please enter your name.";
        return;
      }
      if (!/^[6-9]\d{9}$/.test(phone) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        fb.hidden = false;
        fb.className = "quote-feedback error";
        fb.textContent = "Please provide a valid 10-digit mobile number or email address so we can send your quote.";
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        fb.hidden = false;
        fb.className = "quote-feedback error";
        fb.textContent = "Please enter a valid email address where we can send your quote.";
        return;
      }

      const quoteId = `A3D-${Math.floor(1000 + Math.random() * 9000)}`;
      const mat = CFG.customPrint.materials.find((m) => m.id === matSel.value);
      const color = CFG.customPrint.colors[state.qColorIdx];
      const est = document.getElementById("qEstimatePrice").textContent;
      document.getElementById("qHiddenId").value = quoteId;
      document.getElementById("qHiddenColor").value = color.name;
      document.getElementById("qHiddenEst").value = est;

      const summaryText =
        `Quote Request ID: ${quoteId}\n` +
        `Name: ${name}\n` +
        `Email: ${email}\n` +
        `WhatsApp/Phone: ${phone || "Not provided"}\n` +
        `Model Link: ${modelLink || "None"}\n` +
        `File Attached: ${state.qFile ? state.qFile.name : "None"}\n` +
        `Material: ${mat.name} | Color: ${color.name}\n` +
        `Infill: ${document.getElementById("qInfill").value}% | Qty: ${document.getElementById("qQty").value}\n` +
        `Ballpark Estimate: ${est}\n` +
        `Notes: ${notes || "None"}`;

      const mailtoHref = `mailto:${encodeURIComponent(CFG.supportEmail)}?subject=${encodeURIComponent(`Custom 3D Print Quote — ${quoteId}`)}&body=${encodeURIComponent(summaryText)}`;
      const waMsg = encodeURIComponent(`Hi ${CFG.businessName}! ${summaryText}`);

      submitBtn.disabled = true;
      submitBtn.textContent = "Sending...";

      let sentToNetlify = false;
      try {
        // NOTE: Do NOT set Content-Type header manually when sending FormData with files.
        const res = await fetch("/", { method: "POST", body: new FormData(form) });
        if (res.ok && !res.redirected && res.status === 200) {
          // Local Python http.server returns 501 for POST; Netlify returns 200.
          sentToNetlify = true;
        }
      } catch {
        sentToNetlify = false;
      }

      submitBtn.disabled = false;
      submitBtn.textContent = "Send for Quote";

      fb.hidden = false;
      fb.className = "quote-feedback";
      const modelDesc = modelLink ? `link` : `${esc(state.qFile.name)}`;

      if (sentToNetlify) {
        fb.innerHTML =
          `<strong>Request ${quoteId} sent!</strong> We received your ${modelDesc} and will email the exact quote to <strong>${esc(email)}</strong>${phone ? ` (or WhatsApp <strong>${esc(phone)}</strong>)` : ""}. ` +
          `<div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:10px;">` +
          `<a href="https://wa.me/${esc(CFG.whatsappNumber)}?text=${waMsg}" target="_blank" rel="noopener" style="text-decoration:underline;font-weight:700;">Also ping on WhatsApp &rarr;</a>` +
          `</div>`;
        toast(`Custom order ${quoteId} emailed to ${CFG.businessName}!`);
      } else {
        fb.innerHTML =
          `<strong>Request ${quoteId} prepared!</strong> (Email auto-send activates once deployed on Netlify.) Send it right now via: ` +
          `<div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:12px;">` +
          `<a href="${mailtoHref}" style="text-decoration:underline;font-weight:700;">Open in Email App &rarr;</a>` +
          `<a href="https://wa.me/${esc(CFG.whatsappNumber)}?text=${waMsg}" target="_blank" rel="noopener" style="text-decoration:underline;font-weight:700;">Send on WhatsApp &rarr;</a>` +
          `</div>`;
        toast(`Custom request ${quoteId} ready to send!`);
      }
    });
  }

  /* --------------------------------------------------------------------------
     Global Event Listeners
  -------------------------------------------------------------------------- */
  function bindEvents() {
    // Category clicks anywhere
    document.addEventListener("click", (e) => {
      const catEl = e.target.closest("[data-cat]");
      if (catEl) {
        const scroll = !catEl.closest("#shopFilterPills");
        selectCategory(catEl.getAttribute("data-cat"), scroll);
        return;
      }

      const openProd = e.target.closest("[data-open-product]");
      if (openProd) {
        openProductModal(openProd.getAttribute("data-open-product"));
        return;
      }

      const quickAdd = e.target.closest("[data-quick-add]");
      if (quickAdd) {
        const id = quickAdd.getAttribute("data-quick-add");
        const p = getProduct(id);
        if (p && p.customizable) {
          openProductModal(id);
          toast("Add your custom text/note first!");
        } else {
          addToCart(id);
        }
        return;
      }

      const srPick = e.target.closest("[data-sr-pick]");
      if (srPick) {
        document.getElementById("searchResults").hidden = true;
        openProductModal(srPick.getAttribute("data-sr-pick"));
        return;
      }

      // Product modal internal actions
      const pmColor = e.target.closest("[data-pm-color]");
      if (pmColor) {
        state.pmColorIdx = Number(pmColor.getAttribute("data-pm-color"));
        renderProductModal();
        return;
      }
      const pmSize = e.target.closest("[data-pm-size]");
      if (pmSize) {
        state.pmSizeIdx = Number(pmSize.getAttribute("data-pm-size"));
        renderProductModal();
        return;
      }
      const pmQty = e.target.closest("[data-pm-qty]");
      if (pmQty) {
        state.pmQty = Math.max(1, state.pmQty + Number(pmQty.getAttribute("data-pm-qty")));
        renderProductModal();
        return;
      }
      if (e.target.closest("#pmAddCartBtn")) {
        addToCart(state.pmProductId, {
          colorIdx: state.pmColorIdx,
          sizeIdx: state.pmSizeIdx,
          qty: state.pmQty,
          customText: state.pmCustomText,
        });
        document.getElementById("productModal").hidden = true;
        document.body.style.overflow = "";
        return;
      }
      if (e.target.closest("#pmBuyNowBtn")) {
        addToCart(state.pmProductId, {
          colorIdx: state.pmColorIdx,
          sizeIdx: state.pmSizeIdx,
          qty: state.pmQty,
          customText: state.pmCustomText,
        });
        document.getElementById("productModal").hidden = true;
        openCheckout();
        return;
      }

      // Cart item controls
      const qtyKey = e.target.closest("[data-qty-key]");
      if (qtyKey) {
        updateCartQty(qtyKey.getAttribute("data-qty-key"), Number(qtyKey.getAttribute("data-delta")));
        return;
      }
      const rmKey = e.target.closest("[data-remove-key]");
      if (rmKey) {
        removeCartItem(rmKey.getAttribute("data-remove-key"));
        return;
      }

      // Close modal buttons
      const closeMod = e.target.closest("[data-close-modal]");
      if (closeMod) {
        document.getElementById(closeMod.getAttribute("data-close-modal")).hidden = true;
        document.body.style.overflow = "";
        return;
      }

      if (e.target.closest("[data-close-menu]")) {
        closeMobileMenu();
        return;
      }

      const closeSh = e.target.closest("[data-close-sheet]");
      if (closeSh) {
        closeSheet(closeSh.getAttribute("data-close-sheet"));
        return;
      }

      const quickExplore = e.target.closest("[data-quick-explore]");
      if (quickExplore) {
        const mode = quickExplore.getAttribute("data-quick-explore");
        resetAllFilters();
        if (mode === "under500") state.priceRange = "under500";
        if (mode === "custom") state.customOnly = true;
        if (mode === "fast") state.fastOnly = true;
        if (mode === "toprated") state.sort = "rating";
        renderCategoryNavs();
        renderCatalog();
        closeSheet("catSheet");
        document.getElementById("shop").scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }

      const clearChip = e.target.closest("[data-clear-filter]");
      if (clearChip) {
        const key = clearChip.getAttribute("data-clear-filter");
        if (key === "category") {
          state.category = "All";
          applyVibeMode("All", false);
        }
        if (key === "priceRange") { state.priceRange = "all"; state.under500 = false; }
        if (key === "under500") state.under500 = false;
        if (key === "customOnly") state.customOnly = false;
        if (key === "fastOnly") state.fastOnly = false;
        if (key === "sort") state.sort = "featured";
        if (key === "search") {
          state.search = "";
          document.getElementById("globalSearch").value = "";
        }
        renderCategoryNavs();
        renderCatalog();
        return;
      }

      if (e.target.closest("#afClearAllBtn")) {
        resetAllFilters();
        return;
      }

      // Filter Bottom Sheet interactive controls
      const sfSort = e.target.closest("[data-sf-sort]");
      if (sfSort) {
        state.sort = sfSort.getAttribute("data-sf-sort");
        renderCatalog();
        renderFilterSheet();
        return;
      }
      const sfCat = e.target.closest("[data-sf-cat]");
      if (sfCat) {
        state.category = sfCat.getAttribute("data-sf-cat");
        renderCategoryNavs();
        renderCatalog();
        renderFilterSheet();
        return;
      }
      const sfPrice = e.target.closest("[data-sf-price]");
      if (sfPrice) {
        const val = sfPrice.getAttribute("data-sf-price");
        state.priceRange = val;
        state.under500 = val === "under500";
        renderCatalog();
        renderFilterSheet();
      }
    });

    // Click backdrop to close modals
    document.querySelectorAll(".modal-backdrop").forEach((bd) => {
      bd.addEventListener("click", (e) => {
        if (e.target === bd) {
          bd.hidden = true;
          document.body.style.overflow = "";
        }
      });
    });

    // Search input
    const searchInput = document.getElementById("globalSearch");
    const searchClearBtn = document.getElementById("searchClearBtn");
    searchInput.addEventListener("input", () => {
      state.search = searchInput.value;
      if (searchClearBtn) searchClearBtn.hidden = !state.search.trim();
      renderSearchDropdown();
      renderCatalog();
    });
    searchClearBtn?.addEventListener("click", () => {
      searchInput.value = "";
      state.search = "";
      searchClearBtn.hidden = true;
      document.getElementById("searchResults").hidden = true;
      renderCatalog();
      searchInput.focus();
    });
    searchInput.addEventListener("focus", renderSearchDropdown);
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".search-wrap")) {
        document.getElementById("searchResults").hidden = true;
      }
    });

    // Shop filters
    document.getElementById("under500Toggle").addEventListener("change", (e) => {
      state.under500 = e.target.checked;
      state.priceRange = e.target.checked ? "under500" : "all";
      renderCatalog();
    });
    document.getElementById("customOnlyToggle").addEventListener("change", (e) => {
      state.customOnly = e.target.checked;
      renderCatalog();
    });
    document.getElementById("fastDispatchToggle")?.addEventListener("change", (e) => {
      state.fastOnly = e.target.checked;
      renderCatalog();
    });
    document.getElementById("sortSelect").addEventListener("change", (e) => {
      state.sort = e.target.value;
      renderCatalog();
    });
    document.getElementById("resetFiltersBtn").addEventListener("click", resetAllFilters);

    // Filter sheet toggles & actions
    document.getElementById("sfCustomToggle")?.addEventListener("change", (e) => {
      state.customOnly = e.target.checked;
      renderCatalog();
      renderFilterSheet();
    });
    document.getElementById("sfFastToggle")?.addEventListener("change", (e) => {
      state.fastOnly = e.target.checked;
      renderCatalog();
      renderFilterSheet();
    });
    document.getElementById("sfResetBtn")?.addEventListener("click", () => {
      resetAllFilters();
      renderFilterSheet();
    });
    document.getElementById("sfApplyBtn")?.addEventListener("click", () => {
      closeSheet("filterSheet");
      document.getElementById("shop").scrollIntoView({ behavior: "smooth", block: "start" });
    });

    // Sheet triggers & backdrops
    document.getElementById("mbnCatsBtn")?.addEventListener("click", () => openSheet("catSheet"));
    document.getElementById("openAllCatsSheetBtn")?.addEventListener("click", () => openSheet("catSheet"));
    document.getElementById("openFilterSheetBtn")?.addEventListener("click", () => openSheet("filterSheet"));
    document.getElementById("catSheetBackdrop")?.addEventListener("click", () => closeSheet("catSheet"));
    document.getElementById("filterSheetBackdrop")?.addEventListener("click", () => closeSheet("filterSheet"));

    // Drawers
    document.getElementById("openCartBtn").addEventListener("click", openCart);
    document.getElementById("mbnCartBtn").addEventListener("click", openCart);
    document.getElementById("closeCartBtn").addEventListener("click", closeCart);
    document.getElementById("cartBackdrop").addEventListener("click", closeCart);

    document.getElementById("openMenuBtn").addEventListener("click", openMobileMenu);
    document.getElementById("menuBackdrop").addEventListener("click", closeMobileMenu);

    // Track Order triggers
    ["openTrackBtn", "mobileTrackBtn", "footerTrackBtn", "mobileHeaderTrackBtn", "sheetTrackBtn"].forEach((id) => {
      document.getElementById(id)?.addEventListener("click", () => {
        closeMobileMenu();
        closeSheet("catSheet");
        openTrackModal();
      });
    });
    document.getElementById("fillDemoOrderBtn").addEventListener("click", () => {
      document.getElementById("trackInput").value = "LC-2026-1001";
      renderTrackResult("LC-2026-1001");
    });
    document.getElementById("trackForm").addEventListener("submit", (e) => {
      e.preventDefault();
      renderTrackResult(document.getElementById("trackInput").value);
    });

    // Keyboard shortcuts: "/" focuses search, Escape closes modals/drawers/sheets
    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) {
        e.preventDefault();
        searchInput.focus();
      } else if (e.key === "Escape") {
        document.getElementById("searchResults").hidden = true;
        document.querySelectorAll(".modal-backdrop").forEach((m) => (m.hidden = true));
        closeSheet("catSheet");
        closeSheet("filterSheet");
        closeCart();
        closeMobileMenu();
        document.body.style.overflow = "";
      }
    });
  }

  /* --------------------------------------------------------------------------
     Apply Admin Overrides (Local Preview + Optional Netlify Cloud Sync)
  -------------------------------------------------------------------------- */
  const STORAGE_ADMIN_OVERRIDE = "layercraft_admin_store_v1";

  const DEFAULT_AUDIENCE_BY_ID = Object.fromEntries(
    PRODUCTS.filter((p) => Array.isArray(p.audience)).map((p) => [p.id, p.audience])
  );

  const DEFAULT_BTS_META = {
    short: "BTS",
    subtitle: "Borahae & Bangtan picks 💜",
    image: "assets/bts-logo.jpg",
    theme: "bts",
    productIds: ["lithophane-lamp", "custom-nameplate", "flexi-cat-keychains"],
  };

  function ensureBuiltInStoreCategories() {
    if (!CATEGORIES.includes("BTS")) {
      const girlIdx = CATEGORIES.indexOf("Girls' Pick");
      if (girlIdx !== -1) CATEGORIES.splice(girlIdx + 1, 0, "BTS");
      else CATEGORIES.push("BTS");
    }
    if (!CAT_META["BTS"]) {
      CAT_META["BTS"] = { ...DEFAULT_BTS_META };
    }
  }

  function applyStoreOverrides(data) {
    if (!data || typeof data !== "object") return;
    if (Array.isArray(data.products) && data.products.length > 0) {
      const merged = data.products.map((p) => ({
        ...p,
        audience: Array.isArray(p.audience) ? p.audience : DEFAULT_AUDIENCE_BY_ID[p.id] || [],
        categories: Array.isArray(p.categories) ? p.categories : p.category ? [p.category] : [],
      }));
      PRODUCTS.splice(0, PRODUCTS.length, ...merged);
    }
    if (data.coupons && typeof data.coupons === "object") {
      CFG.coupons = data.coupons;
    }
    if (data.settings && typeof data.settings === "object") {
      Object.assign(CFG, data.settings);
    }
    if (Array.isArray(data.categories) && data.categories.length > 0) {
      CATEGORIES.splice(0, CATEGORIES.length, ...data.categories);
    }
    if (data.categoryMeta && typeof data.categoryMeta === "object") {
      Object.keys(CAT_META).forEach((k) => delete CAT_META[k]);
      Object.assign(CAT_META, data.categoryMeta);
    }
    if (data.categoryOrder && typeof data.categoryOrder === "object") {
      state.categoryOrder = data.categoryOrder;
    }
    if (data.orderTracking && typeof data.orderTracking === "object") {
      state.cloudTracking = { ...state.cloudTracking, ...data.orderTracking };
    }
    ensureBuiltInStoreCategories();
  }

  async function syncCloudOverrides() {
    try {
      const res = await fetch("/api/store", { cache: "no-store" });
      if (!res.ok) return;
      const json = await res.json();
      if (json && json.data) {
        applyStoreOverrides(json.data);
        hydrateConfigBindings();
        renderCategoryNavs();
        renderCatalog();
        renderCart();
      }
    } catch {
      /* Local static preview — ignore silently */
    }
  }

  /* --------------------------------------------------------------------------
     Vibe FX: Two-Car Drift Reveal + Tire Scroll Bar / Petal Reveal + Blossom Bar
  -------------------------------------------------------------------------- */
  let vibeFxTimer = null;

  const TIRE_SVG = `
    <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="#141820" stroke="#00d4ff" stroke-width="2"/>
      <circle cx="24" cy="24" r="18" fill="none" stroke="#2f384a" stroke-width="3" stroke-dasharray="5 3"/>
      <circle cx="24" cy="24" r="13.5" fill="#232a38" stroke="#64748b" stroke-width="1.2"/>
      <path d="M24 11L26.5 21H21.5Z M36 20L27 25.5L25.5 20.5Z M31.5 34.5L24.5 26.5L28.5 24Z M16.5 34.5L19.5 24L23.5 26.5Z M12 20L22.5 20.5L21 25.5Z" fill="#dbeafe"/>
      <circle cx="24" cy="24" r="4.2" fill="#f97316" stroke="#0f172a" stroke-width="1.2"/>
      <circle cx="24" cy="24" r="1.5" fill="#f8fafc"/>
    </svg>`;

  const BLOSSOM_SVG = `
    <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">
      <defs>
        <radialGradient id="petalGrad" cx="50%" cy="35%" r="65%">
          <stop offset="0%" stop-color="#fff0f6"/>
          <stop offset="60%" stop-color="#ff8fb8"/>
          <stop offset="100%" stop-color="#ec4899"/>
        </radialGradient>
      </defs>
      <g>
        <ellipse cx="24" cy="12" rx="6.2" ry="10.2" fill="url(#petalGrad)"/>
        <ellipse cx="24" cy="12" rx="6.2" ry="10.2" fill="url(#petalGrad)" transform="rotate(72 24 24)"/>
        <ellipse cx="24" cy="12" rx="6.2" ry="10.2" fill="url(#petalGrad)" transform="rotate(144 24 24)"/>
        <ellipse cx="24" cy="12" rx="6.2" ry="10.2" fill="url(#petalGrad)" transform="rotate(216 24 24)"/>
        <ellipse cx="24" cy="12" rx="6.2" ry="10.2" fill="url(#petalGrad)" transform="rotate(288 24 24)"/>
      </g>
      <circle cx="24" cy="24" r="4.6" fill="#fde68a" stroke="#f59e0b" stroke-width="1"/>
      <circle cx="24" cy="24" r="1.8" fill="#ffffff"/>
    </svg>`;

  function buildDriftCarSvg(accentHex, beamHex) {
    return `
      <svg viewBox="0 0 180 86" class="drift-car-svg" aria-hidden="true">
        <defs>
          <linearGradient id="beam-${accentHex.slice(1)}" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="${beamHex}" stop-opacity="0.72"/>
            <stop offset="100%" stop-color="${beamHex}" stop-opacity="0"/>
          </linearGradient>
        </defs>
        <!-- Headlight beams -->
        <polygon points="154,18 180,6 180,34 154,28" fill="url(#beam-${accentHex.slice(1)})"/>
        <polygon points="154,58 180,52 180,80 154,68" fill="url(#beam-${accentHex.slice(1)})"/>
        <!-- Rear brake glow -->
        <rect x="8" y="20" width="9" height="14" rx="3" fill="#ff2d55" opacity="0.9"/>
        <rect x="8" y="52" width="9" height="14" rx="3" fill="#ff2d55" opacity="0.9"/>
        <!-- Wheels -->
        <rect x="28" y="9" width="28" height="11" rx="4" fill="#090c12" stroke="#475569" stroke-width="1.2"/>
        <rect x="28" y="66" width="28" height="11" rx="4" fill="#090c12" stroke="#475569" stroke-width="1.2"/>
        <rect x="112" y="9" width="28" height="11" rx="4" fill="#090c12" stroke="#475569" stroke-width="1.2"/>
        <rect x="112" y="66" width="28" height="11" rx="4" fill="#090c12" stroke="#475569" stroke-width="1.2"/>
        <!-- Body chassis -->
        <path d="M16 24 C16 17 24 14 38 14 L128 14 C146 14 156 22 158 34 L158 52 C156 64 146 72 128 72 L38 72 C24 72 16 69 16 62 Z" fill="${accentHex}" stroke="#f8fafc" stroke-opacity="0.35" stroke-width="1.5"/>
        <!-- Racing center stripe -->
        <rect x="22" y="40" width="132" height="6" rx="2" fill="#0b0d12" opacity="0.5"/>
        <!-- Windshield & rear glass -->
        <path d="M98 20 L122 23 C126 30 126 56 122 63 L98 66 Z" fill="#0f172a" stroke="#e2e8f0" stroke-opacity="0.4"/>
        <path d="M54 21 L40 24 L40 62 L54 65 Z" fill="#0f172a" stroke="#e2e8f0" stroke-opacity="0.28"/>
        <!-- Roof -->
        <rect x="56" y="23" width="40" height="40" rx="8" fill="#111827" opacity="0.72"/>
        <!-- Spoiler -->
        <rect x="13" y="16" width="7" height="54" rx="2.5" fill="#0b0d12" stroke="${beamHex}" stroke-width="1.2"/>
      </svg>`;
  }

  const BTS_SIDE_SVG = `
    <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">
      <defs>
        <linearGradient id="btsSideGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#c084fc"/>
          <stop offset="55%" stop-color="#9333ea"/>
          <stop offset="100%" stop-color="#6b21a8"/>
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="22" fill="#1b0f2e" stroke="#c084fc" stroke-width="2"/>
      <path d="M12 12 L22.2 16.2 L22.2 33.8 L12 36.6 Z" fill="url(#btsSideGrad)"/>
      <path d="M36 12 L25.8 16.2 L25.8 33.8 L36 36.6 Z" fill="url(#btsSideGrad)"/>
      <circle cx="24" cy="24" r="2.2" fill="#f5d0fe"/>
    </svg>`;

  const DEAL_SIDE_SVG = `
    <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="#1f100b" stroke="#fb923c" stroke-width="2"/>
      <path d="M24 9 C26 15 32 19 34 26 C35 32 30.5 38 24 38 C17.5 38 13 32 14 26 C15 21 18.5 17 20.8 14.5 C20.4 17.5 21.6 19.6 22.8 20.4 C22 15.8 22.8 12.2 24 9 Z" fill="#f97316"/>
      <path d="M24 22 C26 24.8 28.5 26.8 28.5 30.4 C28.5 33.2 26.6 35.5 24 35.5 C21.4 35.5 19.5 33.2 19.5 30.4 C19.5 27.6 21.8 24.8 24 22 Z" fill="#fef08a"/>
    </svg>`;

  const GAMER_SIDE_SVG = `
    <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="#0d1021" stroke="#22d3ee" stroke-width="2"/>
      <polygon points="24,10 38,24 24,38 10,24" fill="#1e1b4b" stroke="#e879f9" stroke-width="2"/>
      <path d="M24 16 V32 M16 24 H32" stroke="#22d3ee" stroke-width="3.2" stroke-linecap="round"/>
      <circle cx="24" cy="24" r="3" fill="#f0abfc"/>
    </svg>`;

  const TECH_SIDE_SVG = `
    <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="#0b1520" stroke="#38bdf8" stroke-width="2"/>
      <polygon points="24,10 36,17 36,31 24,38 12,31 12,17" fill="none" stroke="#38bdf8" stroke-width="2.4"/>
      <circle cx="24" cy="24" r="5" fill="#7dd3fc"/>
    </svg>`;

  const DECOR_SIDE_SVG = `
    <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="#1e1610" stroke="#fbbf24" stroke-width="2"/>
      <circle cx="24" cy="24" r="7.5" fill="#fbbf24"/>
      <path d="M24 10 V14 M24 34 V38 M10 24 H14 M34 24 H38 M14 14 L17 17 M31 31 L34 34 M34 14 L31 17 M17 31 L14 34" stroke="#fde68a" stroke-width="2.2" stroke-linecap="round"/>
    </svg>`;

  const TOYS_SIDE_SVG = `
    <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="#121826" stroke="#34d399" stroke-width="2"/>
      <polygon points="24,11 36,18 24,25 12,18" fill="#6ee7b7"/>
      <polygon points="12,18 24,25 24,37 12,30" fill="#10b981"/>
      <polygon points="36,18 24,25 24,37 36,30" fill="#059669"/>
    </svg>`;

  const ORG_SIDE_SVG = `
    <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="#101a18" stroke="#2dd4bf" stroke-width="2"/>
      <polygon points="24,11 35,17.5 35,30.5 24,37 13,30.5 13,17.5" fill="#14b8a6" fill-opacity="0.28" stroke="#5eead4" stroke-width="2"/>
      <polygon points="24,17 30,20.5 30,27.5 24,31 18,27.5 18,20.5" fill="#2dd4bf"/>
    </svg>`;

  const GIFTS_SIDE_SVG = `
    <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="#1e1318" stroke="#fb7185" stroke-width="2"/>
      <polygon points="24,10 27.8,19.4 38,20.2 30.2,26.8 32.6,36.8 24,31.4 15.4,36.8 17.8,26.8 10,20.2 20.2,19.4" fill="#fbbf24"/>
    </svg>`;

  const MOUNTS_SIDE_SVG = `
    <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="#16181d" stroke="#f97316" stroke-width="2"/>
      <path d="M21 9H27L28 14L32.5 16L37 13L40 18L36 22L36 26L40 30L37 35L32.5 32L28 34L27 39H21L20 34L15.5 32L11 35L8 30L12 26V22L8 18L11 13L15.5 16L20 14Z" fill="#94a3b8"/>
      <circle cx="24" cy="24" r="6" fill="#16181d" stroke="#f97316" stroke-width="2.5"/>
    </svg>`;

  const PRISM_SIDE_SVG = `
    <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">
      <defs>
        <linearGradient id="prismSideGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#f472b6"/>
          <stop offset="50%" stop-color="#a855f7"/>
          <stop offset="100%" stop-color="#38bdf8"/>
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="22" fill="#131420" stroke="url(#prismSideGrad)" stroke-width="2"/>
      <polygon points="24,11 35,24 24,37 13,24" fill="url(#prismSideGrad)"/>
    </svg>`;

  const SIDE_ICON_MAP = {
    boys: TIRE_SVG,
    girlies: BLOSSOM_SVG,
    bts: BTS_SIDE_SVG,
    deals: DEAL_SIDE_SVG,
    gamer: GAMER_SIDE_SVG,
    tech: TECH_SIDE_SVG,
    decor: DECOR_SIDE_SVG,
    toys: TOYS_SIDE_SVG,
    organizers: ORG_SIDE_SVG,
    gifts: GIFTS_SIDE_SVG,
    mounts: MOUNTS_SIDE_SVG,
    "default-fx": PRISM_SIDE_SVG,
  };

  function getCategoryVibeMode(cat) {
    if (!cat || cat === "All") return "";
    if (cat === "Boyz' Picks") return "boys";
    if (cat === "Girls' Pick") return "girlies";
    const meta = CAT_META[cat] || {};
    if (meta.theme === "bts" || /\bbts\b|bangtan|borahae/i.test(cat)) return "bts";
    if (meta.isDeal || /deal|sale|hot|flash|offer/i.test(cat)) return "deals";
    if (/gamer|game|gaming|rgb|esport|play/i.test(cat)) return "gamer";
    if (/desk|tech|gadget|stand|cable/i.test(cat)) return "tech";
    if (/decor|home|lamp|planter|vase|art/i.test(cat)) return "decor";
    if (/mini|toy|dragon|flexi|figure|collect/i.test(cat)) return "toys";
    if (/organ|wall|grid|holder|storage/i.test(cat)) return "organizers";
    if (/keychain|gift|custom|litho|name|photo/i.test(cat)) return "gifts";
    if (/spare|mount|part|bracket|camera|bike/i.test(cat)) return "mounts";
    return "default-fx";
  }

  function buildBurstParticles(count, cls, symbol = "", colors = null) {
    return Array.from({ length: count }, (_, i) => {
      const side = i % 2 === 0 ? -1 : 1;
      const tx = side * (120 + ((i * 43) % 360));
      const ty = -200 + ((i * 67) % 400);
      const rot = side * (90 + ((i * 39) % 260));
      const size = 12 + (i % 5) * 4;
      const delay = ((i % 7) * 0.045).toFixed(3);
      const colStyle = colors ? `color:${colors[i % colors.length]};background:${colors[i % colors.length]};` : "";
      if (symbol) {
        return `<span class="${cls}" style="--tx:${tx}px;--ty:${ty}px;--rot:${rot}deg;--size:${size + 6}px;${colors ? `color:${colors[i % colors.length]};` : ""}animation-delay:${delay}s">${symbol}</span>`;
      }
      return `<span class="${cls}" style="--tx:${tx}px;--ty:${ty}px;--rot:${rot}deg;--size:${size}px;${colStyle}animation-delay:${delay}s"></span>`;
    }).join("");
  }

  function playVibeTransition(mode, catLabel = "") {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const overlay = document.getElementById("vibeFxOverlay");
    if (!overlay) return;

    if (vibeFxTimer) clearTimeout(vibeFxTimer);
    overlay.className = `vibe-fx-overlay mode-${mode}`;
    overlay.hidden = false;

    const label = esc((catLabel || mode).toUpperCase());

    if (mode === "boys") {
      const smokePuffs = Array.from({ length: 14 }, (_, i) => {
        const side = i % 2 === 0 ? "left" : "right";
        const y = 32 + (i % 7) * 6;
        const delay = (i % 7) * 0.06;
        return `<span class="smoke-puff smoke-${side}" style="top:${y}%;animation-delay:${delay}s"></span>`;
      }).join("");

      overlay.innerHTML = `
        <div class="vfx-curtain vfx-curtain-left boys"></div>
        <div class="vfx-curtain vfx-curtain-right boys"></div>
        <div class="vfx-skid vfx-skid-top"></div>
        <div class="vfx-skid vfx-skid-bot"></div>
        ${smokePuffs}
        <div class="drift-car drift-car-left">${buildDriftCarSvg("#0ea5e9", "#7eeeff")}</div>
        <div class="drift-car drift-car-right">${buildDriftCarSvg("#f97316", "#fde68a")}</div>
        <div class="vfx-badge boys">BOYZ' PICKS</div>
      `;
    } else if (mode === "girlies") {
      const petals = Array.from({ length: 22 }, (_, i) => {
        const side = i % 2 === 0 ? -1 : 1;
        const tx = side * (160 + (i * 37) % 380);
        const ty = -180 + ((i * 61) % 360);
        const rot = side * (120 + (i * 41) % 280);
        const size = 11 + (i % 5) * 4;
        const delay = (i % 8) * 0.045;
        if (i % 4 === 0) {
          return `<span class="vfx-sparkle" style="--tx:${tx}px;--ty:${ty}px;--size:${size + 6}px;animation-delay:${delay}s">✦</span>`;
        }
        return `<span class="vfx-petal" style="--tx:${tx}px;--ty:${ty}px;--rot:${rot}deg;--size:${size}px;animation-delay:${delay}s"></span>`;
      }).join("");

      overlay.innerHTML = `
        <div class="vfx-curtain vfx-curtain-left girlies"></div>
        <div class="vfx-curtain vfx-curtain-right girlies"></div>
        <div class="vfx-ribbon vfx-ribbon-left"></div>
        <div class="vfx-ribbon vfx-ribbon-right"></div>
        <div class="vfx-bloom-center">${petals}</div>
        <div class="vfx-badge girlies">GIRLS' PICK</div>
      `;
    } else if (mode === "bts") {
      // Iconic BTS split-shield doors inspired by the user's uploaded BTS logo!
      const heartsAndSparks = Array.from({ length: 24 }, (_, i) => {
        const side = i % 2 === 0 ? -1 : 1;
        const tx = side * (110 + ((i * 41) % 360));
        const ty = -210 + ((i * 59) % 410);
        const size = 16 + (i % 4) * 6;
        const delay = ((i % 7) * 0.05).toFixed(3);
        const isHeart = i % 2 === 0;
        const ch = isHeart ? "💜" : "✦";
        const cls = isHeart ? "vfx-bts-heart" : "vfx-bts-spark";
        return `<span class="${cls}" style="--tx:${tx}px;--ty:${ty}px;--size:${size}px;animation-delay:${delay}s">${ch}</span>`;
      }).join("");

      overlay.innerHTML = `
        <div class="vfx-curtain vfx-curtain-left bts"></div>
        <div class="vfx-curtain vfx-curtain-right bts"></div>
        <div class="bts-shield-stage">
          <div class="bts-shield-door bts-door-left"></div>
          <div class="bts-shield-door bts-door-right"></div>
          <div class="bts-center-emblem">
            <div class="bts-logo-frame">
              <img src="assets/bts-logo.jpg" alt="BTS Borahae Logo" />
            </div>
            <span class="bts-emblem-label">BTS &bull; BORAHAE 💜</span>
          </div>
        </div>
        <div class="vfx-bloom-center">${heartsAndSparks}</div>
      `;
    } else if (mode === "deals") {
      const embers = Array.from({ length: 24 }, (_, i) => {
        const left = 4 + ((i * 4) % 92);
        const delay = ((i % 8) * 0.06).toFixed(2);
        return `<span class="vfx-fire-ember" style="left:${left}%;animation-delay:${delay}s"></span>`;
      }).join("");
      overlay.innerHTML = `
        <div class="vfx-curtain vfx-curtain-left deals"></div>
        <div class="vfx-curtain vfx-curtain-right deals"></div>
        <div class="vfx-fire-wave"></div>
        ${embers}
        <div class="vfx-badge deals">${flameSvg("lg")} <span>${label}</span></div>
      `;
    } else if (mode === "gamer") {
      const sparks = buildBurstParticles(18, "vfx-gamer-spark", "◆", ["#22d3ee", "#e879f9", "#a3e635"]);
      overlay.innerHTML = `
        <div class="vfx-curtain vfx-curtain-left gamer"></div>
        <div class="vfx-curtain vfx-curtain-right gamer"></div>
        <div class="vfx-scanlines"></div>
        <div class="vfx-reticle"></div>
        <div class="vfx-bloom-center">${sparks}</div>
        <div class="vfx-badge gamer">🎮 ${label}</div>
      `;
    } else if (mode === "tech") {
      overlay.innerHTML = `
        <div class="vfx-curtain vfx-curtain-left tech"></div>
        <div class="vfx-curtain vfx-curtain-right tech"></div>
        <div class="vfx-blueprint-grid"></div>
        <div class="vfx-laser-line"></div>
        <div class="vfx-badge tech">⚡ ${label}</div>
      `;
    } else if (mode === "decor") {
      const rays = buildBurstParticles(14, "vfx-sparkle", "✦", ["#fde68a", "#fbbf24"]);
      overlay.innerHTML = `
        <div class="vfx-curtain vfx-curtain-left decor"></div>
        <div class="vfx-curtain vfx-curtain-right decor"></div>
        <div class="vfx-sun-arch"></div>
        <div class="vfx-bloom-center">${rays}</div>
        <div class="vfx-badge decor">✨ ${label}</div>
      `;
    } else if (mode === "toys") {
      const shards = buildBurstParticles(20, "vfx-toy-shard", "", ["#34d399", "#fbbf24", "#fb7185", "#38bdf8", "#a78bfa"]);
      overlay.innerHTML = `
        <div class="vfx-curtain vfx-curtain-left toys"></div>
        <div class="vfx-curtain vfx-curtain-right toys"></div>
        <div class="vfx-bloom-center">${shards}</div>
        <div class="vfx-badge toys">🐉 ${label}</div>
      `;
    } else if (mode === "organizers") {
      overlay.innerHTML = `
        <div class="vfx-curtain vfx-curtain-left organizers"></div>
        <div class="vfx-curtain vfx-curtain-right organizers"></div>
        <div class="vfx-hex-mesh"></div>
        <div class="vfx-badge organizers">⬡ ${label}</div>
      `;
    } else if (mode === "gifts") {
      const stars = buildBurstParticles(18, "vfx-sparkle", "✦", ["#fde68a", "#fda4af", "#fff"]);
      overlay.innerHTML = `
        <div class="vfx-curtain vfx-curtain-left gifts"></div>
        <div class="vfx-curtain vfx-curtain-right gifts"></div>
        <div class="vfx-ribbon vfx-ribbon-left gold"></div>
        <div class="vfx-ribbon vfx-ribbon-right gold"></div>
        <div class="vfx-bloom-center">${stars}</div>
        <div class="vfx-badge gifts">🎁 ${label}</div>
      `;
    } else if (mode === "mounts") {
      overlay.innerHTML = `
        <div class="vfx-curtain vfx-curtain-left mounts"></div>
        <div class="vfx-curtain vfx-curtain-right mounts"></div>
        <div class="vfx-mech-ring"></div>
        <div class="vfx-badge mounts">⚙ ${label}</div>
      `;
    } else {
      const stars = buildBurstParticles(14, "vfx-sparkle", "✦", ["#38bdf8", "#a855f7", "#f472b6"]);
      overlay.innerHTML = `
        <div class="vfx-curtain vfx-curtain-left default-fx"></div>
        <div class="vfx-curtain vfx-curtain-right default-fx"></div>
        <div class="vfx-laser-line prism"></div>
        <div class="vfx-bloom-center">${stars}</div>
        <div class="vfx-badge default-fx">${label}</div>
      `;
    }

    // Trigger reflow to guarantee replay on consecutive clicks
    void overlay.offsetWidth;
    overlay.classList.add("is-playing");

    const dur = mode === "bts" ? 1850 : 1550;
    vibeFxTimer = setTimeout(() => {
      overlay.classList.remove("is-playing");
      overlay.hidden = true;
      overlay.innerHTML = "";
    }, dur);
  }

  function applyVibeMode(cat, triggerFx = false) {
    const mode = getCategoryVibeMode(cat);
    const sideProg = document.getElementById("vibeSideProgress");
    const iconEl = document.getElementById("vspIcon");

    if (mode) {
      document.body.setAttribute("data-vibe", mode);
      if (sideProg && iconEl) {
        sideProg.hidden = false;
        sideProg.className = `vibe-side-progress mode-${mode}`;
        iconEl.innerHTML = SIDE_ICON_MAP[mode] || PRISM_SIDE_SVG;
      }
      if (triggerFx) playVibeTransition(mode, cat);
    } else {
      document.body.removeAttribute("data-vibe");
      if (sideProg) sideProg.hidden = true;
    }

    window.dispatchEvent(new Event("scroll"));
  }

  /* --------------------------------------------------------------------------
     Scroll-Reveal Animations, Filament Progress Bar & Rolling Tire / Blossom
  -------------------------------------------------------------------------- */
  function initScrollAnimations() {
    const bar = document.getElementById("scrollFilamentBar");
    const vspFill = document.getElementById("vspFill");
    const vspRunner = document.getElementById("vspRunner");
    const vspIcon = document.getElementById("vspIcon");
    const vspPct = document.getElementById("vspPct");

    let ticking = false;
    const updateProgress = () => {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const ratio = Math.min(1, Math.max(0, window.scrollY / maxScroll));
      const pct = ratio * 100;

      if (bar) bar.style.width = pct.toFixed(2) + "%";

      const mode = document.body.getAttribute("data-vibe");
      if (mode && vspFill && vspRunner && vspIcon) {
        vspFill.style.height = pct.toFixed(2) + "%";
        vspRunner.style.top = pct.toFixed(2) + "%";
        if (mode === "bts" || mode === "deals") {
          const sway = Math.sin(ratio * Math.PI * 6) * 10;
          const pulse = 1 + Math.sin(ratio * Math.PI * 8) * 0.08;
          vspIcon.style.transform = `rotate(${sway.toFixed(1)}deg) scale(${pulse.toFixed(2)})`;
        } else {
          const spinDeg = mode === "boys" ? ratio * 900 : mode === "tech" || mode === "mounts" ? ratio * 720 : ratio * 540;
          vspIcon.style.transform = `rotate(${spinDeg.toFixed(1)}deg)`;
        }
        if (vspPct) vspPct.textContent = `${Math.round(pct)}%`;
      }

      ticking = false;
    };
    window.addEventListener("scroll", () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(updateProgress);
      }
    }, { passive: true });
    updateProgress();

    const revealEls = document.querySelectorAll("[data-reveal]");
    if ("IntersectionObserver" in window && revealEls.length) {
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-revealed");
              io.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
      );
      revealEls.forEach((el) => io.observe(el));
    } else {
      revealEls.forEach((el) => el.classList.add("is-revealed"));
    }
  }

  /* --------------------------------------------------------------------------
     Init
  -------------------------------------------------------------------------- */
  applyStoreOverrides(loadJSON(STORAGE_ADMIN_OVERRIDE, null));
  hydrateConfigBindings();
  renderCategoryNavs();
  renderCatalog();
  renderCart();
  initCustomQuote();
  bindEvents();
  initScrollAnimations();
  syncCloudOverrides();
})();
