// HLS 열쇠 중계 (Cloudflare Workers 판, server.js 와 같은 주소·같은 동작).
// 확장이 보낸 재생 목록 + 정상 열쇠를 KV 에 6시간 보관 → 재생 목록(조각은 절대 주소, 열쇠 줄만 이쪽 주소)과 16바이트 열쇠를 돌려준다.
// 영상 조각은 건드리지 않는다. 공개 서버라 비밀값 없음: 크기·형식 검사만.
const MAX_BODY = 400 * 1024, TTL = 6 * 3600;
const H = { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" };
const send = (code, body, type) => new Response(body, { status: code, headers: { ...H, "Content-Type": type || "text/plain; charset=utf-8" } });
function abs(base, u) { try { return new URL(u, base).toString(); } catch (e) { return u; } }
function build(playlist, base) {
  return playlist.split(/\r?\n/).map((ln) => {
    const t = ln.trim();
    if (!t) return "";
    if (t.startsWith("#")) return t.replace(/URI="([^"]+)"/g, (m, u) => (/^#EXT-X-KEY/.test(t) ? m : `URI="${abs(base, u)}"`));
    return abs(base, t);
  }).join("\n") + "\n";
}
function newId() { const b = new Uint8Array(9); crypto.getRandomValues(b); return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname.replace(/^\/port\/\d+/, "");
    if (req.method === "OPTIONS") return send(204, null);
    if (path === "/api/health") return send(200, "ok");
    if (req.method === "POST" && path === "/api/p") {
      const len = Number(req.headers.get("content-length") || 0);
      if (len > MAX_BODY) return send(413, "too large");
      let j;
      try { const txt = await req.text(); if (txt.length > MAX_BODY) return send(413, "too large"); j = JSON.parse(txt); } catch (e) { return send(400, "bad request"); }
      const key = String(j.key || "");
      if (!/^[0-9a-fA-F]{32}$/.test(key)) return send(400, "bad key");
      const pl = String(j.playlist || "");
      if (!/^#EXTM3U/.test(pl.trim()) || !/^https:\/\//.test(String(j.base || ""))) return send(400, "bad playlist");
      const id = newId();
      const out = build(pl, j.base).replace(/(#EXT-X-KEY:[^\n]*?)URI="[^"]*"/, `$1URI="../k/${id}"`);
      await env.KV.put("p:" + id, JSON.stringify({ playlist: out, key: key.toLowerCase() }), { expirationTtl: TTL });
      return send(200, JSON.stringify({ id, path: `/api/p/${id}.m3u8` }), "application/json");
    }
    let m = /^\/api\/p\/([\w-]+)\.m3u8$/.exec(path);
    if (req.method === "GET" && m) { const it = await env.KV.get("p:" + m[1], "json"); return it ? send(200, it.playlist, "application/vnd.apple.mpegurl") : send(404, "not found"); }
    m = /^\/api\/k\/([\w-]+)$/.exec(path);
    if (req.method === "GET" && m) {
      const it = await env.KV.get("p:" + m[1], "json");
      if (!it) return send(404, "not found");
      const b = new Uint8Array(16); for (let i = 0; i < 16; i++) b[i] = parseInt(it.key.substr(2 * i, 2), 16);
      return send(200, b, "application/octet-stream");
    }
    return send(404, "not found");
  },
};
