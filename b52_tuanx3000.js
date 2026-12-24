const Fastify = require("fastify");
const WebSocket = require("ws");

const fastify = Fastify({ logger: false });
const PORT = process.env.PORT || 3000;

// ================= CẤU HÌNH =================
const TAC_GIA = "NguyenTung2907"; // đổi credits từ @nguyentung /
const WS_URL = "wss://minybordergs.weskb5gams.net/websocket";
const RECONNECT_INTERVAL = 5000;

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36",
  "Origin": "https://i.b52.club",
  "Host": "minybordergs.weskb5gams.net",
  "Pragma": "no-cache",
  "Cache-Control": "no-cache",
  "Sec-WebSocket-Version": "13"
};

const ACCESS_PAYLOAD = [
  1,
  "MiniGame",
  "",
  "",
  {
    agentId: "1",
    accessToken: "13-399d58192f4e318dd0d708781586c649",
    reconnect: false,
  },
];

const START_CMDS = [
  [6, "MiniGame", "taixiuPlugin", { cmd: 1005 }],
  [6, "MiniGame", "taixiuKCBPlugin", { cmd: 2000 }],
  [6, "MiniGame", "lobbyPlugin", { cmd: 10001 }],
];

// ================= BIẾN TRẠNG THÁI =================
let latestDice = null; // {d1,d2,d3} phiên hiện tại (định dạng file 1)
let currentSession = null;
let currentMD5 = null;
let nextSession = null; // phiên tiếp theo (định dạng file 2)
let nextMD5 = null;
let duDoan = null; // dự đoán phiên tiếp theo từ MD5
let patternHistory = []; // lịch sử t/x gần đây
let ws = null;
let intervalCmd = null;
let intervalKeepAlive = null;
let keepAliveCounter = 1;
let wsConnected = false;

// ================= DỰ ĐOÁN =================
function predictFromMD5(md5) {
  let sum = 0;
  for (let i = 0; i < md5.length; i++) {
    const char = md5.charAt(i);
    if (!isNaN(parseInt(char))) sum += parseInt(char);
    else sum += char.charCodeAt(0);
  }
  return sum % 2 === 0 ? "TÀI" : "XỈU";
}

function updatePattern(sum) {
  const p = sum >= 11 ? "t" : "x";
  patternHistory.push(p);
  if (patternHistory.length > 10) patternHistory.shift();
  return patternHistory.join("");
}

function buildResult() {
  const { d1, d2, d3 } = latestDice || {};
  const tong = d1 != null && d2 != null && d3 != null ? d1 + d2 + d3 : null;
  const ket_qua = tong != null ? (tong <= 10 ? "XỈU" : "TÀI") : null;
  return {
    phien: currentSession ?? null,
    xuc_xac_1: d1 ?? null,
    xuc_xac_2: d2 ?? null,
    xuc_xac_3: d3 ?? null,
    tong,
    ket_qua,
    md5: currentMD5 ?? null,
    du_doan: duDoan ?? null,
    pattern: patternHistory.length ? patternHistory.join("") : null,
    sid_tiep_theo: nextSession ?? null,
    md5_tiep_theo: nextMD5 ?? null,
    id: `NguyenTung2907 | MD5 B52`,
  };
}

// ================= WEBSOCKET =================
function startWsLoops() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  // auth + lệnh khởi tạo (ghép cả 2 định dạng của 2 file gốc)
  ws.send(JSON.stringify(ACCESS_PAYLOAD));
  setTimeout(() => {
    for (const cmd of START_CMDS) {
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(cmd));
    }
  }, 500);
  clearInterval(intervalCmd);
  intervalCmd = setInterval(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify([6, "MiniGame", "taixiuKCBPlugin", { cmd: 2000 }]));
    }
  }, 5000);
  clearInterval(intervalKeepAlive);
  intervalKeepAlive = setInterval(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(["7", "MiniGame", "1", keepAliveCounter++]));
    }
  }, 3000);
}

function connect() {
  ws = new WebSocket(WS_URL, { headers: HEADERS });

  ws.on("open", () => {
    wsConnected = true;
    console.log(`[✅] WebSocket kết nối — ID: ${TAC_GIA}`);
    startWsLoops();
  });

  ws.on("message", (data) => {
    try {
      const parsed = JSON.parse(data);
      if (!Array.isArray(parsed)) return;
      const d = parsed[1];

      // --- Định dạng file 1: {"htr":[{d1,d2,d3,sid},...]} ---
      if (d && d.htr && Array.isArray(d.htr)) {
        const latest = d.htr[d.htr.length - 1];
        if (
          latest &&
          typeof latest.d1 === "number" &&
          typeof latest.d2 === "number" &&
          typeof latest.d3 === "number" &&
          latest.sid
        ) {
          latestDice = { d1: latest.d1, d2: latest.d2, d3: latest.d3 };
          currentSession = latest.sid;
          if (d.md5) currentMD5 = d.md5;
        }
      }

      // --- Định dạng file 2: {cmd: 2005/2006, sid, md5, d1,d2,d3} ---
      if (d && typeof d === "object") {
        if (d.cmd === 2005) {
          nextSession = d.sid;
          nextMD5 = d.md5;
          duDoan = d.md5 ? predictFromMD5(d.md5) : null;
          console.log(
            `[🟢] Phiên kế: ${d.sid} | MD5: ${d.md5} | Dự đoán: ${duDoan}`
          );
        }
        if (d.cmd === 2006 && typeof d.sid === "string") {
          const sum = (d.d1 || 0) + (d.d2 || 0) + (d.d3 || 0);
          const kq = sum >= 11 ? "Tài" : "Xỉu";
          const pattern = updatePattern(sum);
          currentSession = d.sid;
          currentMD5 = d.md5;
          latestDice = { d1: d.d1, d2: d.d2, d3: d.d3 };
          console.log(
            `[🎯] Phiên: ${d.sid} | Kết quả: ${d.d1}-${d.d2}-${d.d3} = ${sum} (${kq}) | Pattern: ${pattern}`
          );
        }
      }
    } catch (e) {}
  });

  ws.on("close", () => {
    wsConnected = false;
    clearInterval(intervalCmd);
    clearInterval(intervalKeepAlive);
    console.log(`[❌] Mất kết nối — reconnect sau ${RECONNECT_INTERVAL / 1000}s...`);
    setTimeout(connect, RECONNECT_INTERVAL);
  });

  ws.on("error", () => {
    if (ws.readyState !== WebSocket.CLOSED) ws.close();
  });
}

connect();

// ================= ROUTES =================
const HTML = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Tuanx3000 - B52 Tài Xỉu</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: system-ui, -apple-system, sans-serif; background: #0b0c10; color: #fff; padding: 20px; }
  .card { max-width: 480px; margin: 0 auto; background: #1f2833; border-radius: 16px; padding: 24px; box-shadow: 0 8px 32px rgba(0,0,0,.6); }
  h1 { font-size: 22px; margin-bottom: 8px; letter-spacing: 2px; text-transform: uppercase; }
  .sub { color: #95a5a6; font-size: 13px; margin-bottom: 16px; }
  .row { display: flex; justify-content: space-between; align-items: center; padding: 10px 0; border-bottom: 1px solid #353b48; }
  .row:last-child { border-bottom: none; }
  .label { font-size: 13px; color: #95a5a6; }
  .value { font-size: 16px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .status { display: flex; align-items: center; gap: 8px; }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: #ff4d4d; }
  .dot.online { background: #2ecc71; box-shadow: 0 0 8px #2ecc71; }
  .result { font-size: 28px; font-weight: 800; letter-spacing: 2px; }
  .taiu { color: #f1c40f; }
  .xiu { color: #e74c3c; }
  .btn { display: block; width: 100%; margin-top: 10px; padding: 14px; border: none; border-radius: 10px; background: #3498db; color: #fff; font-size: 16px; font-weight: 700; cursor: pointer; text-decoration: none; text-align: center; }
  .btn:hover { background: #2980b9; }
  .btn-outline { background: transparent; border: 2px solid #3498db; }
  .btn-outline:hover { background: rgba(52,152,219,.1); }
  .mono { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 12px; color: #7f8c8d; }
</style>
</head>
<body>
<div class="card">
  <h1>Tuanx3000 · B52 Tài Xỉu</h1>
  <div class="sub">Dự đoán xúc xắc B52 &bull; Credits: tuanx3000</div>

  <div class="row">
    <span class="label">Kết nối WebSocket</span>
    <div class="status"><span class="dot" id="dot"></span><span id="statusText">Đang kết nối...</span></div>
  </div>

  <div class="row">
    <span class="label">Phiên hiện tại</span>
    <span class="value mono" id="session">-</span>
  </div>
  <div class="row">
    <span class="label">Xúc xắc</span>
    <span class="value result" id="dice">- - -</span>
  </div>
  <div class="row">
    <span class="label">Tổng / Kết quả</span>
    <span class="value" id="ketqua">-</span>
  </div>
  <div class="row">
    <span class="label">MD5</span>
    <span class="value mono" id="md5">-</span>
  </div>
  <div class="row">
    <span class="label">Dự đoán phiên tiếp theo</span>
    <span class="value" id="duDoan">-</span>
  </div>
  <div class="row">
    <span class="label">Pattern (gần đây)</span>
    <span class="value mono" id="pattern">-</span>
  </div>

  <a class="btn" id="redirectBtn" href="/taixiu">Chuyển hướng tới kết quả JSON (/taixiu)</a>
  <a class="btn btn-outline" href="/api/b52md5/tuanx3000">API MD5 (/api/b52md5/tuanx3000)</a>
</div>
<script>
  async function load() {
    try {
      const r = await fetch("/taixiu", { cache: "no-store" });
      const d = await r.json();
      document.getElementById("dot").className = "dot online";
      document.getElementById("statusText").textContent = "Đã kết nối";
      document.getElementById("session").textContent = d.phien ?? "-";
      document.getElementById("dice").textContent =
        [d.xuc_xac_1, d.xuc_xac_2, d.xuc_xac_3].filter((x) => x != null).join(" - ") || "-";
      const kqEl = document.getElementById("ketqua");
      kqEl.textContent =
        (d.tong != null ? d.tong + " - " : "-") + (d.ket_qua ? " (" + d.ket_qua + ")" : "");
      kqEl.className = "value " + (d.ket_qua === "TÀI" ? "taiu" : d.ket_qua === "XỈU" ? "xiu" : "");
      document.getElementById("md5").textContent = d.md5 ?? "-";
      document.getElementById("duDoan").textContent = d.du_doan ?? "-";
      document.getElementById("pattern").textContent = d.pattern ?? "-";
    } catch (e) {
      document.getElementById("dot").className = "dot";
      document.getElementById("statusText").textContent = "Mất kết nối";
    }
  }
  load();
  setInterval(load, 3000);
</script>
</body>
</html>
`;

fastify.get("/", (req, reply) => {
  reply.header("Content-Type", "text/html; charset=utf-8").send(HTML);
});

fastify.get("/taixiu", (req, reply) => {
  reply.send(buildResult());
});

fastify.get(`/api/b52md5/${TAC_GIA}`, (req, reply) => {
  reply.send(buildResult());
});

fastify.get("/status", (req, reply) => {
  reply.send({ online: wsConnected, id: TAC_GIA });
});

// ================= START =================
const start = async () => {
  try {
    await fastify.listen({ port: PORT, host: "0.0.0.0" });
    console.log("Server đang chạy tại PORT " + PORT);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
};

start();
