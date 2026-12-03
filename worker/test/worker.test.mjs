import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import worker, { pruneExpiredRateLimits } from "../src/index.js";
import { createSqliteD1Adapter } from "../dev-server.mjs";

function makeRequest(path, { method = "GET", body, origin = "https://www.prestononeal.com", ip = "203.0.113.10", auth } = {}) {
  const headers = new Headers({
    Origin: origin,
    "CF-Connecting-IP": ip,
  });
  if (body !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  if (auth) {
    headers.set("Authorization", auth);
  }
  return new Request(`https://api.prestononeal.com${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("prestononeal-api Cloudflare Worker", () => {
  let db;
  let env;

  beforeEach(() => {
    db = createSqliteD1Adapter(":memory:");
    env = {
      DB: db,
      ALLOWED_ORIGINS: "https://www.prestononeal.com,https://prestononeal.com",
      ADMIN_TOKEN: "secret-admin-token",
      IP_HASH_SALT: "test-salt",
    };
  });

  afterEach(() => {
    db.close();
  });

  it("responds to health check and CORS preflight", async () => {
    const healthRes = await worker.fetch(makeRequest("/api/health"), env);
    assert.equal(healthRes.status, 200);
    assert.equal(
      healthRes.headers.get("Access-Control-Allow-Origin"),
      "https://www.prestononeal.com"
    );
    assert.deepEqual(await healthRes.json(), { ok: true });

    const optRes = await worker.fetch(
      makeRequest("/api/hits", { method: "OPTIONS", origin: "http://127.0.0.1:8000" }),
      env
    );
    assert.equal(optRes.status, 204);
    assert.equal(optRes.headers.get("Access-Control-Allow-Origin"), "http://127.0.0.1:8000");

    const blockedRes = await worker.fetch(
      makeRequest("/api/health", { origin: "https://evil.example" }),
      env
    );
    assert.equal(blockedRes.headers.get("Access-Control-Allow-Origin"), null);
  });

  it("reads and atomically increments the hit counter", async () => {
    const res0 = await worker.fetch(makeRequest("/api/hits"), env);
    assert.deepEqual(await res0.json(), { count: 0 });

    const res1 = await worker.fetch(makeRequest("/api/hits", { method: "POST" }), env);
    assert.deepEqual(await res1.json(), { count: 1 });

    const res2 = await worker.fetch(makeRequest("/api/hits", { method: "POST" }), env);
    assert.deepEqual(await res2.json(), { count: 2 });

    const resGet = await worker.fetch(makeRequest("/api/hits"), env);
    assert.deepEqual(await resGet.json(), { count: 2 });
  });

  it("creates, lists, and paginates guestbook entries safely", async () => {
    const initial = await worker.fetch(makeRequest("/api/guestbook"), env);
    assert.deepEqual(await initial.json(), { entries: [], total: 0, hasMore: false });

    const post1 = await worker.fetch(
      makeRequest("/api/guestbook", {
        method: "POST",
        body: {
          name: "Alice",
          location: "Austin, TX",
          website: "example.com",
          mood: "cactus",
          message: "Cool 90s homepage!",
        },
      }),
      env
    );
    assert.equal(post1.status, 201);
    const created1 = await post1.json();
    assert.equal(created1.ok, true);
    assert.equal(created1.entry.website, "https://example.com/");
    assert.equal(created1.entry.mood, "cactus");
    assert.equal(created1.entry.ip_hash, undefined);

    const post2 = await worker.fetch(
      makeRequest("/api/guestbook", {
        method: "POST",
        body: {
          name: "Bob",
          mood: "invalid-mood",
          message: "Greetings from cyberspace <script>alert(1)</script>",
        },
      }),
      env
    );
    assert.equal(post2.status, 201);
    const created2 = await post2.json();
    assert.equal(created2.entry.mood, "smile");

    const page1 = await worker.fetch(makeRequest("/api/guestbook?limit=1&offset=0"), env);
    const data1 = await page1.json();
    assert.equal(data1.total, 2);
    assert.equal(data1.hasMore, true);
    assert.equal(data1.entries.length, 1);
    assert.equal(data1.entries[0].name, "Bob");

    const page2 = await worker.fetch(makeRequest("/api/guestbook?limit=1&offset=1"), env);
    const data2 = await page2.json();
    assert.equal(data2.hasMore, false);
    assert.equal(data2.entries[0].name, "Alice");
  });

  it("rejects unsafe URLs, validates fields, and silently drops honeypot spam", async () => {
    const badUrl = await worker.fetch(
      makeRequest("/api/guestbook", {
        method: "POST",
        body: {
          name: "Sneaky",
          website: "javascript:alert(1)",
          message: "Hello",
        },
      }),
      env
    );
    assert.equal(badUrl.status, 400);

    const missingMsg = await worker.fetch(
      makeRequest("/api/guestbook", {
        method: "POST",
        body: { name: "Nobody", message: "   " },
      }),
      env
    );
    assert.equal(missingMsg.status, 400);

    const spam = await worker.fetch(
      makeRequest("/api/guestbook", {
        method: "POST",
        body: {
          name: "SpamBot",
          message: "Buy cheap fax toner",
          honeypot: "555-0199",
        },
      }),
      env
    );
    assert.equal(spam.status, 201);

    const list = await worker.fetch(makeRequest("/api/guestbook"), env);
    assert.equal((await list.json()).total, 0);
  });

  it("rate limits excessive guestbook submissions per IP", async () => {
    for (let i = 0; i < 5; i++) {
      const res = await worker.fetch(
        makeRequest("/api/guestbook", {
          method: "POST",
          ip: "198.51.100.42",
          body: { name: `User ${i}`, message: `Hello #${i}` },
        }),
        env
      );
      assert.equal(res.status, 201);
    }

    const blocked = await worker.fetch(
      makeRequest("/api/guestbook", {
        method: "POST",
        ip: "198.51.100.42",
        body: { name: "User 6", message: "Too fast!" },
      }),
      env
    );
    assert.equal(blocked.status, 429);
  });

  it("supports admin deletion with Bearer token", async () => {
    const post = await worker.fetch(
      makeRequest("/api/guestbook", {
        method: "POST",
        body: { name: "Test", message: "Delete me" },
      }),
      env
    );
    const { entry } = await post.json();

    const unauth = await worker.fetch(
      makeRequest(`/api/guestbook/${entry.id}`, { method: "DELETE" }),
      env
    );
    assert.equal(unauth.status, 401);

    const ok = await worker.fetch(
      makeRequest(`/api/guestbook/${entry.id}`, {
        method: "DELETE",
        auth: "Bearer secret-admin-token",
      }),
      env
    );
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { ok: true, deleted: 1 });

    const list = await worker.fetch(makeRequest("/api/guestbook"), env);
    assert.equal((await list.json()).total, 0);
  });

  it("rejects oversized guestbook request bodies with 413", async () => {
    const huge = { name: "Big", message: "a".repeat(5000) };
    const oversized = await worker.fetch(
      makeRequest("/api/guestbook", {
        method: "POST",
        body: huge,
      }),
      env
    );
    assert.equal(oversized.status, 413);

    const declaredOversized = new Request("https://api.prestononeal.com/api/guestbook", {
      method: "POST",
      headers: {
        Origin: "https://www.prestononeal.com",
        "Content-Type": "application/json",
        "Content-Length": "999999",
        "CF-Connecting-IP": "203.0.113.55",
      },
      body: JSON.stringify({ name: "Test", message: "Hi" }),
    });
    const declaredRes = await worker.fetch(declaredOversized, env);
    assert.equal(declaredRes.status, 413);
  });

  it("resets expired rate-limit windows and prunes stale rows", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    await db
      .prepare("INSERT INTO rate_limits (key, count, window_start) VALUES (?, ?, ?)")
      .bind("gb:stale-key", 5, nowSec - 7200)
      .run();
    await db
      .prepare("INSERT INTO rate_limits (key, count, window_start) VALUES (?, ?, ?)")
      .bind("gb:active-key", 2, nowSec - 60)
      .run();

    await pruneExpiredRateLimits(db, nowSec);

    const stale = await db
      .prepare("SELECT key FROM rate_limits WHERE key = ?")
      .bind("gb:stale-key")
      .first();
    const active = await db
      .prepare("SELECT key FROM rate_limits WHERE key = ?")
      .bind("gb:active-key")
      .first();

    assert.equal(stale, null);
    assert.deepEqual(active, { key: "gb:active-key" });

    // Also verify an expired rate-limit bucket resets atomically on the next POST.
    for (let i = 0; i < 5; i++) {
      const r = await worker.fetch(
        makeRequest("/api/guestbook", {
          method: "POST",
          ip: "198.51.100.99",
          body: { name: `U${i}`, message: `Msg ${i}` },
        }),
        env
      );
      assert.equal(r.status, 201);
    }
    const blocked = await worker.fetch(
      makeRequest("/api/guestbook", {
        method: "POST",
        ip: "198.51.100.99",
        body: { name: "U5", message: "Should be blocked" },
      }),
      env
    );
    assert.equal(blocked.status, 429);

    await db
      .prepare("UPDATE rate_limits SET window_start = ? WHERE key LIKE 'gb:%'")
      .bind(nowSec - 3601)
      .run();

    const afterReset = await worker.fetch(
      makeRequest("/api/guestbook", {
        method: "POST",
        ip: "198.51.100.99",
        body: { name: "U6", message: "Allowed after window reset" },
      }),
      env
    );
    assert.equal(afterReset.status, 201);
  });
});
