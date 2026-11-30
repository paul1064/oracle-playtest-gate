// Cloudflare Edge Gate for oracle-playtest-gate (zero LLM token cost, >95% gross margin).
// Serves /api/health, /api/billing/checkout (€19/mo Stripe Checkout), and dual-rail gated
// /api/v1/audit/{playtest,triad,calibrate} endpoints ($0.02/audit via x402 USDC or Stripe MPP).
import { auditHtmlSource } from "../../src/playtest-lint.mjs";
import { computeSovereignIntegral } from "../../src/si-algo.mjs";
import { evaluatePredictions } from "../../src/calibrate.mjs";
import {
  AUDIT_PRICE_USD,
  BASE_SECURITY_HEADERS,
  HUMAN_PLAN_EUR_MONTHLY,
  PayloadTooLargeError,
  SlidingWindowLimiter,
  enforceDualRailBilling,
  hashClientIp,
  readBoundedJson,
} from "./billing-gate.mjs";

const edgeLimiter = new SlidingWindowLimiter(2048);

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...BASE_SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    const corsHeaders = {
      "Access-Control-Allow-Origin": request.headers.get("Origin") || "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers":
        "Content-Type, Authorization, X-Playtest-License, X-Payment, X-Stripe-MPP-Receipt",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...BASE_SECURITY_HEADERS, ...corsHeaders } });
    }

    const clientIp = request.headers.get("CF-Connecting-IP") || "local";
    const ipHash = await hashClientIp(clientIp, new Date().toISOString().slice(0, 10));
    const rate = edgeLimiter.check(`req:${ipHash}`, 60, 60_000);
    if (!rate.allowed) {
      return jsonResponse({ error: "Rate limit exceeded." }, 429, {
        ...corsHeaders,
        "Retry-After": String(rate.retryAfterSec),
      });
    }

    if (url.pathname === "/api/health" && request.method === "GET") {
      return jsonResponse(
        {
          service: "oracle-playtest-gate-edge",
          version: "1.0.0",
          status: "ok",
          pricing: {
            humanMonthlyEur: HUMAN_PLAN_EUR_MONTHLY,
            machineAuditUsd: AUDIT_PRICE_USD,
            protocols: ["stripe-checkout", "x402", "stripe-mpp"],
          },
        },
        200,
        corsHeaders
      );
    }

    if (url.pathname === "/api/billing/checkout" && request.method === "POST") {
      if (!env.STRIPE_SECRET_KEY || !env.STRIPE_PRICE_ID_EUR19) {
        return jsonResponse(
          {
            ok: false,
            mode: "setup_required",
            planEurMonthly: HUMAN_PLAN_EUR_MONTHLY,
            message: "Configure STRIPE_SECRET_KEY and STRIPE_PRICE_ID_EUR19 in Worker secrets, or grab the Pro Pack at https://nobis23.gumroad.com.",
          },
          503,
          corsHeaders
        );
      }
      const form = new URLSearchParams({
        mode: "subscription",
        "line_items[0][price]": env.STRIPE_PRICE_ID_EUR19,
        "line_items[0][quantity]": "1",
        success_url: env.STRIPE_CHECKOUT_SUCCESS_URL || `${url.origin}/billing/success`,
        cancel_url: env.STRIPE_CHECKOUT_CANCEL_URL || `${url.origin}/billing/cancel`,
      });
      const stripeRes = await fetch("https://api.stripe.com/v1/checkout/sessions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
      });
      const session = await stripeRes.json();
      return jsonResponse(
        { ok: stripeRes.ok, checkoutUrl: session.url || null, sessionId: session.id || null },
        stripeRes.ok ? 200 : 502,
        corsHeaders
      );
    }

    if (url.pathname.startsWith("/api/v1/audit/")) {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Method not allowed. Use POST." }, 405, corsHeaders);
      }
      const gate = await enforceDualRailBilling(request, env, url.pathname);
      if (!gate.authorized) {
        return jsonResponse(gate.challenge, 402, { ...corsHeaders, ...gate.headers });
      }

      try {
        const body = await readBoundedJson(request);
        if (url.pathname === "/api/v1/audit/playtest") {
          const findings = auditHtmlSource(String(body.html || ""), String(body.fileName || "index.html"));
          return jsonResponse(
            {
              ok: true,
              rail: gate.rail,
              passed: !findings.some((f) => f.severity === "HOCH"),
              findings,
            },
            200,
            corsHeaders
          );
        }

        if (url.pathname === "/api/v1/audit/triad") {
          const result = computeSovereignIntegral({
            session: body.session || {},
            history: Array.isArray(body.history) ? body.history : [],
            loopMode: body.loopMode || "on",
            minSettled: Number(body.minSettled) || 10,
          });
          return jsonResponse({ ok: true, rail: gate.rail, ...result }, 200, corsHeaders);
        }

        if (url.pathname === "/api/v1/audit/calibrate") {
          const result = evaluatePredictions(Array.isArray(body.records) ? body.records : [], {
            minSettled: Number(body.minSettled) || 10,
          });
          return jsonResponse({ ok: true, rail: gate.rail, ...result }, 200, corsHeaders);
        }

        return jsonResponse({ error: "Unknown audit endpoint." }, 404, corsHeaders);
      } catch (err) {
        if (err instanceof PayloadTooLargeError) {
          return jsonResponse({ error: err.message }, 413, corsHeaders);
        }
        return jsonResponse({ error: err instanceof Error ? err.message : "Bad JSON payload" }, 400, corsHeaders);
      }
    }

    return jsonResponse({ error: "Not found" }, 404, corsHeaders);
  },
};
