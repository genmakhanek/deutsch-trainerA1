import { DurableObject } from "cloudflare:workers";

// Almacén de resultados (SQLite dentro de un Durable Object)
export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS results(
      id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, name TEXT, lektion TEXT,
      mode TEXT, ok INTEGER, total INTEGER, mist TEXT, secs INTEGER)`);
  }
  add(r) {
    this.sql.exec(
      "INSERT INTO results(ts,name,lektion,mode,ok,total,mist,secs) VALUES (?,?,?,?,?,?,?,?)",
      Date.now(), r.name, r.lektion, r.mode, r.ok, r.total, JSON.stringify(r.mist), r.secs
    );
  }
  list() {
    return this.sql.exec("SELECT * FROM results ORDER BY ts DESC LIMIT 3000").toArray();
  }
  remove(id) {
    this.sql.exec("DELETE FROM results WHERE id = ?", id);
  }
  removeName(name) {
    this.sql.exec("DELETE FROM results WHERE name = ?", name);
  }
}

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const int = (v, max) => (Number.isFinite(+v) ? Math.max(0, Math.min(max, Math.round(+v))) : 0);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

    const store = env.STORE.get(env.STORE.idFromName("main"));

    // El alumno manda un resultado
    if (url.pathname === "/api/result" && request.method === "POST") {
      let b;
      try { b = await request.json(); } catch { return json({ error: "bad json" }, 400); }
      const r = {
        name: str(b.name, 40) || "(sin nombre)",
        lektion: str(b.lektion, 10),
        mode: str(b.mode, 20),
        ok: int(b.ok, 500),
        total: int(b.total, 500),
        mist: Array.isArray(b.mist) ? b.mist.slice(0, 20).map((m) => str(m, 200)) : [],
        secs: int(b.secs, 86400),
      };
      if (!r.lektion || !r.mode) return json({ error: "missing" }, 400);
      await store.add(r);
      return json({ ok: true });
    }

    // Maestra: necesita contraseña
    if (!env.TEACHER_PASS) return json({ error: "nopass" }, 503);
    if (request.headers.get("x-pass") !== env.TEACHER_PASS) return json({ error: "auth" }, 401);

    if (url.pathname === "/api/results" && request.method === "GET") {
      return json(await store.list());
    }
    if (url.pathname === "/api/delete" && request.method === "POST") {
      let b;
      try { b = await request.json(); } catch { return json({ error: "bad json" }, 400); }
      if (b.id) await store.remove(int(b.id, 1e12));
      else if (b.name) await store.removeName(str(b.name, 40));
      return json({ ok: true });
    }
    return json({ error: "not found" }, 404);
  },
};
