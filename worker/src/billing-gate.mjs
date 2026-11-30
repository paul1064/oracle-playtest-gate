// Hardened Edge Security & Dual-Rail Monetization Middleware (derived from oracle-edge).
// Rail 1 (Human SaaS): €19/mo Stripe Checkout subscription license token (`Authorization: Bearer ...` or `X-Playtest-License`).
// Rail 2 (Machine / Agent): HTTP 402 `x402` ($0.02 / 20,000 micro-USDC) or Stripe MPP (`X-Stripe-MPP-Receipt`) per audit.

export const MAX_AUDIT_BODY_BYTES = 64 * 1024;
export const AUDIT_PRICE_USD = "0.02";
export const AUDIT_PRICE_MICRO_USDC = 20_000;
export const HUMAN_PLAN_EUR_MONTHLY = 19;

export const BASE_SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Cross-Origin-Resource-Policy": "cross-origin",
};

export class SlidingWindowLimiter {
  #buckets = new Map();
  #maxEntries;

  constructor(maxEntries = 2048) {
    this.#maxEntries = maxEntries;
  }

  check(key, limit, windowMs, nowMs = Date.now()) {
    const existing = this.#buckets.get(key);
    if (!existing || nowMs >= existing.resetAtMs) {
      if (this.#buckets.size >= this.#maxEntries) {
        const oldestKey = this.#buckets.keys().next().value;
        if (oldestKey !== undefined) this.#buckets.delete(oldestKey);
      }
      this.#buckets.set(key, { count: 1, resetAtMs: nowMs + windowMs });
      return { allowed: true, remaining: Math.max(0, limit - 1), retryAfterSec: 0 };
    }
    if (existing.count >= limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000)),
      };
    }
    existing.count += 1;
    return { allowed: true, remaining: Math.max(0, limit - existing.count), retryAfterSec: 0 };
  }
}

export class PayloadTooLargeError extends Error {
  constructor(maxBytes) {
    super(`Payload exceeds maximum size of ${maxBytes} bytes.`);
    this.name = "PayloadTooLargeError";
  }
}

export async function hashClientIp(ip, saltDate) {
  const data = new TextEncoder().encode(`oracle-playtest-edge:${saltDate}:${ip}`);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < 8; i++) hex += bytes[i].toString(16).padStart(2, "0");
  return hex;
}

export async function constantTimeSecretMatch(presented, expected) {
  if (!presented || !expected || !String(presented).trim() || !String(expected).trim()) return false;
  const enc = new TextEncoder();
  const [aBuf, bBuf] = await Promise.all([
    globalThis.crypto.subtle.digest("SHA-256", enc.encode(String(presented).trim())),
    globalThis.crypto.subtle.digest("SHA-256", enc.encode(String(expected).trim())),
  ]);
  const a = new Uint8Array(aBuf);
  const b = new Uint8Array(bBuf);
  let diff = a.byteLength ^ b.byteLength;
  for (let i = 0; i < a.byteLength; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function signHmacHex(secret, message) {
  const enc = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await globalThis.crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Verifies a signed machine payment receipt (`<nonce>:<amountMicroUsdc>:<hmacHex>`) for x402 or Stripe MPP.
 */
export async function verifyMachineReceipt(receiptHeader, verifierSecret, minAmountMicro = AUDIT_PRICE_MICRO_USDC) {
  if (!receiptHeader || !verifierSecret) return { valid: false, reason: "missing_receipt_or_secret" };
  const parts = String(receiptHeader).trim().split(":");
  if (parts.length !== 3) return { valid: false, reason: "malformed_receipt" };
  const [nonce, amountStr, providedHmac] = parts;
  const amount = Number(amountStr);
  if (!nonce || !Number.isFinite(amount) || amount < minAmountMicro) {
    return { valid: false, reason: "insufficient_amount" };
  }
  const expectedHmac = await signHmacHex(verifierSecret, `${nonce}:${amount}`);
  const matched = await constantTimeSecretMatch(providedHmac, expectedHmac);
  return matched ? { valid: true, nonce, amount } : { valid: false, reason: "invalid_signature" };
}

/**
 * Evaluates dual-rail access:
 * 1. Human €19/mo subscription Bearer / X-Playtest-License token
 * 2. x402 HTTP 402 header (`X-Payment`)
 * 3. Stripe Machine Payments Protocol (`X-Stripe-MPP-Receipt`)
 * Otherwise returns a standard HTTP 402 Payment Required challenge advertising both rails.
 */
export async function enforceDualRailBilling(request, env, resourcePath) {
  const licenseHeader =
    request.headers.get("X-Playtest-License") ||
    (request.headers.get("Authorization")?.toLowerCase().startsWith("bearer ")
      ? request.headers.get("Authorization").slice(7).trim()
      : null);

  if (licenseHeader && env.PLAYTEST_SUBSCRIPTION_SECRET) {
    if (await constantTimeSecretMatch(licenseHeader, env.PLAYTEST_SUBSCRIPTION_SECRET)) {
      return { authorized: true, rail: "stripe-subscription-eur19" };
    }
  }

  const x402Header = request.headers.get("X-Payment");
  if (x402Header && env.X402_VERIFIER_SECRET) {
    const check = await verifyMachineReceipt(x402Header, env.X402_VERIFIER_SECRET);
    if (check.valid) return { authorized: true, rail: "x402-usdc", nonce: check.nonce };
  }

  const mppHeader = request.headers.get("X-Stripe-MPP-Receipt");
  if (mppHeader && env.STRIPE_MPP_VERIFIER_SECRET) {
    const check = await verifyMachineReceipt(mppHeader, env.STRIPE_MPP_VERIFIER_SECRET);
    if (check.valid) return { authorized: true, rail: "stripe-mpp", nonce: check.nonce };
  }

  const challenge = {
    error: "Payment Required",
    status: 402,
    resource: resourcePath,
    rails: {
      humanSubscription: {
        priceEurMonthly: HUMAN_PLAN_EUR_MONTHLY,
        checkoutEndpoint: "/api/billing/checkout",
        header: "Authorization: Bearer <license_token>",
      },
      x402: {
        version: "1.0",
        network: env.X402_NETWORK || "base-mainnet",
        asset: "USDC",
        priceUsd: AUDIT_PRICE_USD,
        maxAmountRequired: String(AUDIT_PRICE_MICRO_USDC),
        payTo: env.X402_RECEIVER_ADDRESS || "0x0000000000000000000000000000000000000000",
        header: "X-Payment",
      },
      stripeMpp: {
        protocol: "stripe-mpp-v1",
        priceUsd: AUDIT_PRICE_USD,
        amountCents: 2,
        currency: "usd",
        header: "X-Stripe-MPP-Receipt",
      },
    },
  };

  return {
    authorized: false,
    challenge,
    headers: {
      "WWW-Authenticate": `x402 network="${challenge.rails.x402.network}", asset="USDC", amount="${AUDIT_PRICE_USD}", mpp="stripe-mpp-v1"`,
      "X-Payment-Required": JSON.stringify(challenge.rails.x402),
      "Cache-Control": "no-store",
    },
  };
}

export async function readBoundedJson(request, maxBytes = MAX_AUDIT_BODY_BYTES) {
  const cl = request.headers.get("Content-Length");
  if (cl !== null) {
    const parsed = Number(cl);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > maxBytes) {
      throw new PayloadTooLargeError(maxBytes);
    }
  }
  if (!request.body) throw new SyntaxError("Empty JSON body.");
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel("Payload too large");
          throw new PayloadTooLargeError(maxBytes);
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(merged));
}
