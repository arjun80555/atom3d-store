/**
 * Free Netlify Blobs API for Live Admin Updates
 *
 * Setup (100% Free on Netlify Starter Tier):
 * 1. Deploy this folder to Netlify (via GitHub or CLI).
 * 2. In Netlify Dashboard -> Site configuration -> Environment variables,
 *    add:  ADMIN_PASSWORD = your-strong-secret-password
 *    (Scope: Functions)
 * 3. Redeploy once.
 *
 * GET  /api/store  -> Public store overrides (products, coupons, settings)
 * POST /api/store  -> Admin-only save (requires X-Admin-Password header)
 */
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";

const STORE_NAME = "atom3d-store";
const STORE_KEY = "overrides-v1";

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a ?? ""), "utf8");
  const bufB = Buffer.from(String(b ?? ""), "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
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

export default async (req) => {
  const method = req.method.toUpperCase();

  if (method === "GET") {
    try {
      const store = getStore(STORE_NAME);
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
    const adminPassword = Netlify.env.get("ADMIN_PASSWORD");
    if (!adminPassword) {
      return jsonResponse(
        {
          ok: false,
          error: "ADMIN_PASSWORD is not set in Netlify environment variables yet. Add it in Site Settings -> Environment variables, then redeploy.",
        },
        503
      );
    }

    const provided = req.headers.get("x-admin-password") || "";
    if (!safeEqual(provided, adminPassword)) {
      return jsonResponse({ ok: false, error: "Incorrect admin password." }, 401);
    }

    // Lightweight password verification for Admin Login lock screen
    if ((req.headers.get("x-admin-action") || "").toLowerCase() === "verify") {
      return jsonResponse({ ok: true, verified: true });
    }

    let payload;
    try {
      payload = await req.json();
    } catch {
      return jsonResponse({ ok: false, error: "Invalid JSON body." }, 400);
    }

    if (!payload || typeof payload !== "object") {
      return jsonResponse({ ok: false, error: "Invalid payload." }, 400);
    }

    const sanitized = {
      updatedAt: new Date().toISOString(),
      products: Array.isArray(payload.products) ? payload.products : undefined,
      coupons: payload.coupons && typeof payload.coupons === "object" ? payload.coupons : undefined,
      settings: payload.settings && typeof payload.settings === "object" ? payload.settings : undefined,
      // Public non-PII order tracking updates keyed by Order ID (no full address/phone exposed)
      orderTracking: payload.orderTracking && typeof payload.orderTracking === "object" ? payload.orderTracking : undefined,
    };

    try {
      const store = getStore(STORE_NAME);
      await store.setJSON(STORE_KEY, sanitized);
      return jsonResponse({ ok: true, savedAt: sanitized.updatedAt });
    } catch (err) {
      return jsonResponse({ ok: false, error: "Failed to save to Netlify Blobs." }, 500);
    }
  }

  return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
};

export const config = {
  path: "/api/store",
};
