// 재생 점검 (2026-12-08, 사용자 "추천 순서대로 1, 2번 진행"): 확장마다 목록 첫 작품 → 회차 → 영상 주소 → 영상 서버까지 실제로 열어 봄.
// 영상 주소를 받는 것만이 아니라 영상 앞부분(2바이트)이 열리는지까지 봐서, Javtiful 0.0.6 처럼 영상 서버가 머리글(Origin)을 바꿔 막는 경우도 잡음.
// 해외(GitHub)에서 막힌 사이트는 "해외 차단"으로 적고 문제로 세지 않음. 두 번 연속 실패해 "문제"로 바뀐 것이 있으면 실행을 실패로 끝내 알림이 가게 함.
// 사용: node playcheck.js <저장소 경로> <결과 파일(playcheck.json)>
"use strict";
const fs = require("fs");
const path = require("path");
const { loadExtension, request } = require("./runtime");

const [root = ".", outFile = "playcheck.json"] = process.argv.slice(2);
// file: 망가요미 확장, abroad: 해외에서 막혀 목록부터 안 열릴 수 있음(그러면 문제로 세지 않음)
const TARGETS = [
    { key: "javtiful", file: "anime/javtiful.js" },
    { key: "xvideos", file: "anime/xvideos.js" },
    // xhamster 는 GitHub 서버에 목록·영상 화면을 들쭉날쭉하게 줌(2026-12-08 세 번: 정상 → 영상 주소 없음 → 목록 0개, 이 작업 환경은 6작품 정상)
    { key: "xhamster", file: "anime/xhamster.js", abroad: true },
    { key: "missav", file: "anime/missav.js", abroad: true },
    { key: "avovo", file: "anime/avovo.js", abroad: true },
];
const T = 90000;
const UA = "Mozilla/5.0 (Linux; Android 13; 22081212UG Build/TKQ1.220829.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/114.0.5735.131 Mobile Safari/537.36";

function withTimeout(p, ms, label) {
    let t;
    return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${label} 시간 초과`)), ms); })]).finally(() => clearTimeout(t));
}

// 영상 서버에 앞 2바이트만 달라고 하고, 머리글(코드·종류)만 본 뒤 바로 끊음 (Range 를 무시하고 영상 전체를 보내는 서버도 있음)
async function peek(url, headers) {
    const h = Object.assign({ "Range": "bytes=0-1" }, headers || {});
    if (!Object.keys(h).some((k) => k.toLowerCase() === "user-agent")) h["User-Agent"] = UA;
    const res = await fetch(url, { headers: h, redirect: "follow", signal: AbortSignal.timeout(20000) });
    const type = res.headers.get("content-type") || "";
    try { await res.body.cancel(); } catch (e) { /* 이미 끝남 */ }
    return { statusCode: res.status, type };
}

// 영상 앞부분만 받아 열리는지: mp4 는 Range 2바이트, m3u8 은 목록 → (화질 목록이면 첫 화질) → 첫 조각
async function openVideo(v) {
    const headers = Object.assign({}, v.headers || {});
    const url = v.url || v.originalUrl;
    if (!/^https?:/.test(url)) return { ok: true, msg: "앱 안 주소(휴대폰에서만 확인)" };
    if (/\.m3u8(?:[?#]|$)/i.test(url) || /mpegurl/i.test(v.quality || "")) {
        let u = url;
        for (let i = 0; i < 3; i++) {
            const r = await request("GET", u, headers);
            if (r.statusCode >= 400) return { ok: false, msg: `영상 목록 HTTP ${r.statusCode}` };
            const body = String(r.body || "");
            if (!/^#EXTM3U/.test(body.trim())) return { ok: false, msg: `영상 목록 모양 아님 [${body.replace(/\s+/g, " ").substring(0, 40)}]` };
            const line = body.split(/\r?\n/).find((l) => l.trim() && !l.startsWith("#"));
            if (!line) return { ok: false, msg: "영상 목록이 비어 있음" };
            const next = new URL(line.trim(), r.url || u).href;
            if (/\.m3u8(?:[?#]|$)/i.test(next) || /#EXT-X-STREAM-INF/.test(body)) { u = next; continue; }
            const s = await peek(next, headers);
            return s.statusCode === 200 || s.statusCode === 206 ? { ok: true, msg: `HLS 조각 ${s.statusCode}` } : { ok: false, msg: `HLS 조각 HTTP ${s.statusCode}` };
        }
        return { ok: false, msg: "영상 목록이 계속 다른 목록을 가리킴" };
    }
    const r = await peek(url, headers);
    const type = r.type;
    if ((r.statusCode === 200 || r.statusCode === 206) && !/text\/html|json/i.test(type)) return { ok: true, msg: `영상 ${r.statusCode}` };
    return { ok: false, msg: `영상 서버 HTTP ${r.statusCode}${/text\/html|json/i.test(type) ? " (영상 대신 화면)" : ""}` };
}

async function checkOne(t) {
    const { ext } = loadExtension(path.join(root, t.file), {});
    let list;
    try {
        const p = await withTimeout(ext.getPopular(1), T, "목록");
        list = (p && p.list) || [];
    } catch (e) {
        if (t.abroad) return { state: "abroad", msg: `해외에서 목록이 안 열림 — 휴대폰에서만 확인 (${String(e.message || e).substring(0, 60)})` };
        throw new Error(`목록: ${String(e.message || e).substring(0, 100)}`);
    }
    if (!list.length) {
        if (t.abroad) return { state: "abroad", msg: "해외에서 목록 0개 — 휴대폰에서만 확인" };
        throw new Error("목록: 작품 0개");
    }
    // 첫 작품이 프리미엄 등으로 안 되면 다음 작품도 (최대 5개)
    let last = "";
    for (const item of list.slice(0, 5)) {
        try {
            const d = await withTimeout(ext.getDetail(item.link), T, "회차");
            const eps = (d && (d.episodes || d.chapters)) || [];
            if (!eps.length) throw new Error("회차 0개");
            // 망가요미는 회차를 최신이 앞에 둠 — 본편(재생) 회차를 고름
            const ep = eps.find((e) => !/쇼츠/.test(e.name || "")) || eps[0];
            let videos;
            try {
                videos = await withTimeout(ext.getVideoList(ep.url), T, "영상 주소");
            } catch (e) {
                throw new Error(`영상 주소: ${String(e.message || e).substring(0, 100)}`);
            }
            if (!videos || !videos.length) throw new Error("영상 주소 0개");
            let why = "";
            for (const v of videos.slice(0, 3)) {
                const o = await withTimeout(openVideo(v), T, "영상 열기").catch((e) => ({ ok: false, msg: `영상 열기: ${String(e.message || e).substring(0, 60)}` }));
                if (o.ok) return { state: "ok", msg: `영상 ${videos.length}개 · ${v.quality || ""} ${o.msg}`.replace(/\s+/g, " ") };
                why = o.msg;
            }
            // 해외에서 막히는 사이트는 영상 서버도 해외 점검기를 막을 수 있음 (MissAV: 앱은 앱 안 중계로 재생)
            if (t.abroad && /HTTP 403/.test(why)) return { state: "abroad", msg: `영상 주소까지 정상 · 영상 서버가 해외 점검기를 막음(${why}) — 휴대폰에서만 확인` };
            throw new Error(`영상 주소는 받았지만 안 열림 [${why}]`);
        } catch (e) {
            last = `${String(item.name || "").substring(0, 20)}: ${String(e.message || e).substring(0, 120)}`;
        }
    }
    throw new Error(last);
}

(async () => {
    const prev = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, "utf8")) : { items: {} };
    const items = {};
    const broke = [];
    for (const t of TARGETS) {
        let r;
        const was = prev.items && prev.items[t.key];
        try {
            r = await checkOne(t);
        } catch (e) {
            // 해외 점검기에는 사이트가 가끔 다른 화면을 줌 → 처음 실패는 "확인 중", 두 번 연속일 때만 "문제"(알림)
            const again = was && (was.state === "suspect" || was.state === "fail");
            r = { state: again ? "fail" : "suspect", msg: String(e.message || e).substring(0, 200) };
        }
        const since = was && was.state === r.state ? was.since : new Date().toISOString();
        items[t.key] = Object.assign(r, { at: new Date().toISOString(), since });
        console.log(`[재생 점검] ${t.key}: ${{ ok: "정상", fail: "문제", suspect: "확인 중(한 번 실패)", abroad: "해외 차단" }[r.state]} - ${r.msg}`);
        if (r.state === "fail" && (!was || was.state !== "fail")) broke.push(t.key);
    }
    fs.writeFileSync(outFile, JSON.stringify({ items }, null, 1) + "\n");
    if (broke.length) {
        console.log(`::error::재생 점검 새 문제: ${broke.join(", ")}`);
        process.exitCode = 2;
    }
    setTimeout(() => process.exit(process.exitCode || 0), 100);
})();
