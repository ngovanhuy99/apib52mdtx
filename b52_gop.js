const Fastify = require("fastify");
const WebSocket = require("ws");

const fastify = Fastify({ logger: false });
const PORT = process.env.PORT || 3000;
const WS_URL = "wss://minybordergs.weskb5gams.net/websocket";
const RECONNECT_MS = 5000;

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36",
  "Origin": "https://i.b52.club",
  "Host": "minybordergs.weskb5gams.net",
  "Pragma": "no-cache",
  "Cache-Control": "no-cache",
};

// Mỗi bàn dùng token riêng như 2 file gốc
const TOKEN_THUONG = process.env.TOKEN_THUONG || "13-399d58192f4e318dd0d708781586c649";
const TOKEN_MD5 = process.env.TOKEN_MD5 || "13-3493d034a36065685cf0d71ba81e7640";

// ===== Dữ liệu =====
const banThuong = {
  phien: null,
  xuc_xac_1: null,
  xuc_xac_2: null,
  xuc_xac_3: null,
  tong: null,
  ket_qua: null,
  md5: null,
  id: "@NguyenTung2907 | MD5 B52",
};

const banMD5 = {
  id: "NguyenTubg2907",
  sid: null,
  ket_qua: "",
  md5: "",
  du_doan: "",
  pattern: "",
  sid_tiep_theo: null,
  md5_tiep_theo: null,
};

const patternHistory = [];

// Lưu ý: công thức này KHÔNG dự đoán được kết quả, chỉ là ~50/50
function predictFromMD5(md5) {
  let sum = 0;
  for (const c of md5) {
    sum += c >= "0" && c <= "9" ? Number(c) : c.charCodeAt(0);
  }
  return sum % 2 === 0 ? "Tài" : "Xỉu";
}

const hasDice = (o) => [o.d1, o.d2, o.d3].every((v) => typeof v === "number");

// ===== Xử lý message =====
function onBanThuong(d) {
  if (!Array.isArray(d.htr)) return;
  const latest = d.htr[d.htr.length - 1];
  if (!latest || !latest.sid || !hasDice(latest)) return;

  const tong = latest.d1 + latest.d2 + latest.d3;
  Object.assign(banThuong, {
    phien: latest.sid,
    xuc_xac_1: latest.d1,
    xuc_xac_2: latest.d2,
    xuc_xac_3: latest.d3,
    tong,
    ket_qua: tong <= 10 ? "XỈU" : "TÀI",
    md5: d.md5 || banThuong.md5,
  });
}

function onBanMD5(d) {
  if (d.cmd === 2005 && typeof d.md5 === "string") {
    banMD5.sid_tiep_theo = d.sid;
    banMD5.md5_tiep_theo = d.md5;
    banMD5.du_doan = predictFromMD5(d.md5);
  }

  if (d.cmd === 2006 && hasDice(d)) {
    const tong = d.d1 + d.d2 + d.d3;
    patternHistory.push(tong >= 11 ? "t" : "x");
    if (patternHistory.length > 10) patternHistory.shift();

    banMD5.sid = d.sid;
    banMD5.ket_qua = `${d.d1}-${d.d2}-${d.d3} = ${tong} (${tong >= 11 ? "Tài" : "Xỉu"})`;
    banMD5.md5 = d.md5;
    banMD5.pattern = patternHistory.join("");
  }
}

// ===== Kết nối WebSocket (tự reconnect) =====
function connect({ name, token, onData, startCmds = [], pollCmd, keepAlive }) {
  const ws = new WebSocket(WS_URL, { headers: HEADERS });
  const timers = [];
  let counter = 1;

  const send = (msg) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  };

  ws.on("open", () => {
    console.log(`[✅] ${name} đã kết nối`);
    send([1, "MiniGame", "", "", { agentId: "1", accessToken: token, reconnect: false }]);
    timers.push(setTimeout(() => startCmds.forEach(send), 500));
    if (pollCmd) timers.push(setInterval(() => send(pollCmd), 5000));
    if (keepAlive) timers.push(setInterval(() => send(["7", "MiniGame", "1", counter++]), 3000));
  });

  ws.on("message", (data) => {
    try {
      const json = JSON.parse(data);
      if (Array.isArray(json) && json[1] && typeof json[1] === "object") onData(json[1]);
    } catch (e) {
      console.error(`[${name}] Lỗi JSON:`, e.message);
    }
  });

  ws.on("close", () => {
    timers.forEach(clearTimeout); // xoá cả timeout lẫn interval
    console.log(`[❌] ${name} mất kết nối, thử lại sau ${RECONNECT_MS / 1000}s`);
    setTimeout(() => connect({ name, token, onData, startCmds, pollCmd, keepAlive }), RECONNECT_MS);
  });

  ws.on("error", (e) => console.error(`[${name}] ${e.message}`));
}

connect({
  name: "Bàn thường",
  token: TOKEN_THUONG,
  onData: onBanThuong,
  pollCmd: [6, "MiniGame", "taixiuKCBPlugin", { cmd: 2000 }],
});

connect({
  name: "Bàn MD5",
  token: TOKEN_MD5,
  onData: onBanMD5,
  startCmds: [
    [6, "MiniGame", "taixiuPlugin", { cmd: 1005 }],
    [6, "MiniGame", "lobbyPlugin", { cmd: 10001 }],
  ],
  keepAlive: true,
});

// ===== API =====
fastify.get("/", async () => ({
  message: "✅ Server B52 đang chạy!",
  api: "/api/b52",
}));

fastify.get("/api/b52", async () => ({ ban_thuong: banThuong, ban_md5: banMD5 }));

// Giữ 2 đường dẫn cũ
fastify.get("/api/b52md5/mrtinhios", async () => banThuong);
fastify.get("/taixiu", async () => banMD5);

fastify
  .listen({ port: Number(PORT), host: "0.0.0.0" })
  .then(() => console.log("Server đang chạy tại PORT " + PORT))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
