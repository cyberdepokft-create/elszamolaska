import { getStore } from "@netlify/blobs";

const STORE_NAME = "cyberdepo-elszamolas";
const KEY = "db";

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

export default async (req) => {
  // CORS (ha valamiért más domainről hívnád)
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET,POST,OPTIONS",
        "access-control-allow-headers": "content-type,if-none-match,if-match",
        "access-control-max-age": "86400",
      },
    });
  }

  const store = getStore({ name: STORE_NAME, consistency: "strong" });

  try {
    if (req.method === "GET") {
      const ifNoneMatch = req.headers.get("if-none-match") || undefined;
      const entry = await store.getWithMetadata(KEY, {
        type: "json",
        etag: ifNoneMatch,
        consistency: "strong",
      });

      if (entry === null) {
        return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
      }

      // Ha friss a kliens cache (etag egyezik), data = null
      if (entry.data === null && entry.etag && entry.etag === ifNoneMatch) {
        return new Response(null, { status: 304, headers: { "etag": entry.etag, "cache-control": "no-store" } });
      }

      return json(
        { db: entry.data, etag: entry.etag, metadata: entry.metadata || {} },
        200,
        { etag: entry.etag || "" }
      );
    }

    if (req.method === "POST") {
      const body = await req.json();
      const db = body?.db ?? body;

      // Opcionális optimista lock (ha van If-Match)
      const ifMatch = req.headers.get("if-match") || undefined;

      const res = await store.setJSON(KEY, db, {
        metadata: { savedAt: Date.now() },
        ...(ifMatch ? { onlyIfMatch: ifMatch } : {}),
      });

      return json({ ok: true, etag: res?.etag }, 200, res?.etag ? { etag: res.etag } : {});
    }

    return json({ error: "Method not allowed" }, 405, { "allow": "GET, POST, OPTIONS" });
  } catch (e) {
    // Ha onlyIfMatch miatt ütközés van, 409-et adunk vissza
    const msg = (e && e.message) ? e.message : String(e);
    if (msg.toLowerCase().includes("etag") || msg.toLowerCase().includes("onlyifmatch")) {
      // próbáljuk visszaadni a legfrissebbet
      const latest = await store.getWithMetadata(KEY, { type: "json", consistency: "strong" });
      return json({ error: "conflict", latest: latest?.data ?? null, etag: latest?.etag ?? null }, 409, latest?.etag ? { etag: latest.etag } : {});
    }

    return json({ error: "server_error", message: msg }, 500);
  }
};
