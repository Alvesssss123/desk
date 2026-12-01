/* Desk app · STEP 10 (plan B: encrypted GitHub Pages, polling).
   Data: d/{DATA_PATH}/*.json, AES-256-GCM, key + path only in the URL fragment (#d=..&k=..), never sent to a server.
   Every number shown comes from the published files; when a value is absent the app shows "—" or the spec empty state.
   FOMO links are only the ones the desk publishes (links.py). No order, setting or switch is sent from here on plan B:
   those go through Telegram (STEP 11). */
"use strict";
const POLL_MS = 15000, SCREEN_MS = 15000, STALE_S = 420, LIVE_FRAME_S = 5;
const BOTS = ["scanner", "analyst", "brain", "executor", "risk"];
const NAMES = {scanner: "Scanner", analyst: "Analyst", brain: "Brain", executor: "Executor", risk: "Risk"};
const COLORS = {scanner: "#64d2ff", analyst: "#ffd60a", brain: "#bf5af2", executor: "#00d35a", risk: "#ff6b9a"};
const RANGES = ["LIVE", "1H", "4H", "1D", "1W", "ALL"];
const TG = "Use Telegram (plan B has no public API)";
const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const isNum = v => typeof v === "number" && isFinite(v);

/* ---------- key + path from the fragment (kept on the phone only) ---------- */
const standalone = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
function readLink(str) {
  const i = str.indexOf("#"); const p = new URLSearchParams(i >= 0 ? str.slice(i + 1) : str);
  const d = p.get("d"), k = p.get("k");
  return d && k && /^[A-Za-z0-9_-]{20,}$/.test(d) && /^[A-Za-z0-9_-]{40,}$/.test(k) ? {d, k} : null;
}
let LINK = readLink(location.hash);
if (LINK) {
  try { localStorage.setItem("desk.link", JSON.stringify(LINK)); } catch (e) {}
  // Safari keeps the fragment so "Add to Home Screen" carries it; the home-screen app strips it from the address.
  if (standalone()) history.replaceState(history.state, "", location.pathname);
} else {
  try { LINK = JSON.parse(localStorage.getItem("desk.link") || "null"); } catch (e) { LINK = null; }
}

/* ---------- data ---------- */
const S = {state: null, chart: null, activity: null, account: null, settings: null, coins: null, pushes: null, bots: {}, coin: {}, audit: {}};
let lastOkAt = 0, failing = false, nextPollAt = 0, pollTimer = null;
async function getFile(name) {
  const r = await fetch(`d/${encodeURIComponent(LINK.d)}/${name}?t=${Date.now()}`, {cache: "no-store"});
  if (!r.ok) throw new Error("HTTP " + r.status);
  return deskDecrypt(await r.json(), LINK.k);
}
const getJSON = async name => JSON.parse(new TextDecoder().decode(await getFile(name)));

async function poll() {
  clearTimeout(pollTimer);
  try {
    const st = await getJSON("state.json");
    S.state = st; lastOkAt = Date.now();
    const jobs = [["chart", "chart.json"], ["activity", "activity.json"], ["coins", "coins.json"], ["pushes", "pushes.json"], ["account", "account.json"]];
    if (route.tab === "account") jobs.push(["settings", "settings.json"]);
    await Promise.all(jobs.map(async ([k, f]) => { try { S[k] = await getJSON(f); } catch (e) {} }));
    if (route.tab === "bots") await Promise.all(BOTS.map(async b => { try { S.bots[b] = await getJSON(`bots/${b}.json`); } catch (e) {} }));
    const top = stack[stack.length - 1];
    if (top && (top.v === "coin" || top.v === "audit")) await loadCoin(top.m, top.v);
    failing = stale();
  } catch (e) { failing = true; }
  nextPollAt = Date.now() + POLL_MS;
  pollTimer = setTimeout(poll, POLL_MS);
  render();
}
const stale = () => !S.state || !isNum(S.state.ts) || Date.now() / 1000 - S.state.ts > STALE_S;
async function loadCoin(m, v) {
  try { S[v][m] = await getJSON(`${v}/${m}.json`); S[v][m]._err = false; }
  catch (e) { S[v][m] = Object.assign(S[v][m] || {}, {_err: true}); }
}

/* ---------- formatting (only real values) ---------- */
const money = v => isNum(v) ? (v < 0 ? "-" : "") + "$" + Math.abs(v).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2}) : "—";
const usdSigned = v => {
  if (!isNum(v)) return "—";
  const a = Math.abs(v), body = "$" + (a >= 100 ? Math.round(a).toLocaleString("en-US") : a.toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2}));
  return (v >= 0 ? "+" : "-") + body;
};
const agoTs = ts => {
  if (!isNum(ts)) return "unknown";
  const sec = Math.max(0, Date.now() / 1000 - ts);
  if (sec < 90) return "just now";
  if (sec < 3600) return Math.floor(sec / 60) + "m ago";
  if (sec < 86400) return Math.floor(sec / 3600) + "h ago";
  return Math.floor(sec / 86400) + "d ago";
};
const brtShort = ts => isNum(ts) ? new Date(ts * 1000).toLocaleString("pt-BR", {timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"}) : "—";
const compact = v => !isNum(v) ? "—" : v >= 1e6 ? "$" + (v / 1e6).toFixed(2) + "M" : v >= 1e3 ? "$" + (v / 1e3).toFixed(1) + "K" : "$" + v.toFixed(0);
function price(v) {
  if (!isNum(v)) return "—";
  if (v >= 1) return "$" + v.toFixed(4);
  const s = v.toPrecision(4); return "$" + (s.includes("e") ? v.toFixed(12).replace(/0+$/, "") : s);
}
const pct = (v, d = 2) => isNum(v) ? (v >= 0 ? "+" : "") + v.toFixed(d) + "%" : "—";
const hhmm = ts => isNum(ts) ? new Date(ts * 1000).toLocaleTimeString("en-GB", {hour: "2-digit", minute: "2-digit"}) : "—";
const hhmmss = ts => isNum(ts) ? new Date(ts * 1000).toLocaleTimeString("en-GB") : "—";
function age(min) {
  if (!isNum(min)) return "—";
  if (min < 60) return Math.round(min) + "m old";
  if (min < 1440) return Math.round(min / 60) + "h old";
  return Math.round(min / 1440) + "d old";
}
const symOf = m => { const c = (S.coins?.coins || []).find(x => x.mint === m); return c?.symbol || c?.name || (m ? m.slice(0, 6) : "—"); };

/* ---------- router (no URL changes: the fragment holds the key) ---------- */
const route = {tab: "home"};
const stack = [];   // pushed screens: {v:"coin"|"audit"|"live"|"search"|"bell", m}
function go(tab) { route.tab = tab; stack.length = 0; window.scrollTo(0, 0); render(true); if (tab === "bots" || tab === "account") poll(); }
function push(v, m) {
  stack.push({v, m}); history.pushState({n: stack.length}, "");
  if (v === "coin" || v === "audit") { if (!S[v][m]) loadCoin(m, v).then(() => render()); }
  window.scrollTo(0, 0); render(true);
}
function back() { if (stack.length) history.back(); }
addEventListener("popstate", () => { if (stack.length) { stack.pop(); render(true); } });

/* ---------- odometer ---------- */
function odometer(el, text) {
  if (el.dataset.v === text) return;
  const old = el.dataset.v || ""; el.dataset.v = text;
  if (RM || !old || old.length !== text.length) {
    el.innerHTML = [...text].map(c => /\d/.test(c) ? `<span class="d"><span class="strip" style="transform:translateY(-${+c * 1.05}em)">${[..."0123456789"].map(n => `<span>${n}</span>`).join("")}</span></span>` : `<span class="s">${esc(c)}</span>`).join("");
    return;
  }
  const kids = el.children; let k = 0;
  [...text].forEach((c, i) => {
    const node = kids[i];
    if (/\d/.test(c) && node?.classList.contains("d") && c !== old[i]) {
      const strip = node.firstElementChild; strip.style.transitionDelay = (k++ * 30) + "ms"; strip.style.transform = `translateY(-${+c * 1.05}em)`;
    } else if (!/\d/.test(c) && node) node.textContent = c;
  });
}

/* ---------- canvas helpers (devicePixelRatio aware) ---------- */
function fitCanvas(cv) {
  const dpr = window.devicePixelRatio || 1, r = cv.getBoundingClientRect();
  if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
  const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); return [c, r.width, r.height];
}
let chartAnim = {key: null, from: null, t0: 0};
function drawLine(cv, pts, marks, startVal) {
  const [c, w, h] = fitCanvas(cv); c.clearRect(0, 0, w, h);
  if (!pts.length) return;
  const top = 44, bot = h - 10;
  const vals = pts.map(p => p[1]).concat(isNum(startVal) ? [startVal] : []);
  let lo = Math.min(...vals), hi = Math.max(...vals); if (hi - lo < 1e-9) { hi += 0.5; lo -= 0.5; }
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0] || t0 + 1;
  const X = t => pts.length < 2 ? w / 2 : 16 + (t - t0) / Math.max(1, t1 - t0) * (w - 32);
  const Y = v => bot - (v - lo) / (hi - lo) * (bot - top);
  // new point slides in (250ms)
  const last = pts[pts.length - 1], key = range + ":" + pts.length + ":" + last[0];
  if (chartAnim.key !== key) chartAnim = {key, from: chartAnim.key && pts.length > 1 ? pts[pts.length - 2] : null, t0: performance.now()};
  let k = 1;
  if (!RM && chartAnim.from) { k = Math.min(1, (performance.now() - chartAnim.t0) / 250); if (k < 1) requestAnimationFrame(() => drawLine(cv, pts, marks, startVal)); }
  const lp = k >= 1 ? last : [chartAnim.from[0] + (last[0] - chartAnim.from[0]) * k, chartAnim.from[1] + (last[1] - chartAnim.from[1]) * k];
  const P = pts.slice(0, -1).concat([lp]);
  // dashed start line
  if (isNum(startVal)) { c.save(); c.setLineDash([3, 4]); c.strokeStyle = "rgba(235,235,245,0.3)"; c.lineWidth = 1; c.beginPath(); c.moveTo(0, Y(startVal)); c.lineTo(w, Y(startVal)); c.stroke(); c.restore(); }
  // gradient under the line
  const g = c.createLinearGradient(0, top, 0, bot); g.addColorStop(0, "rgba(0,211,90,0.28)"); g.addColorStop(1, "rgba(0,211,90,0)");
  c.beginPath(); P.forEach((p, i) => i ? c.lineTo(X(p[0]), Y(p[1])) : c.moveTo(X(p[0]), Y(p[1])));
  c.lineTo(X(lp[0]), bot); c.lineTo(X(P[0][0]), bot); c.closePath(); c.fillStyle = g; c.fill();
  c.beginPath(); P.forEach((p, i) => i ? c.lineTo(X(p[0]), Y(p[1])) : c.moveTo(X(p[0]), Y(p[1])));
  c.strokeStyle = "#00d35a"; c.lineWidth = 2; c.lineJoin = "round"; c.stroke();
  if (pts.length === 1) { c.fillStyle = "#00d35a"; c.beginPath(); c.arc(X(lp[0]), Y(lp[1]), 3, 0, 7); c.fill(); }
  // marks above the line: a later mark moves up a row, never overlaps
  c.font = "600 11px -apple-system,system-ui,sans-serif"; const placed = [];
  for (const m of marks) {
    if (m.ts < t0 || m.ts > t1 + 60) continue;
    const label = markLabel(m); if (!label) continue;
    const col = m.kind === "bought" ? "#0a84ff" : m.kind === "sold" ? "#00d35a" : "#ff453a";
    const tw = c.measureText(label).width + 12, x = Math.max(2, Math.min(w - tw - 2, X(m.ts) - tw / 2));
    const near = pts.reduce((a, p) => Math.abs(p[0] - m.ts) < Math.abs(a[0] - m.ts) ? p : a, pts[0]);
    let row = 0; while (placed.some(p => p.row === row && x < p.x + p.w + 4 && p.x < x + tw + 4)) row++;
    placed.push({x, w: tw, row});
    const y = Math.max(2, Math.min(Y(near[1]) - 26, bot - 20) - row * 22);
    c.fillStyle = col; roundRect(c, x, y, tw, 18, 9); c.fill();
    c.fillStyle = m.kind === "sold" ? "#000" : "#fff"; c.fillText(label, x + 6, y + 13);
  }
}
function markLabel(m) {
  if (m.kind === "bought") return m.title || null;
  const v = (m.value || "").split(" · ")[0];
  if (m.kind === "sold") return v || null;
  if (m.kind === "stopped") { const p = /(-\d+(?:\.\d+)?%)/.exec(m.subtitle || ""); return p ? `${p[1]} · ${v}` : v || null; }
  return null;
}
function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function drawCandles(cv, candles, exitPrice) {
  const [c, w, h] = fitCanvas(cv); c.clearRect(0, 0, w, h); if (!candles.length) return;
  const vals = candles.flatMap(k => [k[2], k[3]]).concat(isNum(exitPrice) ? [exitPrice] : []);
  let lo = Math.min(...vals), hi = Math.max(...vals); if (hi - lo <= 0) { hi *= 1.01; lo *= 0.99; }
  const Y = v => 8 + (hi - v) / (hi - lo) * (h - 16), bw = Math.max(2, Math.min(9, (w - 8) / candles.length - 2));
  candles.forEach((k, i) => {
    const x = w - 4 - (candles.length - i) * (bw + 2) + bw / 2, up = k[4] >= k[1];
    c.strokeStyle = c.fillStyle = up ? "#00d35a" : "#ff453a";
    c.beginPath(); c.moveTo(x, Y(k[2])); c.lineTo(x, Y(k[3])); c.lineWidth = 1; c.stroke();
    c.fillRect(x - bw / 2, Y(Math.max(k[1], k[4])), bw, Math.max(1, Math.abs(Y(k[1]) - Y(k[4]))));
  });
  if (isNum(exitPrice)) { c.save(); c.setLineDash([5, 4]); c.strokeStyle = "#ff9f0a"; c.lineWidth = 1.5; c.beginPath(); c.moveTo(0, Y(exitPrice)); c.lineTo(w, Y(exitPrice)); c.stroke(); c.restore(); }
}
function drawRing(cv, score, color) {
  const [c, w, h] = fitCanvas(cv); c.clearRect(0, 0, w, h); const r = w / 2 - 4;
  c.lineWidth = 5; c.strokeStyle = "#2c2c2e"; c.beginPath(); c.arc(w / 2, h / 2, r, 0, 7); c.stroke();
  if (isNum(score)) { c.strokeStyle = color; c.lineCap = "round"; c.beginPath(); c.arc(w / 2, h / 2, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(100, score)) / 100); c.stroke(); }
}

/* ---------- icons ---------- */
const IC = {
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  bell: '<svg viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>',
  home: '<svg viewBox="0 0 24 24"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
  bots: '<svg viewBox="0 0 24 24"><rect x="4" y="7" width="16" height="12" rx="3"/><path d="M12 3v4M9 12h.01M15 12h.01M9 16h6"/></svg>',
  activity: '<svg viewBox="0 0 24 24"><path d="M3 12h4l3-8 4 16 3-8h4"/></svg>',
  account: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
};

/* ---------- shared pieces ---------- */
function errRow() {
  if (!failing) return "";
  const n = Math.max(0, Math.ceil((nextPollAt - Date.now()) / 1000));
  const last = S.state?.ts ? hhmmss(S.state.ts) : "never";
  return `<div class="err" id="err">Desk offline · retrying in ${n}s · last update ${last}</div>`;
}
const paperPill = () => S.state?.mode === "PAPER" ? '<span class="pill paper">PAPER</span>' : "";
function navbar() {
  const h = S.account?.handle; const seen = +(localStorage.getItem("desk.seenPush") || 0);
  const dot = (S.pushes?.rows || []).some(r => r.id > seen);
  return `<div class="nav"><button class="avatar" data-go="account" aria-label="Account"><span>${esc(h ? h[0].toUpperCase() : "")}</span></button>
    <button class="title" data-go="bots">Grok Bot<i>›</i></button>
    <button class="icon" data-push="search" aria-label="Search">${IC.search}</button>
    <button class="icon bell" data-push="bell" aria-label="Notifications">${IC.bell}${dot ? '<span class="dot"></span>' : ""}</button></div>`;
}
function actRow(r) {
  const col = {bought: "#0a84ff", sold: "#00d35a", stopped: "#ff453a", rejected: "#8e8e93"}[r.kind] || "#8e8e93";
  const glyph = {bought: "↓", sold: "↑", stopped: "×", rejected: "–"}[r.kind] || "·";
  const tap = r.mint ? (r.kind === "rejected" ? `data-push="audit" data-m="${esc(r.mint)}"` : `data-push="coin" data-m="${esc(r.mint)}"`) : "";
  const val = r.kind === "rejected" && !r.value ? "Skipped" : r.value;
  const cls = r.kind === "sold" && /^\+/.test(val || "") ? "up" : (r.kind === "stopped" || /^-/.test(val || "")) ? "down" : r.kind === "rejected" ? "muted" : "";
  return `<div class="row" ${tap}><div class="ic" style="background:${col}">${glyph}</div>
    <div class="mid"><div class="t">${esc(r.title)}</div><div class="st">${esc(r.subtitle || "")}</div>
    ${r.link ? `<a class="fomo" href="${esc(r.link)}" target="_blank" rel="noopener noreferrer" data-stop>Open on FOMO</a>` : ""}</div>
    <div class="rv num ${cls}">${esc(val || "")}</div></div>`;
}
function skeletonHome() {
  return `<div class="nav"><div class="sk" style="width:32px;height:32px;border-radius:50%;margin:6px"></div><div class="sk" style="width:110px;height:20px"></div></div>
  <div class="sk" style="width:230px;height:66px;margin-top:8px"></div><div class="sk" style="width:150px;height:20px;margin:10px 0"></div>
  <div class="sk" style="height:220px;margin:0 -16px;border-radius:0"></div><div class="sk" style="height:44px;margin:6px 0 14px"></div>
  <div class="sk" style="aspect-ratio:16/9;border-radius:22px"></div><div class="sk" style="height:16px;width:60%;margin:10px 0 22px"></div>
  <div style="display:flex;gap:10px"><div class="sk" style="flex:0 0 78%;height:178px;border-radius:18px"></div><div class="sk" style="flex:1;height:178px;border-radius:18px"></div></div>`;
}
const skeletonList = (title) => `<div class="h1">${title}</div>` + Array.from({length: 5}, () => '<div class="sk" style="height:64px;margin-bottom:8px;border-radius:16px"></div>').join("");

/* ---------- bot cards ---------- */
function botCard(b, full) {
  const st = S.state; const card = (st.bots || []).find(x => x.bot === b) || {}; const d = (st.detail || {})[b];
  const dotc = card.status === "running" ? COLORS[b] : card.status === "paused" ? "#ff9f0a" : "#8e8e93";
  const statusTxt = card.status === "running" ? "" : card.status === "paused" ? "Paused" : "Not running";
  let body = "";
  if (b === "scanner") {
    body = `<div class="bbig num" style="color:${COLORS[b]}">${d ? d.pools : "—"} pools</div><ul class="feed">${(d?.feed || []).slice(0, 4).map(f =>
      f.verdict === "pass" ? `<li><span>${esc(f.symbol)}</span><span class="pass">→ Analyst</span></li>`
                           : `<li><span class="killed">${esc(f.symbol)}</span><span class="why">${esc(f.reason || "")}</span></li>`).join("") || '<li>No pools read yet</li>'}</ul>`;
  } else if (b === "analyst") {
    const sc = d?.score, ok = isNum(sc) && sc >= 70;
    body = `<div class="bbig num" style="color:${COLORS[b]}">${d ? d.taken : "—"} taken apart</div>
      <div class="ringrow"><div class="ring"><canvas data-ring="${isNum(sc) ? sc : ""}" data-col="${ok ? "#00d35a" : "#ff9f0a"}"></canvas><b class="num">${isNum(sc) ? sc : "—"}</b></div>
      <div style="flex:1"><div class="strips">${(d?.strips?.length ? d.strips : Array(8).fill(null)).map(v => `<i class="strip8 ${v === true ? "ok" : v === false ? "no" : ""}"></i>`).join("")}</div>
      <div class="muted num" style="font-size:13px">${isNum(d?.socialPts) ? "Social +" + d.socialPts : "Social: off"}${d?.mint ? " · " + esc(symOf(d.mint)) : ""}</div></div></div>`;
  } else if (b === "brain") {
    body = `<div class="bbig" style="color:${COLORS[b]}">Sizing</div>` + (d ? `<div class="num" style="font-size:20px;font-weight:600">${money(d.sizeUsd)} · ${isNum(d.pctOfCash) ? d.pctOfCash + "%" : "—"} of cash</div>
      <div class="muted" style="margin-top:6px">${esc(d.rule)}</div>` : `<div class="muted">No coin sized yet</div>`);
  } else if (b === "executor") {
    const s = d?.state;
    body = `<div class="bbig num" style="color:${COLORS[b]}">${d ? d.trades : "—"} trades</div>` +
      (s ? (s.kind === "waiting" ? `<div class="bar"><i style="width:40%"></i></div><div class="muted">${esc(s.text)}</div>` : `<div style="font-weight:600;margin-top:8px;color:${s.kind === "bought" ? "#00d35a" : "#fff"}">${esc(s.text)}${s.symbol ? " · " + esc(s.symbol) : ""}</div>`)
         : `<div class="muted" style="margin-top:8px">Nothing to buy right now</div>`);
  } else if (b === "risk") {
    body = `<div class="bbig" style="color:${COLORS[b]}">${d?.open ? "Guarding" : "Idle"}</div><div class="muted num" style="margin-bottom:8px">${d ? d.open : "—"} open</div>
      <span class="tp red">stop -${d?.stopPct ?? "—"}%</span><span class="tp green">trail ${d?.trailPct ?? "—"}%</span>`;
  }
  if (!full) return `<div class="bcard"><div class="bhead"><span class="sdot" style="background:${dotc}"></span>${NAMES[b]}<span class="n">${statusTxt}</span></div>${body}</div>`;
  const locked = b === "risk" && (st.positions || []).length > 0;
  const dec = (S.bots[b]?.rows || []).slice(0, 20);
  return `<div class="fcard"><div class="bhead"><span class="sdot" style="background:${dotc}"></span>${NAMES[b]}
      <span class="n num">${statusTxt ? statusTxt + " · " : ""}${st.today?.[b] ?? "—"} today</span>
      <span class="swrap"><button class="switch ${card.status !== "paused" ? "on" : ""}" disabled aria-label="Pause ${NAMES[b]}"></button></span></div>
    <div class="note">${locked ? "Locked while a position is open" : `Pause: send "pause ${b}" on Telegram · resume ${b} restarts it`}</div>
    ${body}
    <ul class="dec">${dec.map(r => decRow(b, r)).join("") || `<li><span class="w">No decisions yet</span></li>`}</ul>
    <button class="btn fill" style="margin-top:10px;width:100%" data-settings="${b}">Settings</button></div>`;
}
function decRow(b, r) {
  let what = "";
  if (b === "scanner") what = r.verdict === "pass" ? "passed → Analyst" : (r.reason || r.verdict);
  else if (b === "analyst") what = r.passed ? `score ${r.score}` : (r.reason || (r.redLayer ? "L" + r.redLayer : "rejected"));
  else if (b === "brain") what = isNum(r.final) ? `${money(r.final)}${r.reason ? " · " + r.reason : ""}` : (r.reason || "no size");
  else what = r.reason || r.status || r.action || r.verdict || "";
  const sym = r.symbol || symOf(r.mint);
  return `<li><span class="faint num">${hhmm(r.ts)}</span><span style="font-weight:600">${esc(sym)}</span><span class="w">${esc(what)}</span>${r.link ? `<a class="fomo" href="${esc(r.link)}" target="_blank" rel="noopener noreferrer">FOMO</a>` : ""}</li>`;
}

/* ---------- screens ---------- */
let range = localStorage.getItem("desk.range") || "LIVE";
function renderHome(el, first) {
  const st = S.state;
  if (!st) { el.innerHTML = skeletonHome(); return; }
  if (first || !$("#home-root", el)) {
    el.innerHTML = `<div id="home-root"><div id="h-nav"></div><div id="h-err"></div>
      <div class="bal"><span class="big num"><span class="odo" id="odo"></span></span><span id="h-paper"></span></div>
      <div class="today num" id="h-today"></div>
      <div class="chart"><canvas id="h-chart"></canvas><div class="empty hide" id="h-chart-empty"></div></div>
      <div class="ranges">${RANGES.map(r => `<button data-range="${r}">${r}</button>`).join("")}</div>
      <div class="live" id="h-live" data-push="live"><img id="sa" alt=""><img id="sb" alt="" style="opacity:0"><div class="none hide" id="h-live-none"></div>
        <div class="tl" id="h-live-tl"></div><div class="tr" id="h-live-tr"></div></div>
      <div class="lastorder num" id="h-last"></div>
      <div class="sec"><h2 id="h-botsn"></h2></div><div class="carousel" id="h-bots"></div>
      <div class="sec"><h2>Activity</h2><button data-go="activity">See all</button></div><div id="h-act"></div></div>`;
    showFrame(true);
  }
  $("#h-nav").innerHTML = navbar(); $("#h-err").innerHTML = errRow();
  odometer($("#odo"), money(st.balance));
  $("#h-paper").innerHTML = paperPill();
  const tp = st.todayPct;
  $("#h-today").innerHTML = `<span class="${isNum(tp) && tp < 0 ? "down" : "up"}">${pct(tp)}</span><span class="muted">today</span>${isNum(st.nightMultiplier) ? `<span class="pill mult num">${st.nightMultiplier.toFixed(2)}×</span>` : ""}`;
  el.querySelectorAll("[data-range]").forEach(b => b.classList.toggle("on", b.dataset.range === range));
  const ch = S.chart?.[range]; const pts = ch?.points || [];
  $("#h-chart-empty").classList.toggle("hide", pts.length > 0);
  $("#h-chart-empty").textContent = !ch ? "Loading chart" : st.hasTrades ? "No balance points in this range" : "Waiting for the first trade";
  drawLine($("#h-chart"), pts, ch?.marks || [], pts.length ? (range === "LIVE" && isNum(st.nightStart?.balance) ? st.nightStart.balance : pts[0][1]) : null);
  liveLabels();
  const lo = st.lastOrder;
  $("#h-last").innerHTML = lo ? `<span>${lo.side === "buy" ? "Bought" : "Sold"} ${esc(lo.symbol)} · ${money(lo.usd)} · ${verifiedWord(lo)}</span>
      <span class="checks">${["screen", "api", "chain"].map(k => `<span class="ck ${lo.checks[k] === 1 ? "ok" : lo.checks[k] === 0 ? "no" : ""}" title="${k}">${lo.checks[k] === 1 ? "✓" : lo.checks[k] === 0 ? "×" : "·"}</span>`).join("")}</span>`
    : `<span>No orders yet</span><span class="checks"><span class="ck">·</span><span class="ck">·</span><span class="ck">·</span></span>`;
  const running = (st.bots || []).filter(b => b.status === "running").length;
  $("#h-botsn").textContent = `Bots · ${running} running`;
  const car = $("#h-bots"), sl = car.scrollLeft; car.innerHTML = BOTS.map(b => botCard(b, false)).join(""); car.scrollLeft = sl;
  rings(car);
  const rows = (S.activity?.rows || []).slice(0, 5);
  $("#h-act").innerHTML = rows.length ? `<div class="list">${rows.map(actRow).join("")}</div>` : `<div class="emptybox">${S.activity ? "Waiting for the first trade" : "Loading"}</div>`;
}
function verifiedWord(lo) {
  if (lo.status !== "done") return esc(lo.status);
  const c = lo.checks; if (c.screen === 1 && c.api === 1 && c.chain === 1) return "verified";
  if (c.screen === 0 || c.api === 0 || c.chain === 0) return "unverified";
  return lo.paper ? "paper" : "checking";
}
const rings = r => r.querySelectorAll("canvas[data-ring]").forEach(cv => drawRing(cv, cv.dataset.ring === "" ? null : +cv.dataset.ring, cv.dataset.col));

/* live screen: double-buffered screen.jpg, refreshed every SCREEN_MS */
let frameUrl = null, frameBusy = false;
async function showFrame(reuse) {
  const a = $("#sa"), b = $("#sb"); if (!a) return;
  if (reuse && frameUrl) { a.src = frameUrl; a.style.opacity = 1; b.style.opacity = 0; return; }
  if (frameBusy || !LINK) return; frameBusy = true;
  try {
    const bytes = await getFile("screen.jpg");
    const url = URL.createObjectURL(new Blob([bytes], {type: "image/jpeg"}));
    const vis = +a.style.opacity === 0 ? b : a, hid = vis === a ? b : a;
    hid.onload = () => { hid.style.opacity = 1; vis.style.opacity = 0; const old = frameUrl; frameUrl = url; setTimeout(() => old && old !== url && URL.revokeObjectURL(old), 400); const f = $("#full-img"); if (f) f.src = url; };
    hid.src = url; $("#h-live-none")?.classList.add("hide");
  } catch (e) {
    if (!frameUrl) { const n = $("#h-live-none"); if (n) { n.textContent = "No frame from the bot's computer yet"; n.classList.remove("hide"); } }
  } finally { frameBusy = false; }
}
function liveLabels() {
  const st = S.state; if (!st || !$("#h-live-tl")) return;
  const sc = st.screen || {}; const lf = sc.lastFrame;
  const fresh = isNum(lf) && Date.now() / 1000 - lf < LIVE_FRAME_S;
  $("#h-live-tl").innerHTML = sc.private ? `<span class="ldot grey"></span>Paused · private`
    : fresh ? `<span class="ldot"></span>Live · Bot's computer` : `<span class="ldot grey"></span>Last frame ${isNum(lf) ? hhmmss(lf) : "—"}`;
  const ln = st.lane;
  $("#h-live-tr").innerHTML = paperPill() + " " + (ln?.bot ? `<span style="color:${COLORS[ln.bot] || "#fff"}">${NAMES[ln.bot] || esc(ln.bot)} · ${esc(ln.action || "")}</span>` : `<span class="muted">Idle</span>`);
  if (!frameUrl && !sc.on && !isNum(lf)) { const n = $("#h-live-none"); if (n && n.classList.contains("hide") && !$("#sa").src) { n.textContent = "Bot's computer is not streaming"; n.classList.remove("hide"); } }
}

function renderBots(el) {
  if (!S.state) { el.innerHTML = skeletonList("Bots"); return; }
  el.innerHTML = `<div id="h-err">${errRow()}</div><div class="h1">Bots ${paperPill()}</div>${BOTS.map(b => botCard(b, true)).join("")}`; rings(el);
}
function renderActivity(el) {
  if (!S.state || !S.activity) { el.innerHTML = skeletonList("Activity"); return; }
  const rows = S.activity.rows || [];
  el.innerHTML = `<div id="h-err">${errRow()}</div><div class="h1">Activity ${paperPill()}</div>` + (rows.length ? `<div class="list">${rows.map(actRow).join("")}</div>` : `<div class="emptybox">Nothing yet tonight</div>`);
}
const GROUPS = [["scanner", "Scanner"], ["analyst", "Analyst"], ["gate", "Analyst · gate"], ["social", "Analyst · social"], ["brain", "Brain"], ["executor", "Executor"], ["risk", "Risk"], ["browser", "Executor · browser"], ["copy_picks", "Copy picks · filters"], ["copy", "Copy on desk"], ["desk", "Desk"]];

function copyPicksRoutineOk(hhmm) {
  return ["03:30", "09:30", "15:30", "21:30"].includes(hhmm);
}
async function saveCopyPicks(patch) {
  /* Plan B sends no setting from the app (no public API): the owner sends it on Telegram, the desk logs who=me. */
  const [k, v] = Object.entries(patch)[0];
  toast("Use Telegram: set " + k.replace(/\./g, " ") + " to " + v);
  return false;
}
function copyPicksBlock(a) {
  const lists = a.copyPicks || [];
  const ev = a.copyPicksEvery || "off";
  const tm = a.copyPicksTime || "21:30";
  const freq = [["off", "Off"], ["24h", "Every 24h"], ["12h", "12h"], ["6h", "6h"]];
  const compat = copyPicksRoutineOk(tm);
  const note = !compat
    ? "Horário diferente de 21:30 precisa de ajuste na rotina"
    : (ev === "off" ? "Rotina desligada. Horário " + esc(tm) + " (03:30, 09:30, 15:30, 21:30)."
                    : "A rotina dispara nos horários compatíveis com " + esc(tm) + " (03:30, 09:30, 15:30, 21:30).");
  const freqRow = `<div class="list" id="copy-picks-controls"><div class="set"><div class="seg">${freq.map(([k, lab]) => `<button type="button" data-cp-every="${k}" class="${ev === k ? "on" : ""}">${lab}</button>`).join("")}</div>
    <div class="top" style="margin-top:10px"><span>Time</span><input type="text" id="cp-time" value="${esc(tm)}" inputmode="numeric" placeholder="21:30" maxlength="5" aria-label="copy_picks.time" style="width:88px;text-align:center;background:var(--card2);color:#fff;border:0;border-radius:8px;padding:6px 8px;font:15px var(--textf)"></div>
    <div class="note" id="cp-note">${note}</div></div></div>`;
  if (!lists.length) return freqRow + `<div class="emptybox">No copy picks list yet</div>`;
  const tr = lists[0].traders || [];
  const onN = tr.filter(t => t.copy_on_desk).length, mx = a.copyMax || 2;
  const copyNote = `<div class="note" id="copy-note" style="padding:0 4px 8px">Copy on desk · off by default · ${onN}/${mx} on · ${a.copySizeFactor === 0.5 || a.copySizeFactor == null ? "half" : esc(String(a.copySizeFactor)) + "×"} size · ${esc(String(a.copyDelayS ?? 30))} s after them · own stop -${esc(String(a.copyStopPct ?? 25))}%</div>`;
  const cards = copyNote + tr.map(copyPicksCard).join("");
  const hist = lists.map((l, i) => {
    const names = (l.traders || []).map(t => t.handle).join(", ") || "—";
    return `<div class="row"><div class="mid"><div class="t">${i === 0 ? "Today" : brtShort(l.ts)}</div><div class="st">${esc(names)}</div></div></div>`;
  }).join("");
  return freqRow + cards + (lists.length ? `<div class="group">Last ${lists.length} list${lists.length === 1 ? "" : "s"}</div><div class="list">${hist}</div>` : "");
}
function copyPicksCard(t) {
  const buy = t.last_buy || null;
  const label = buy ? (buy.label || buy.symbol || buy.name || "coin") : "none in the last 25 swaps";
  const at = buy && buy.mcap_text ? " at " + buy.mcap_text : "";
  let buyRow;
  if (!buy || !buy.mint) buyRow = `<div class="st">last buy: ${esc(label)}</div>`;
  else if (t.last_buy_url) buyRow = `<a class="st" href="${esc(t.last_buy_url)}" target="_blank" rel="noopener noreferrer" style="color:#fff">last buy: ${esc(label)}${esc(at)}</a>`;
  else buyRow = `<div class="st">last buy: ${esc(label)}${esc(at)}${t.open_fomo_url ? ` · <a href="${esc(t.open_fomo_url)}" target="_blank" rel="noopener noreferrer">Open FOMO</a>` : ""}</div>`;
  const profile = t.profile_url ? `<a class="btn fill" href="${esc(t.profile_url)}" target="_blank" rel="noopener noreferrer">Profile</a>` : "";
  return `<div class="fcard">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px">
      <div class="t">${esc(t.handle || "")}</div>
      <div style="display:flex;align-items:center;gap:8px"><span class="st" style="white-space:nowrap">Copy on desk</span>
      <button type="button" class="switch${t.copy_on_desk ? " on" : ""}" role="switch" aria-checked="${t.copy_on_desk ? "true" : "false"}" aria-label="Copy on desk ${esc(t.handle || "")}" data-copy-id="${esc(t.id || "")}" data-copy-handle="${esc(t.handle || "")}" style="border:0"></button></div>
    </div>
    <div style="margin:8px 0 6px"><span class="up num">7d ${esc(usdSigned(t.pnl_7d))}</span> <span class="up num" style="margin-left:10px">30d ${esc(usdSigned(t.pnl_30d))}</span></div>
    <div class="st">${isNum(t.trades) ? t.trades : "—"} trades · last trade ${esc(agoTs(t.last_trade_ts))}</div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px">${profile}${buyRow}</div>
  </div>`;
}

function renderAccount(el) {
  const a = S.account, st = S.state;
  if (!st || !a) { el.innerHTML = skeletonList("Account"); return; }
  const sets = S.settings?.settings || [];
  const groups = GROUPS.map(([p, label]) => [p, label, sets.filter(s => s.key.startsWith(p + ".") && s.key !== "copy_picks.every" && s.key !== "copy_picks.time")]).filter(g => g[2].length);
  const other = sets.filter(s => !GROUPS.some(([p]) => s.key.startsWith(p + ".")));
  if (other.length) groups.push(["other", "Other", other]);
  el.innerHTML = `<div id="h-err">${errRow()}</div><div class="h1">Account ${paperPill()}</div>
  <div class="list"><div class="row"><div class="mid"><div class="t">Mode</div><div class="st">LIVE stays off on this desk</div></div></div>
    <div class="set"><div class="seg"><button class="${a.mode === "PAPER" ? "on" : ""}" disabled>PAPER</button><button class="${a.mode === "LIVE" ? "on" : ""}" disabled>LIVE</button></div>
    <div class="note">Send "live" on Telegram, then type LIVE · refused until STEP 15</div></div>
    <div class="row"><div class="mid"><div class="t">Cash</div><div class="st">Paper start cash</div></div><div class="rv num">${money(a.paperStartCash)}</div></div>
    <div class="row"><div class="mid"><div class="t">Balance now</div></div><div class="rv num">${money(st.balance)}</div></div></div>
  <div class="list">
    ${a.profile ? `<a class="row" href="${esc(a.profile)}" target="_blank" rel="noopener noreferrer"><div class="mid"><div class="t">Your FOMO profile</div><div class="st">@${esc(a.handle || "")}</div></div><div class="rv faint">›</div></a>` : ""}
    ${a.signup ? `<button class="row" style="width:100%;text-align:left" id="invite"><div class="mid"><div class="t">Invite a friend</div><div class="st">Share your FOMO invite link</div></div><div class="rv faint">›</div></button>` : ""}</div>
  <div class="group">Notifications</div>
  <div class="list"><div class="row"><div class="mid"><div class="t">Pushes</div><div class="st">Telegram only (plan B) · web push N/A</div></div><div class="rv ${a.telegram ? "up" : "muted"}">${a.telegram ? "Telegram · connected" : "Telegram · not connected"}</div></div>
    <div class="row"><div class="mid"><div class="t">Send test push</div><div class="st">Send "status" on Telegram · the desk answers there</div></div><button class="btn fill off">Send</button></div>
    <div class="row"><div class="mid"><div class="t">Watch in Grok Bot</div><div class="st">Opens your own computer preview · not available on plan B</div></div><button class="btn fill off">Open</button></div></div>
  <div class="group">Copy picks</div>
  <div id="copy-picks">${copyPicksBlock(a)}</div>
  ${groups.map(([p, label, list]) => `<div class="group" id="g-${p}">${label}</div><div class="list">${list.map(setRow).join("")}<div class="note" style="padding:0 14px 10px">Telegram: set ${esc(list[0].key.split(".")[0])} ${esc(setLabel(list[0]))} to &lt;value&gt;</div></div>`).join("") || (S.settings ? "" : '<div class="sk" style="height:200px;border-radius:16px"></div>')}
  ${S.settings ? changesBlock() : ""}
  <div class="note" style="margin-bottom:24px">Settings are read-only here on plan B. Change one on Telegram: set &lt;setting&gt; to &lt;value&gt; (e.g. set stop to -20%).</div>`;
  const inv = $("#invite"); if (inv) inv.onclick = async () => {
    try { if (navigator.share) { await navigator.share({title: "FOMO", url: a.signup}); return; } } catch (e) { if (e.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(a.signup); toast("Link copied"); } catch (e) { toast("Copy failed"); }
  };
  if (pendingScroll) { const g = $("#g-" + pendingScroll); pendingScroll = null; if (g) g.scrollIntoView(); }
  wireCopyPicksControls(a);
}
async function saveCopySwitch(t, on) {
  /* Plan B sends no switch from the app (no public API): Telegram "copy <handle> on|off" (max refusal also there). */
  toast("Use Telegram: copy " + t.handle + (on ? " on" : " off"));
  return false;
}
function wireCopyPicksControls(a) {
  const tr = (a.copyPicks && a.copyPicks[0] && a.copyPicks[0].traders) || [];
  document.querySelectorAll("[data-copy-id]").forEach(b => b.onclick = async () => {
    const t = tr.find(x => String(x.id) === b.dataset.copyId); if (!t) return;
    const on = !t.copy_on_desk, mx = a.copyMax || 2;
    const others = tr.filter(x => x.copy_on_desk && x !== t).map(x => x.handle);
    if (on && others.length >= mx) { toast(`Copy refused: ${others.length} traders already on copy (${others.join(", ")}). Max is ${mx}. Turn one off first.`); return; }
    if (await saveCopySwitch(t, on)) { t.copy_on_desk = on; render(); }
  });
  document.querySelectorAll("[data-cp-every]").forEach(b => b.onclick = async () => {
    const v = b.dataset.cpEvery;
    if (v === (a.copyPicksEvery || "off")) return;
    if (await saveCopyPicks({"copy_picks.every": v})) { a.copyPicksEvery = v; render(); }
  });
  const inp = $("#cp-time");
  if (inp) inp.onchange = async () => {
    const v = inp.value;
    if (!v || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) { toast("Time must be HH:MM"); inp.value = a.copyPicksTime || "21:30"; return; }
    if (v === (a.copyPicksTime || "21:30")) return;
    if (await saveCopyPicks({"copy_picks.time": v})) { a.copyPicksTime = v; render(); }
    else { inp.value = a.copyPicksTime || "21:30"; }
  };
}
let pendingScroll = null;
function setLabel(s) { return s.key.split(".").slice(1).join(" ").replace(/_/g, " "); }
function fmtSet(s, v) {
  if (typeof v === "boolean") return v ? "on" : "off";
  if (Array.isArray(v)) return v.join(", ") || "none";
  if (s.key === "desk.withdraw_address") return v ? "set" : "not set";
  if ((s.key === "risk.stop_pct" || s.key === "copy.stop_pct") && isNum(v)) return "-" + v + "%";
  return v === "" || v == null ? "—" : String(v);
}
function setRow(s) {
  const v = s.value, nm = setLabel(s);
  if (s.type === "number" && isNum(s.min) && isNum(s.max) && isNum(v))
    return `<div class="set"><div class="top"><span>${esc(nm)}</span><b class="num">${esc(fmtSet(s, v))}</b></div>
      <input type="range" min="${s.min}" max="${s.max}" step="any" value="${v}" disabled aria-label="${esc(nm)}">
      <div class="rng num"><span>${esc(s.min)}</span><span>${s.key === "risk.stop_pct" ? "stop is stored as a positive number" : ""}</span><span>${esc(s.max)}</span></div></div>`;
  return `<div class="set"><div class="top"><span>${esc(nm)}</span><b class="num" style="text-align:right;max-width:60%;word-break:break-all">${esc(fmtSet(s, v))}</b></div>${s.options ? `<div class="rng"><span>${esc(s.options.join(" · "))}</span></div>` : ""}</div>`;
}
function changesBlock() {
  const ch = S.settings?.changes || [];
  if (!ch.length) return `<div class="group">Recent changes</div><div class="emptybox">No changes yet</div>`;
  const f = x => Array.isArray(x) ? x.join(", ") : typeof x === "boolean" ? (x ? "on" : "off") : x === "" || x == null ? "—" : String(x);
  return `<div class="group">Recent changes</div><div class="list">${ch.map(c => `<div class="row"><div class="mid"><div class="t">${esc(c.key.replace(".", " · ").replace(/_/g, " "))}</div>
    <div class="st num">${esc(f(c.old))} → ${esc(f(c.new))} · ${esc(c.who)}${c.note ? " · " + esc(c.note) : ""} · ${new Date(c.ts * 1000).toLocaleString("en-GB", {day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit"})}</div></div></div>`).join("")}</div>`;
}

function renderCoin(el, m) {
  const c = S.coin[m];
  const head = `<div class="nav"><button class="back" data-back>‹ Back</button></div>`;
  if (!c || (c._err && !c.mint)) { el.innerHTML = head + errRow() + (c?._err ? `<div class="emptybox">This coin's file is not published (only the last 24h are)</div>` : `<div class="sk" style="height:34px;width:60%"></div><div class="sk" style="height:48px;width:70%;margin:12px 0"></div><div class="sk" style="height:220px"></div>`); return; }
  const pos = c.position, sh = c.shield || {};
  el.innerHTML = head + errRow() + `<div class="coinhead"><h1>${esc(c.name || c.symbol || m.slice(0, 6))}</h1>${paperPill()}</div>
    <div class="muted" style="display:flex;align-items:center;gap:8px;margin-top:4px">${esc(c.symbol || m.slice(0, 6))} · ${esc(c.chain || "Solana")} · ${age(c.ageMin)}
      ${sh.audited ? `<button class="chip ${sh.pass === 8 ? "" : "bad"}" data-push="audit" data-m="${esc(m)}">🛡 ${sh.pass}/8</button>` : `<span class="chip bad">not audited</span>`}</div>
    <div class="price num">${price(c.price)}</div>
    <div class="num ${isNum(c.sinceEntryPct) && c.sinceEntryPct < 0 ? "down" : "up"}" style="font-weight:600">${isNum(c.sinceEntryPct) ? (c.sinceEntryPct >= 0 ? "▲ " : "▼ ") + Math.abs(c.sinceEntryPct).toFixed(2) + "% since entry" : '<span class="muted">No entry</span>'}</div>
    <div class="chart" style="height:200px;margin-top:10px"><canvas id="c-chart"></canvas><div class="empty ${c.candles?.length ? "hide" : ""}">No 1-minute prices yet</div></div>
    <div class="stats"><div class="stat"><div class="k">Market cap</div><div class="v num">${compact(c.marketCap)}</div></div>
      <div class="stat"><div class="k">Liquidity</div><div class="v num">${compact(c.liquidity)}</div></div>
      <div class="stat"><div class="k">Holders</div><div class="v num">${isNum(c.holders) ? c.holders.toLocaleString("en-US") : "—"}</div></div></div>
    <div class="list"><div class="row"><div class="mid"><div class="t">${pos ? `Your position · ${money(pos.size_usd)} in · Executor` : "No position"}</div>
      ${pos ? `<div class="st num">entry ${price(pos.entry_price)} · stop ${price(pos.stop_price)}${pos.closed_at ? " · closed" : ""}</div>` : ""}</div></div></div>
    <div class="btns"><a class="btn blue" href="${esc(c.link)}" target="_blank" rel="noopener noreferrer">Open on FOMO</a>
      <button class="btn fill" id="sellnow">Sell now</button></div>`;
  drawCandles($("#c-chart"), c.candles || [], c.exitPrice);
  $("#sellnow").onclick = () => sellSheet(c);
}
function sellSheet(c) {
  const o = document.createElement("div"); o.className = "overlay";
  o.innerHTML = `<div class="sheet"><div class="grab"></div><div style="font-weight:600;font-size:17px;margin-bottom:12px">Sell ${esc(c.symbol || c.name || "")}</div>
    <div class="seg" id="pcts">${["25%", "50%", "100%"].map((p, i) => `<button class="${i === 2 ? "on" : ""}">${p}</button>`).join("")}</div>
    <button class="btn red off" style="width:100%;margin-top:14px">Confirm sell</button>
    <div class="note" style="text-align:center">${c.position && !c.position.closed_at ? "" : "No open position · "}${TG}: send "sell ${esc(c.symbol || "X")} 25|50|100", then yes</div>
    <button class="btn fill" style="width:100%;margin-top:10px" data-close>Cancel</button></div>`;
  o.onclick = e => { if (e.target === o || e.target.closest("[data-close]")) o.remove(); const b = e.target.closest("#pcts button"); if (b) { o.querySelectorAll("#pcts button").forEach(x => x.classList.toggle("on", x === b)); } };
  document.body.appendChild(o);
}
const beamDone = new Set();
function renderAudit(el, m) {
  const a = S.audit[m];
  const head = `<div class="nav"><button class="back" data-back>‹ Back</button></div>`;
  if (!a || (a._err && !a.mint)) { el.innerHTML = head + errRow() + (a?._err ? `<div class="emptybox">This audit is not published (only the last 24h are)</div>` : `<div class="sk" style="height:200px;width:180px;margin:18px auto"></div>` + '<div class="sk" style="height:300px;border-radius:16px"></div>'); return; }
  const L = {}; (a.layers || []).forEach(l => L[l.n] = l);
  const sc = a.score; const soc = sc?.social;
  const anim = !RM && !beamDone.has(m); beamDone.add(m);
  el.innerHTML = head + errRow() + `<div class="coinhead"><h1>${esc(symOf(m))}</h1>${paperPill()}${isNum(sc?.score) ? `<span class="chip ${sc.score >= 70 ? "" : "bad"} num">score ${sc.score}</span>` : ""}</div>
    <div class="discs">${[1, 2, 3, 4, 5, 6, 7, 8].map(n => `<i class="disc ${anim ? "" : cls(L[n])}" data-n="${n}" style="top:${(n - 1) * 24}px;opacity:${1 - (n - 1) * 0.04}"></i>`).join("")}${anim ? '<i class="beam"></i>' : ""}</div>
    <div class="list">${[1, 2, 3, 4, 5, 6, 7, 8].map(n => { const l = L[n]; return `<div class="row lrow"><div class="ic ${anim ? "" : cls(l)}" data-l="${n}">${l ? (l.pass === true ? "✓" : l.pass === false ? "×" : "·") : "·"}</div>
      <div class="mid"><div class="t">${esc(l?.name || "Layer " + n)}</div><div class="st">${esc(l?.source || "not read")}</div></div><div class="rv num">${esc(l?.value ?? "—")}</div></div>`; }).join("")}
    <div class="row"><div class="mid"><div class="t">${soc && typeof soc === "object" ? `Social +${sc.social_pts ?? 0} · ${soc.u15 ?? "—"} accounts in 15m · ${soc.smart ?? "—"} top traders hold` : "Social: off"}</div></div></div></div>
    ${a.link ? `<div class="btns"><a class="btn blue" href="${esc(a.link)}" target="_blank" rel="noopener noreferrer">Open on FOMO</a></div>` : ""}`;
  if (anim) [1, 2, 3, 4, 5, 6, 7, 8].forEach(n => setTimeout(() => { const d = el.querySelector(`.disc[data-n="${n}"]`), i = el.querySelector(`[data-l="${n}"]`); if (d) d.className = "disc " + cls(L[n]); if (i) i.className = "ic " + cls(L[n]); }, 150 + n * 270));
}
const cls = l => !l ? "" : l.pass === true ? "ok" : l.pass === false ? "no" : "";

function renderLive(el) {
  const st = S.state || {}; const coin = st.lane?.mint ? {link: st.lane.link, sym: st.lane.symbol} : st.lastOrder ? {link: st.lastOrder.link, sym: st.lastOrder.symbol} : null;
  el.innerHTML = `<div class="full"><div class="bar2"><button class="back" data-back>‹ Done</button><span class="muted num" id="full-lbl"></span>${paperPill()}</div>
    <div class="stage" id="stage">${frameUrl ? `<img id="full-img" src="${frameUrl}" alt="Bot's computer">` : '<div class="muted">No frame yet</div>'}</div>
    <div class="foot">${coin?.link ? `<a class="btn blue" style="flex:1" href="${esc(coin.link)}" target="_blank" rel="noopener noreferrer">Open on FOMO · ${esc(coin.sym || "")}</a>` : `<span class="btn fill off" style="flex:1">No coin on screen</span>`}</div></div>`;
  const lf = st.screen?.lastFrame; $("#full-lbl").textContent = isNum(lf) ? "Last frame " + hhmmss(lf) : "";
  pinch($("#stage"), $("#full-img"));
}
function pinch(stage, img) {
  if (!img) return; let s = 1, x = 0, y = 0, d0 = 0, s0 = 1, p0 = null;
  const apply = () => img.style.transform = `translate(${x}px,${y}px) scale(${s})`;
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  stage.addEventListener("touchstart", e => { if (e.touches.length === 2) { d0 = dist(e.touches); s0 = s; } else p0 = {x: e.touches[0].clientX - x, y: e.touches[0].clientY - y}; }, {passive: true});
  stage.addEventListener("touchmove", e => { if (e.touches.length === 2 && d0) { s = Math.max(1, Math.min(5, s0 * dist(e.touches) / d0)); } else if (p0 && s > 1) { x = e.touches[0].clientX - p0.x; y = e.touches[0].clientY - p0.y; } apply(); }, {passive: true});
  stage.addEventListener("touchend", () => { d0 = 0; if (s <= 1) { x = y = 0; apply(); } }, {passive: true});
  stage.addEventListener("dblclick", () => { s = s > 1 ? 1 : 2.5; x = y = 0; apply(); });
}
function renderSearch(el) {
  el.innerHTML = `<div class="search"><div style="display:flex;gap:8px;align-items:center"><input id="q" placeholder="Name, symbol or mint" autocomplete="off" autocapitalize="off"><button class="back" data-back>Cancel</button></div><div id="res" style="margin-top:12px"></div></div>`;
  const q = $("#q"), res = $("#res");
  const draw = () => {
    const t = q.value.trim().toLowerCase(); const all = S.coins?.coins || [];
    const hits = t ? all.filter(c => [c.name, c.symbol, c.mint].some(v => v && v.toLowerCase().includes(t))).slice(0, 30) : all.filter(c => c.file).slice(0, 15);
    res.innerHTML = hits.length ? `<div class="list">${hits.map(c => `<div class="row" ${c.file ? `data-push="coin" data-m="${esc(c.mint)}"` : ""}><div class="mid"><div class="t">${esc(c.symbol || c.name || c.mint.slice(0, 6))}</div><div class="st">${c.name ? esc(c.name) + " · " : ""}${esc(c.mint.slice(0, 4) + "…" + c.mint.slice(-4))}</div></div>${c.link ? `<a class="fomo" href="${esc(c.link)}" target="_blank" rel="noopener noreferrer" data-stop>Open on FOMO</a>` : ""}</div>`).join("")}</div>`
      : `<div class="emptybox">${S.coins ? (t ? "No coin matches" : "No coins tonight yet") : "Loading"}</div>`;
  };
  q.oninput = draw; draw(); setTimeout(() => q.focus(), 50);
}
function renderBell(el) {
  const rows = S.pushes?.rows || [];
  if (rows.length) localStorage.setItem("desk.seenPush", String(rows[0].id));
  el.innerHTML = `<div class="nav"><button class="back" data-back>‹ Back</button></div><div class="h1">Notifications</div>
    <div class="note" style="margin:-6px 0 12px">Pushes go to Telegram (plan B). This is the desk's push log.</div>` +
    (rows.length ? `<div class="list">${rows.map(r => `<div class="row"><div class="ic" style="background:${COLORS[r.bot] || "#8e8e93"}">${esc((NAMES[r.bot] || "G")[0])}</div><div class="mid"><div class="t">${esc(r.text)}</div><div class="st">Grok Bot · ${hhmm(r.ts)}</div>${r.link ? `<a class="fomo" href="${esc(r.link)}" target="_blank" rel="noopener noreferrer">Open on FOMO</a>` : ""}</div></div>`).join("")}</div>`
      : `<div class="emptybox">${S.pushes ? "No notifications yet" : "Loading"}</div>`);
}
function renderPaste(el) {
  el.innerHTML = `<div class="nav"><span class="title">Grok Bot</span></div><div class="h1">Open your desk</div>
   <div class="pastebox"><p class="muted">This app needs your private phone link (it holds the key). Paste it here once; it stays on this phone only.</p>
   <textarea id="paste" placeholder="Paste your phone link" autocapitalize="off" autocomplete="off" spellcheck="false"></textarea>
   <button class="btn blue" style="width:100%;margin-top:12px" id="pasteok">Open desk</button><p class="note" id="pmsg"></p></div>`;
  $("#pasteok").onclick = () => { const l = readLink($("#paste").value.trim()); if (!l) { $("#pmsg").textContent = "That is not a desk phone link."; return; }
    LINK = l; try { localStorage.setItem("desk.link", JSON.stringify(l)); } catch (e) {} $("#paste").value = ""; render(true); poll(); };
}

/* ---------- render loop ---------- */
const root = () => $("#view");
function render(first) {
  const el = root();
  $("#tabbar").classList.toggle("hide", !LINK);
  if (!LINK) { renderPaste(el); return; }
  const top = stack[stack.length - 1];
  document.querySelectorAll("#tabbar button").forEach(b => b.classList.toggle("on", b.dataset.go === route.tab));
  if (top) {
    if (top.v === "search") { if (first) renderSearch(el); return; }
    if (top.v === "live") { if (first) renderLive(el); else { const lf = S.state?.screen?.lastFrame; const l = $("#full-lbl"); if (l) l.textContent = isNum(lf) ? "Last frame " + hhmmss(lf) : ""; } return; }
    ({coin: renderCoin, audit: renderAudit, bell: renderBell})[top.v](el, top.m); return;
  }
  ({home: renderHome, bots: renderBots, activity: renderActivity, account: renderAccount})[route.tab](el, first);
}
document.addEventListener("click", e => {
  const t = e.target.closest("[data-go],[data-push],[data-back],[data-range],[data-settings]");
  if (e.target.closest("[data-stop]") || e.target.closest("a[href]")) return;
  if (!t) return;
  if (t.dataset.back !== undefined) return back();
  if (t.dataset.go) return go(t.dataset.go);
  if (t.dataset.range) { range = t.dataset.range; localStorage.setItem("desk.range", range); chartAnim.key = null; return render(); }
  if (t.dataset.settings) { pendingScroll = ({scanner: "scanner", analyst: "analyst", brain: "brain", executor: "executor", risk: "risk"})[t.dataset.settings]; return go("account"); }
  if (t.dataset.push) return push(t.dataset.push, t.dataset.m);
});
function toast(t) { const d = document.createElement("div"); d.className = "toast"; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), Math.max(1800, String(t).length * 45)); }
setInterval(() => {   // error-row countdown + live label age, once a second
  if (S.state && !failing && stale()) failing = true;
  const e = $("#err"); if (e) e.outerHTML = errRow(); else if (failing && $("#h-err")) $("#h-err").innerHTML = errRow();
  if (!stack.length && route.tab === "home") liveLabels();
}, 1000);
setInterval(() => { if (!stack.length && route.tab === "home" && !document.hidden) showFrame(false); }, SCREEN_MS);
document.addEventListener("visibilitychange", () => { if (!document.hidden && LINK) { poll(); showFrame(false); } });
addEventListener("resize", () => render());
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
document.getElementById("tabbar").innerHTML = [["home", "Home"], ["bots", "Bots"], ["activity", "Activity"], ["account", "Account"]].map(([k, n]) => `<button data-go="${k}">${IC[k]}<span>${n}</span></button>`).join("");
render(true);
if (LINK) { poll(); setTimeout(() => showFrame(false), 300); }
