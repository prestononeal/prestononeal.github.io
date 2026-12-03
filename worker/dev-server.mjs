import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import worker from "./src/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.join(__dirname, "schema.sql");

/**
 * Minimal Cloudflare D1-compatible adapter backed by Node's built-in node:sqlite.
 * Lets you run and test worker/src/index.js locally without installing wrangler.
 */
export function createSqliteD1Adapter(dbPath = ":memory:") {
  const sqlite = new DatabaseSync(dbPath);
  const schema = fs.readFileSync(SCHEMA_PATH, "utf8");
  sqlite.exec(schema);

  return {
    sqlite,
    prepare(sql) {
      let params = [];
      const stmtObj = {
        bind(...args) {
          params = args;
          return stmtObj;
        },
        async first() {
          const stmt = sqlite.prepare(sql);
          const row = stmt.get(...params);
          return row === undefined ? null : { ...row };
        },
        async all() {
          const stmt = sqlite.prepare(sql);
          const rows = stmt.all(...params).map((r) => ({ ...r }));
          return { results: rows };
        },
        async run() {
          const stmt = sqlite.prepare(sql);
          const info = stmt.run(...params);
          return {
            success: true,
            meta: {
              changes: Number(info.changes || 0),
              last_row_id: Number(info.lastInsertRowid || 0),
            },
          };
        },
      };
      return stmtObj;
    },
    close() {
      sqlite.close();
    },
  };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const port = Number.parseInt(process.env.PORT || "8787", 10);
  const host = process.env.HOST || "0.0.0.0";
  const dbFile = path.join(__dirname, ".local-dev.sqlite");
  const db = createSqliteD1Adapter(dbFile);
  const env = {
    DB: db,
    ALLOWED_ORIGINS:
      process.env.ALLOWED_ORIGINS ||
      "https://www.prestononeal.com,https://prestononeal.com,https://prestononeal.github.io",
    ALLOW_PRIVATE_ORIGINS: "true",
    ADMIN_TOKEN: process.env.ADMIN_TOKEN || "local-dev-admin-token",
    IP_HASH_SALT: process.env.IP_HASH_SALT || "local-dev-salt",
  };

  const server = http.createServer(async (req, res) => {
    try {
      const url = `http://${req.headers.host || `127.0.0.1:${port}`}${req.url || "/"}`;
      const chunks = [];
      for await (const chunk of req) {
        chunks.push(chunk);
      }
      const body =
        req.method === "GET" || req.method === "HEAD" || chunks.length === 0
          ? undefined
          : Buffer.concat(chunks);

      const headers = new Headers();
      for (const [key, val] of Object.entries(req.headers)) {
        if (Array.isArray(val)) {
          val.forEach((v) => headers.append(key, v));
        } else if (val !== undefined) {
          headers.set(key, val);
        }
      }
      if (!headers.has("cf-connecting-ip")) {
        headers.set("cf-connecting-ip", req.socket.remoteAddress || "127.0.0.1");
      }

      const webReq = new Request(url, { method: req.method, headers, body });
      const webRes = await worker.fetch(webReq, env);

      res.statusCode = webRes.status;
      webRes.headers.forEach((val, key) => {
        res.setHeader(key, val);
      });

      const arrayBuf = await webRes.arrayBuffer();
      res.end(Buffer.from(arrayBuf));
    } catch (err) {
      console.error("Local dev server error:", err);
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error: "Local dev server error" }));
    }
  });

  server.listen(port, host, () => {
    console.log(`Local Worker dev API listening on http://${host}:${port}`);
    console.log(`SQLite DB: ${dbFile}`);
  });
}
