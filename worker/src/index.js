const VALID_MOODS = new Set(["smile", "cool", "computer", "cactus", "alien"]);
const HIT_RATE_WINDOW_SEC = 600; // 10 minutes
const HIT_RATE_MAX = 30;
const GUESTBOOK_RATE_WINDOW_SEC = 3600; // 1 hour
const GUESTBOOK_RATE_MAX = 5;
const MAX_RATE_WINDOW_SEC = Math.max(HIT_RATE_WINDOW_SEC, GUESTBOOK_RATE_WINDOW_SEC);
const MAX_GUESTBOOK_BODY_BYTES = 4096;
const RATE_LIMIT_PRUNE_PROBABILITY = 0.05;

function parseAllowedOrigins(env) {
  const raw =
    (env && env.ALLOWED_ORIGINS) ||
    "https://www.prestononeal.com,https://prestononeal.com,https://prestononeal.github.io";
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function isAllowedOrigin(origin, allowed, env) {
  if (!origin) return false;
  if (allowed.includes(origin)) return true;
  // Allow localhost / 127.0.0.1 for local development previews
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  // Allow Tailscale / LAN origins only when explicitly enabled in local dev
  if (env && env.ALLOW_PRIVATE_ORIGINS === "true") {
    return /^http:\/\/(100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/.test(
      origin
    );
  }
  return false;
}

function buildCorsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = parseAllowedOrigins(env);
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
  if (isAllowedOrigin(origin, allowed, env)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function jsonResponse(body, status, request, env) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...buildCorsHeaders(request, env),
    },
  });
}

async function hashIp(ip, salt) {
  const data = new TextEncoder().encode(`${salt || "prestononeal-salt"}:${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .slice(0, 12)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function getClientIp(request) {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

export async function pruneExpiredRateLimits(db, nowSec = Math.floor(Date.now() / 1000)) {
  const cutoff = nowSec - MAX_RATE_WINDOW_SEC;
  await db
    .prepare("DELETE FROM rate_limits WHERE window_start <= ?")
    .bind(cutoff)
    .run();
}

async function checkAndBumpRateLimit(db, key, windowSec, maxCount) {
  const nowSec = Math.floor(Date.now() / 1000);

  // Single atomic upsert avoids check-then-update races under concurrent bursts.
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, count, window_start)
       VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE
           WHEN ? - rate_limits.window_start >= ? THEN 1
           ELSE rate_limits.count + 1
         END,
         window_start = CASE
           WHEN ? - rate_limits.window_start >= ? THEN ?
           ELSE rate_limits.window_start
         END
       RETURNING count`
    )
    .bind(key, nowSec, nowSec, windowSec, nowSec, windowSec, nowSec)
    .first();

  // Opportunistically prune expired IP buckets so the table stays bounded.
  if (Math.random() < RATE_LIMIT_PRUNE_PROBABILITY) {
    await pruneExpiredRateLimits(db, nowSec);
  }

  return row ? Number(row.count) <= maxCount : true;
}

async function readJsonBodyWithLimit(request, maxBytes) {
  const contentLength = request.headers.get("Content-Length");
  if (contentLength !== null) {
    const declared = Number.parseInt(contentLength, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { ok: false, status: 413, error: "Request body is too large." };
    }
  }

  if (!request.body) {
    return { ok: false, status: 400, error: "Invalid JSON payload." };
  }

  const reader = request.body.getReader();
  const chunks = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413, error: "Request body is too large." };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const body = JSON.parse(new TextDecoder().decode(combined));
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return { ok: false, status: 400, error: "Invalid request body." };
    }
    return { ok: true, body };
  } catch (_err) {
    return { ok: false, status: 400, error: "Invalid JSON payload." };
  }
}

function normalizeWebsite(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return { ok: true, value: "" };
  if (trimmed.length > 200) {
    return { ok: false, error: "Website URL must be 200 characters or fewer." };
  }

  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const candidate = hasScheme ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, error: "Website must start with http:// or https://." };
    }
    return { ok: true, value: parsed.href };
  } catch (_err) {
    return { ok: false, error: "Please enter a valid website URL." };
  }
}

function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const bufA = enc.encode(a);
  const bufB = enc.encode(b);
  if (bufA.length !== bufB.length) return false;
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

async function handleGetHits(request, env) {
  const row = await env.DB.prepare(
    "SELECT value FROM counters WHERE name = 'site_hits'"
  ).first();
  return jsonResponse({ count: row ? Number(row.value) : 0 }, 200, request, env);
}

async function handlePostHits(request, env) {
  const ipHash = await hashIp(getClientIp(request), env.IP_HASH_SALT);
  const allowed = await checkAndBumpRateLimit(
    env.DB,
    `hits:${ipHash}`,
    HIT_RATE_WINDOW_SEC,
    HIT_RATE_MAX
  );

  if (!allowed) {
    // Gracefully return current count without incrementing when rate-limited.
    return handleGetHits(request, env);
  }

  await env.DB.prepare(
    "INSERT OR IGNORE INTO counters (name, value) VALUES ('site_hits', 0)"
  ).run();

  const row = await env.DB.prepare(
    "UPDATE counters SET value = value + 1 WHERE name = 'site_hits' RETURNING value"
  ).first();

  return jsonResponse({ count: row ? Number(row.value) : 1 }, 200, request, env);
}

async function handleGetGuestbook(request, env) {
  const url = new URL(request.url);
  const rawLimit = parseInt(url.searchParams.get("limit") || "20", 10);
  const rawOffset = parseInt(url.searchParams.get("offset") || "0", 10);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(rawLimit, 1), 50)
    : 20;
  const offset = Number.isFinite(rawOffset) ? Math.max(rawOffset, 0) : 0;

  const countRow = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM guestbook_entries"
  ).first();
  const total = countRow ? Number(countRow.total) : 0;

  const result = await env.DB.prepare(
    "SELECT id, name, location, website, mood, message, created_at FROM guestbook_entries ORDER BY id DESC LIMIT ? OFFSET ?"
  )
    .bind(limit, offset)
    .all();

  const entries = Array.isArray(result.results) ? result.results : [];
  return jsonResponse(
    {
      entries,
      total,
      hasMore: offset + entries.length < total,
    },
    200,
    request,
    env
  );
}

async function handlePostGuestbook(request, env) {
  const parsed = await readJsonBodyWithLimit(request, MAX_GUESTBOOK_BODY_BYTES);
  if (!parsed.ok) {
    return jsonResponse({ error: parsed.error }, parsed.status, request, env);
  }
  const { body } = parsed;

  // Silently accept honeypot-tripped bot submissions without saving them.
  if (typeof body.honeypot === "string" && body.honeypot.trim().length > 0) {
    return jsonResponse({ ok: true }, 201, request, env);
  }

  const name = String(body.name || "").trim();
  const location = String(body.location || "").trim();
  const message = String(body.message || "").trim();
  const moodRaw = String(body.mood || "smile").trim();
  const mood = VALID_MOODS.has(moodRaw) ? moodRaw : "smile";

  if (!name || name.length > 50) {
    return jsonResponse(
      { error: "Name is required and must be 50 characters or fewer." },
      400,
      request,
      env
    );
  }
  if (location.length > 50) {
    return jsonResponse(
      { error: "Location must be 50 characters or fewer." },
      400,
      request,
      env
    );
  }
  if (!message || message.length > 500) {
    return jsonResponse(
      { error: "Message is required and must be 500 characters or fewer." },
      400,
      request,
      env
    );
  }

  const websiteCheck = normalizeWebsite(body.website);
  if (!websiteCheck.ok) {
    return jsonResponse({ error: websiteCheck.error }, 400, request, env);
  }

  const ipHash = await hashIp(getClientIp(request), env.IP_HASH_SALT);
  const allowed = await checkAndBumpRateLimit(
    env.DB,
    `gb:${ipHash}`,
    GUESTBOOK_RATE_WINDOW_SEC,
    GUESTBOOK_RATE_MAX
  );

  if (!allowed) {
    return jsonResponse(
      { error: "Too many guestbook posts from your connection. Please try again later." },
      429,
      request,
      env
    );
  }

  const created = await env.DB.prepare(
    "INSERT INTO guestbook_entries (name, location, website, mood, message, ip_hash) VALUES (?, ?, ?, ?, ?, ?) RETURNING id, name, location, website, mood, message, created_at"
  )
    .bind(name, location, websiteCheck.value, mood, message, ipHash)
    .first();

  return jsonResponse({ ok: true, entry: created }, 201, request, env);
}

async function handleDeleteGuestbook(request, env, idStr) {
  const adminToken = env && env.ADMIN_TOKEN;
  if (!adminToken) {
    return jsonResponse({ error: "Admin moderation is not enabled." }, 403, request, env);
  }

  const auth = request.headers.get("Authorization") || "";
  const match = auth.match(/^Bearer\s+(.+)$/);
  if (!match || !timingSafeEqual(match[1], adminToken)) {
    return jsonResponse({ error: "Unauthorized." }, 401, request, env);
  }

  const id = Number.parseInt(idStr, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return jsonResponse({ error: "Invalid entry id." }, 400, request, env);
  }

  const res = await env.DB.prepare("DELETE FROM guestbook_entries WHERE id = ?")
    .bind(id)
    .run();

  return jsonResponse(
    { ok: true, deleted: (res && res.meta && res.meta.changes) || 0 },
    200,
    request,
    env
  );
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: buildCorsHeaders(request, env),
      });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    try {
      if (path === "/api/health" && request.method === "GET") {
        return jsonResponse({ ok: true }, 200, request, env);
      }

      if (path === "/api/hits" && request.method === "GET") {
        return await handleGetHits(request, env);
      }

      if (path === "/api/hits" && request.method === "POST") {
        return await handlePostHits(request, env);
      }

      if (path === "/api/guestbook" && request.method === "GET") {
        return await handleGetGuestbook(request, env);
      }

      if (path === "/api/guestbook" && request.method === "POST") {
        return await handlePostGuestbook(request, env);
      }

      const deleteMatch = path.match(/^\/api\/guestbook\/(\d+)$/);
      if (deleteMatch && request.method === "DELETE") {
        return await handleDeleteGuestbook(request, env, deleteMatch[1]);
      }

      return jsonResponse({ error: "Not found." }, 404, request, env);
    } catch (err) {
      console.error("Worker error:", err);
      return jsonResponse({ error: "Internal server error." }, 500, request, env);
    }
  },
};
