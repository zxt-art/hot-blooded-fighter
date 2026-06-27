const http = require("http");
const fs = require("fs");
const path = require("path");
const WebSocket = require("ws");

const PORT = process.env.PORT || 3456;
const CLIENT_DIR = path.join(__dirname, "client");

// ---- HTTP 静态文件服务器 ----
const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "application/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

const server = http.createServer((req, res) => {
  let filePath = path.join(CLIENT_DIR, req.url === "/" ? "/index.html" : req.url);
  const ext = path.extname(filePath);

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end("Not Found");
    } else {
      res.writeHead(200, { "Content-Type": mimeTypes[ext] || "application/octet-stream" });
      res.end(data);
    }
  });
});

// ---- WebSocket ----
const wss = new WebSocket.Server({ server });

console.log("====================================");
console.log("   🔥 热血格斗 Online 服务器已启动");
console.log(`   地址: http://localhost:${PORT}`);
console.log(`   WebSocket: ws://localhost:${PORT}`);
console.log("   按 Ctrl+C 停止");
console.log("====================================");

let queue = [];
let rooms = {};
let roomCounter = 1;

wss.on("connection", (ws) => {
  ws.playerId = `P${Date.now().toString(36)}`;
  ws.roomId = null;
  ws.isAlive = true;

  ws.send(JSON.stringify({ type: "connected", playerId: ws.playerId }));

  ws.on("message", (data) => {
    try {
      const msg = JSON.parse(data.toString());
      handleMessage(ws, msg);
    } catch (e) {}
  });

  ws.on("close", () => {
    queue = queue.filter((q) => q !== ws);
    if (ws.roomId && rooms[ws.roomId]) {
      const room = rooms[ws.roomId];
      const opponent = room.players.find((p) => p !== ws);
      if (opponent && opponent.readyState === WebSocket.OPEN) {
        opponent.send(JSON.stringify({ type: "opponent_disconnected" }));
      }
      delete rooms[ws.roomId];
    }
  });

  ws.on("pong", () => { ws.isAlive = true; });
});

function handleMessage(ws, msg) {
  switch (msg.type) {
    case "join_queue":
      handleJoinQueue(ws, msg);
      break;
    case "leave_queue":
      queue = queue.filter((q) => q !== ws);
      ws.send(JSON.stringify({ type: "queue_left" }));
      break;
    case "game_input":
    case "game_event":
      relayToOpponent(ws, msg);
      break;
    case "ping":
      ws.send(JSON.stringify({ type: "pong", time: msg.time }));
      break;
  }
}

function handleJoinQueue(ws, msg) {
  if (queue.includes(ws) || ws.roomId) return;
  ws.characterName = msg.characterName || "国夫";

  if (queue.length > 0) {
    const opponent = queue.shift();
    const roomId = `R${roomCounter++}`;
    ws.roomId = roomId;
    opponent.roomId = roomId;
    const players = [ws, opponent];
    rooms[roomId] = { players, state: "fighting" };

    players.forEach((p, i) => {
      const other = players[1 - i];
      p.send(JSON.stringify({
        type: "match_found",
        roomId,
        playerIndex: i,
        opponentName: other.characterName || "对手",
        yourName: p.characterName || (i === 0 ? "国夫" : "对手"),
      }));
    });
    console.log(`房间 ${roomId}: 匹配成功!`);
  } else {
    queue.push(ws);
    ws.send(JSON.stringify({ type: "queued", position: queue.length }));
    console.log(`玩家等待匹配... (队列: ${queue.length})`);
  }
}

function relayToOpponent(ws, msg) {
  if (!ws.roomId || !rooms[ws.roomId]) return;
  const room = rooms[ws.roomId];
  const opponent = room.players.find((p) => p !== ws);
  if (opponent && opponent.readyState === WebSocket.OPEN) {
    opponent.send(JSON.stringify(msg));
  }
}

// 心跳
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 10000);

server.listen(PORT, "0.0.0.0");
