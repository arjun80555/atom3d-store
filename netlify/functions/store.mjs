/**
 * Free Netlify Blobs API for Live Admin Updates & Private Order Inbox
 *
 * Setup (100% Free on Netlify Starter Tier):
 * 1. Deploy this folder to Netlify (via GitHub or CLI).
 * 2. In Netlify Dashboard -> Site configuration -> Environment variables,
 *    add:  ADMIN_PASSWORD = your-strong-secret-password
 *    (Scope: Functions)
 * 3. Redeploy once.
 *
 * GET  /api/store                        -> Public store overrides (NO customer PII)
 * POST /api/store { action:"place-order" } -> Public customer order submission
 * POST /api/store (X-Admin-Password)     -> Admin-only verify / list-orders / save-order / publish
 */
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";

const STORE_NAME = "atom3d-store";
const STORE_KEY = "overrides-v1";
const ORDERS_KEY = "orders-v1";

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a ?? ""), "utf8");
  const bufB = Buffer.from(String(b ?? ""), "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function cleanStr(val, maxLen = 200) {
  return String(val ?? "").trim().slice(0, maxLen);
}

function cleanNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : fallback;
}

function safeHttpUrl(url) {
  const raw = cleanStr(url, 500);
  if (!raw) return "";
  return /^https?:\/\//i.test(raw) ? raw : "";
}

function sanitizeItems(items, { includeCustomText = true } = {}) {
  if (!Array.isArray(items)) return [];
  return items.slice(0, 50).map((i) => {
    const out = {
      name: cleanStr(i?.name, 160) || "3D Printed Item",
      qty: Math.max(1, Math.min(999, Math.round(cleanNum(i?.qty, 1)))),
      color: cleanStr(i?.color, 80),
      size: cleanStr(i?.size, 80),
      price: cleanNum(i?.price, 0),
    };
    if (includeCustomText && i?.customText) {
      out.customText = cleanStr(i.customText, 120);
    }
    return out;
  });
}

function buildPublicTracking(order) {
  return {
    id: cleanStr(order.id, 40).toUpperCase(),
    customerName: cleanStr(order.customerName, 100) || "Customer",
    city: cleanStr(order.city, 120),
    paymentMethod: order.paymentMethod === "cod" ? "cod" : "prepaid",
    total: cleanNum(order.total, 0),
    advanceAmount: cleanNum(order.advanceAmount, 0),
    balanceDue: cleanNum(order.balanceDue, 0),
    statusIndex: Math.max(0, Math.min(5, Math.round(cleanNum(order.statusIndex, 0)))),
    paymentVerified: Boolean(order.paymentVerified || Number(order.statusIndex) >= 1),
    courierName: cleanStr(order.courierName, 100),
    trackingNumber: cleanStr(order.trackingNumber, 100),
    trackingUrl: safeHttpUrl(order.trackingUrl),
    eta: cleanStr(order.eta, 140),
    items: sanitizeItems(order.items, { includeCustomText: false }),
  };
}

function sanitizeFullOrder(raw, { isAdmin = false } = {}) {
  const id = cleanStr(raw?.id, 40).toUpperCase();
  const addressLine1 = cleanStr(raw?.addressLine1, 240);
  const landmark = cleanStr(raw?.landmark, 180);
  const cityName = cleanStr(raw?.cityName, 100);
  const stateName = cleanStr(raw?.stateName, 100);
  const pincode = cleanStr(raw?.pincode, 12).replace(/\D/g, "").slice(0, 6);
  const city = cleanStr(
    raw?.city || [cityName, stateName].filter(Boolean).join(", "),
    140
  );
  const assembledAddress = [
    addressLine1,
    landmark ? `Landmark: ${landmark}` : "",
    [cityName, stateName].filter(Boolean).join(", "),
    pincode ? `PIN: ${pincode}` : "",
  ]
    .filter(Boolean)
    .join(", ");
  const address = cleanStr(raw?.address || assembledAddress, 500);
  const statusIndex = isAdmin
    ? Math.max(0, Math.min(5, Math.round(cleanNum(raw?.statusIndex, 0))))
    : 0;

  return {
    id,
    createdAt: cleanStr(raw?.createdAt, 60) || new Date().toISOString(),
    customerName: cleanStr(raw?.customerName, 120),
    phone: cleanStr(raw?.phone, 24),
    email: cleanStr(raw?.email, 160),
    addressLine1,
    landmark,
    cityName,
    stateName,
    pincode,
    city,
    address,
    paymentMethod: raw?.paymentMethod === "cod" ? "cod" : "prepaid",
    couponCode: cleanStr(raw?.couponCode, 40).toUpperCase(),
    subtotal: cleanNum(raw?.subtotal, 0),
    discount: cleanNum(raw?.discount, 0),
    shipping: cleanNum(raw?.shipping, 0),
    total: cleanNum(raw?.total, 0),
    advanceAmount: cleanNum(raw?.advanceAmount, 0),
    balanceDue: cleanNum(raw?.balanceDue, 0),
    utr: cleanStr(raw?.utr, 40),
    statusIndex,
    paymentVerified: isAdmin ? Boolean(raw?.paymentVerified || statusIndex >= 1) : false,
    courierName: isAdmin ? cleanStr(raw?.courierName, 100) : "",
    trackingNumber: isAdmin ? cleanStr(raw?.trackingNumber, 100) : "",
    trackingUrl: isAdmin ? safeHttpUrl(raw?.trackingUrl) : "",
    eta: isAdmin
      ? cleanStr(raw?.eta, 140)
      : "Pending payment verification — Dispatch within 24–72 hrs",
    items: sanitizeItems(raw?.items, { includeCustomText: true }),
  };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": status === 200 ? "public, max-age=15, must-revalidate" : "no-store",
    },
  });
}

function privateJsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

async function readOrdersMap(store) {
  const existing = await store.get(ORDERS_KEY, { type: "json" });
  return existing && typeof existing === "object" && !Array.isArray(existing) ? existing : {};
}

async function readOverrides(store) {
  const existing = await store.get(STORE_KEY, { type: "json" });
  return existing && typeof existing === "object" && !Array.isArray(existing) ? existing : {};
}

export default async (req) => {
  const method = req.method.toUpperCase();

  if (method === "GET") {
    try {
      const store = getStore(STORE_NAME);
      // STRICTLY public overrides only — private ORDERS_KEY is never returned here.
      const data = await store.get(STORE_KEY, { type: "json" });
      const configured = Boolean(Netlify.env.get("ADMIN_PASSWORD"));
      return jsonResponse({
        ok: true,
        cloudEnabled: configured,
        data: data || null,
      });
    } catch {
      return jsonResponse({ ok: false, cloudEnabled: false, data: null }, 200);
    }
  }

  if (method === "POST") {
    let payload;
    try {
      payload = await req.json();
    } catch {
      return privateJsonResponse({ ok: false, error: "Invalid JSON body." }, 400);
    }

    if (!payload || typeof payload !== "object") {
      return privateJsonResponse({ ok: false, error: "Invalid payload." }, 400);
    }

    const adminAction = (req.headers.get("x-admin-action") || "").toLowerCase();

    // Public customer checkout order submission (saves full PII into private ORDERS_KEY,
    // and only non-PII status fields into public overrides-v1.orderTracking).
    if (!adminAction && payload.action === "place-order") {
      const order = sanitizeFullOrder(payload.order, { isAdmin: false });
      if (!/^[A-Z0-9-]{4,32}$/.test(order.id)) {
        return privateJsonResponse({ ok: false, error: "Invalid Order ID." }, 400);
      }
      if (order.customerName.length < 2) {
        return privateJsonResponse({ ok: false, error: "Customer name is required." }, 400);
      }
      if (order.phone.replace(/\D/g, "").length < 10) {
        return privateJsonResponse({ ok: false, error: "Valid phone number is required." }, 400);
      }
      if (order.address.length < 6) {
        return privateJsonResponse({ ok: false, error: "Complete delivery address is required." }, 400);
      }
      if (order.utr.length < 6) {
        return privateJsonResponse({ ok: false, error: "UPI Reference Number is required." }, 400);
      }
      if (order.items.length === 0) {
        return privateJsonResponse({ ok: false, error: "Order must contain at least one item." }, 400);
      }

      try {
        const store = getStore(STORE_NAME);
        const ordersMap = await readOrdersMap(store);
        if (ordersMap[order.id]) {
          return privateJsonResponse({ ok: false, error: "Order ID already exists." }, 409);
        }
        ordersMap[order.id] = order;
        await store.setJSON(ORDERS_KEY, ordersMap);

        const overrides = await readOverrides(store);
        const nextTracking = {
          ...(overrides.orderTracking && typeof overrides.orderTracking === "object" ? overrides.orderTracking : {}),
          [order.id]: buildPublicTracking(order),
        };
        await store.setJSON(STORE_KEY, {
          ...overrides,
          updatedAt: overrides.updatedAt || new Date().toISOString(),
          orderTracking: nextTracking,
        });

        return privateJsonResponse({ ok: true, id: order.id, savedAt: order.createdAt });
      } catch {
        return privateJsonResponse({ ok: false, error: "Failed to save order." }, 500);
      }
    }

    // All remaining POST operations are strictly Admin-only.
    const adminPassword = Netlify.env.get("ADMIN_PASSWORD");
    if (!adminPassword) {
      return privateJsonResponse(
        {
          ok: false,
          error: "ADMIN_PASSWORD is not set in Netlify environment variables yet. Add it in Site Settings -> Environment variables, then redeploy.",
        },
        503
      );
    }

    const provided = req.headers.get("x-admin-password") || "";
    if (!safeEqual(provided, adminPassword)) {
      return privateJsonResponse({ ok: false, error: "Incorrect admin password." }, 401);
    }

    // Lightweight password verification for Admin Login lock screen
    if (adminAction === "verify") {
      return privateJsonResponse({ ok: true, verified: true });
    }

    // Admin-only: fetch full private customer orders (includes address, landmark, phone, email, UTR, items)
    if (adminAction === "list-orders") {
      try {
        const store = getStore(STORE_NAME);
        const ordersMap = await readOrdersMap(store);
        const orders = Object.values(ordersMap).sort((a, b) =>
          String(b?.createdAt || "").localeCompare(String(a?.createdAt || ""))
        );
        return privateJsonResponse({ ok: true, orders });
      } catch {
        return privateJsonResponse({ ok: false, error: "Failed to load orders from Netlify Blobs." }, 500);
      }
    }

    // Admin-only: create or update a single order (preserves existing customer PII when updating status/tracking)
    if (adminAction === "save-order") {
      const incoming = payload.order;
      const id = cleanStr(incoming?.id, 40).toUpperCase();
      if (!/^[A-Z0-9-]{4,32}$/.test(id)) {
        return privateJsonResponse({ ok: false, error: "Invalid Order ID." }, 400);
      }

      try {
        const store = getStore(STORE_NAME);
        const ordersMap = await readOrdersMap(store);
        const existing = ordersMap[id] && typeof ordersMap[id] === "object" ? ordersMap[id] : {};
        const merged = sanitizeFullOrder(
          {
            ...existing,
            ...incoming,
            id,
            // Preserve existing full items (with color/size/customText/price) unless incoming provides non-empty items
            items: Array.isArray(incoming?.items) && incoming.items.length > 0 ? incoming.items : existing.items,
            createdAt: existing.createdAt || incoming?.createdAt || new Date().toISOString(),
          },
          { isAdmin: true }
        );
        ordersMap[id] = merged;
        await store.setJSON(ORDERS_KEY, ordersMap);

        const overrides = await readOverrides(store);
        const nextTracking = {
          ...(overrides.orderTracking && typeof overrides.orderTracking === "object" ? overrides.orderTracking : {}),
          [id]: buildPublicTracking(merged),
        };
        await store.setJSON(STORE_KEY, {
          ...overrides,
          updatedAt: new Date().toISOString(),
          orderTracking: nextTracking,
        });

        return privateJsonResponse({ ok: true, order: merged, savedAt: new Date().toISOString() });
      } catch {
        return privateJsonResponse({ ok: false, error: "Failed to save order update." }, 500);
      }
    }

    // Default admin action: Publish Free (products, coupons, settings, public orderTracking)
    try {
      const store = getStore(STORE_NAME);
      const existingOverrides = await readOverrides(store);
      const existingTracking =
        existingOverrides.orderTracking && typeof existingOverrides.orderTracking === "object"
          ? existingOverrides.orderTracking
          : {};

      const mergedTracking = { ...existingTracking };
      if (payload.orderTracking && typeof payload.orderTracking === "object") {
        for (const [k, v] of Object.entries(payload.orderTracking)) {
          const id = cleanStr(k, 40).toUpperCase();
          if (id && v && typeof v === "object") {
            mergedTracking[id] = buildPublicTracking({ ...v, id });
          }
        }
      }

      const sanitized = {
        updatedAt: new Date().toISOString(),
        products: Array.isArray(payload.products) ? payload.products : existingOverrides.products,
        coupons: payload.coupons && typeof payload.coupons === "object" ? payload.coupons : existingOverrides.coupons,
        settings: payload.settings && typeof payload.settings === "object" ? payload.settings : existingOverrides.settings,
        categories: Array.isArray(payload.categories) ? payload.categories : existingOverrides.categories,
        categoryMeta: payload.categoryMeta && typeof payload.categoryMeta === "object" ? payload.categoryMeta : existingOverrides.categoryMeta,
        categoryOrder: payload.categoryOrder && typeof payload.categoryOrder === "object" ? payload.categoryOrder : existingOverrides.categoryOrder,
        // STRICTLY non-PII order tracking updates keyed by Order ID (no full address/landmark/phone/email/UTR exposed)
        orderTracking: mergedTracking,
      };

      await store.setJSON(STORE_KEY, sanitized);
      return privateJsonResponse({ ok: true, savedAt: sanitized.updatedAt });
    } catch {
      return privateJsonResponse({ ok: false, error: "Failed to save to Netlify Blobs." }, 500);
    }
  }

  return privateJsonResponse({ ok: false, error: "Method not allowed" }, 405);
};

export const config = {
  path: "/api/store",
};
