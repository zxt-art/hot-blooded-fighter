// ============================================================
//  热血格斗 Online - 游戏客户端
// ============================================================

// ==================== 网络模块 ====================
const Network = {
  ws: null,
  connected: false,
  playerId: null,
  roomId: null,
  playerIndex: -1,
  opponentName: "",
  myName: "",
  msgQueue: [],
  ping: 0,

  connect(serverUrl) {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(serverUrl);
      this.ws.onopen = () => {
        this.connected = true;
        resolve();
      };
      this.ws.onerror = () => reject(new Error("连接失败"));
      this.ws.onclose = () => {
        this.connected = false;
        if (Game.state === "fighting") {
          UI.showMessage("对手断线了!");
          setTimeout(() => Game.resetToTitle(), 2000);
        }
      };
      this.ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        this.handle(msg);
      };
    });
  },

  handle(msg) {
    switch (msg.type) {
      case "connected":
        this.playerId = msg.playerId;
        break;
      case "queued":
        UI.updateMatchStatus(`寻找对手中... (队列位置: ${msg.position})`);
        break;
      case "match_found":
        this.roomId = msg.roomId;
        this.playerIndex = msg.playerIndex;
        this.opponentName = msg.opponentName;
        this.myName = msg.yourName;
        Game.startBattle(msg.playerIndex, msg.opponentName, msg.yourName);
        break;
      case "game_input":
        this.msgQueue.push({ ...msg, recvTime: performance.now() });
        break;
      case "game_event":
        this.msgQueue.push({ ...msg, recvTime: performance.now() });
        break;
      case "opponent_disconnected":
        if (Game.state === "fighting") {
          UI.showMessage("对手断线了!");
          setTimeout(() => Game.resetToTitle(), 2000);
        }
        break;
      case "pong":
        this.ping = performance.now() - msg.time;
        break;
    }
  },

  send(msg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  },

  joinQueue(charName) {
    this.send({ type: "join_queue", characterName: charName });
  },

  leaveQueue() {
    this.send({ type: "leave_queue" });
  },

  sendInput(inputState, frame) {
    this.send({ type: "game_input", input: inputState, frame });
  },

  sendEvent(evt) {
    this.send({ type: "game_event", ...evt });
  },
};

// ==================== 输入模块 ====================
const Input = {
  keys: {},
  justPressed: {},
  dpadDir: { up: false, down: false, left: false, right: false },

  init() {
    window.addEventListener("keydown", (e) => {
      if (!this.keys[e.key]) this.justPressed[e.key] = true;
      this.keys[e.key] = true;
      e.preventDefault();
    });
    window.addEventListener("keyup", (e) => {
      this.keys[e.key] = false;
      e.preventDefault();
    });

    // 触控 D-Pad
    document.querySelectorAll(".dpad-btn").forEach((btn) => {
      const dir = btn.dataset.dir;
      btn.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        this.dpadDir[dir] = true;
      });
      btn.addEventListener("pointerup", (e) => {
        e.preventDefault();
        this.dpadDir[dir] = false;
      });
      btn.addEventListener("pointerleave", () => {
        this.dpadDir[dir] = false;
      });
    });

    // 触控攻击按钮
    const setupTouchBtn = (id, key) => {
      const btn = document.getElementById(id);
      btn.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        if (!this.keys[key]) this.justPressed[key] = true;
        this.keys[key] = true;
      });
      btn.addEventListener("pointerup", (e) => {
        e.preventDefault();
        this.keys[key] = false;
      });
    };
    setupTouchBtn("btn-punch", "j");
    setupTouchBtn("btn-kick", "k");
    setupTouchBtn("btn-special", "l");
  },

  getState() {
    return {
      up: this.keys["w"] || this.keys["ArrowUp"] || this.dpadDir.up,
      down: this.keys["s"] || this.keys["ArrowDown"] || this.dpadDir.down,
      left: this.keys["a"] || this.keys["ArrowLeft"] || this.dpadDir.left,
      right: this.keys["d"] || this.keys["ArrowRight"] || this.dpadDir.right,
      punch: this.keys["j"] || false,
      kick: this.keys["k"] || false,
      special: this.keys["l"] || false,
      justPunch: this.justPressed["j"] || false,
      justKick: this.justPressed["k"] || false,
      justSpecial: this.justPressed["l"] || false,
    };
  },

  clearJustPressed() {
    this.justPressed = {};
  },
};

// ==================== 斗士类 ====================
class Fighter {
  constructor(name, x, facingRight, isPlayer1, stats) {
    this.name = name;
    this.x = x;
    this.y = 0;        // 地面 = 0
    this.vx = 0;
    this.vy = 0;
    this.width = 32;
    this.height = 48;
    this.facingRight = facingRight;
    this.isPlayer1 = isPlayer1;

    // 属性
    this.maxHp = stats.hp;
    this.hp = stats.hp;
    this.speed = stats.speed;
    this.power = stats.power;
    this.defense = stats.defense;
    this.color = stats.color;
    this.specialType = stats.specialType;

    // 状态
    this.grounded = true;
    this.crouching = false;
    this.stunned = 0;
    this.invincible = 0;

    // 攻击
    this.attacking = false;
    this.attackType = null;
    this.attackTimer = 0;
    this.attackCooldown = 0;
    this.attackHit = false;
    this.comboCount = 0;

    // 动画
    this.animFrame = 0;
    this.animTimer = 0;
    this.hitFlash = 0;

    // 必杀技
    this.specialReady = true;
    this.specialCharge = 100;
  }

  reset(x, facingRight) {
    this.x = x;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.hp = this.maxHp;
    this.grounded = true;
    this.crouching = false;
    this.stunned = 0;
    this.invincible = 0;
    this.attacking = false;
    this.attackTimer = 0;
    this.attackCooldown = 0;
    this.attackHit = false;
    this.comboCount = 0;
    this.facingRight = facingRight;
    this.specialReady = true;
    this.specialCharge = 100;
  }

  update(input, opponent) {
    // 减计时器
    if (this.stunned > 0) this.stunned--;
    if (this.invincible > 0) this.invincible--;
    if (this.attackCooldown > 0) this.attackCooldown--;
    if (this.hitFlash > 0) this.hitFlash--;

    // 必杀能量恢复
    if (this.specialCharge < 100) this.specialCharge += 0.08;
    if (this.specialCharge >= 100) { this.specialCharge = 100; this.specialReady = true; }

    if (this.stunned > 0) {
      this.applyPhysics();
      this.resolveAttack();
      return;
    }

    // 攻击中
    if (this.attacking) {
      this.attackTimer--;
      this.resolveAttack();
      if (this.attackTimer <= 0) {
        this.attacking = false;
        this.attackType = null;
        this.attackHit = false;
      }
      this.applyPhysics();
      return;
    }

    // ---- 移动 ----
    let moveX = 0;
    if (input.left) moveX = -1;
    if (input.right) moveX = 1;

    // 蹲下
    this.crouching = input.down && this.grounded && !this.attacking;

    if (this.crouching) {
      this.vx *= 0.8;
    } else {
      this.vx += moveX * this.speed * 0.6;
      this.vx *= 0.85;
      if (Math.abs(this.vx) > this.speed * 2.2) this.vx = Math.sign(this.vx) * this.speed * 2.2;
      if (Math.abs(this.vx) < 0.1) this.vx = 0;
    }

    if (moveX !== 0) this.facingRight = moveX > 0;

    // 跳跃
    if (input.up && this.grounded && !this.crouching) {
      this.vy = -8.5;
      this.grounded = false;
    }

    // ---- 攻击 ----
    if (input.justPunch && this.attackCooldown <= 0) {
      this.doAttack("punch", opponent);
    } else if (input.justKick && this.attackCooldown <= 0) {
      this.doAttack("kick", opponent);
    } else if (input.justSpecial && this.attackCooldown <= 0 && this.specialReady) {
      this.doSpecial(input, opponent);
    }

    this.applyPhysics();
    this.resolveAttack();
  }

  doAttack(type, opponent) {
    this.attacking = true;
    this.attackType = type;
    this.attackHit = false;
    this.attackTimer = type === "punch" ? 8 : 10;
    this.attackCooldown = type === "punch" ? 12 : 16;
    this.vx *= 0.5;
  }

  doSpecial(input, opponent) {
    this.specialReady = false;
    this.specialCharge = 0;
    this.attacking = true;
    this.attackHit = false;
    this.attackType = "special";

    // 根据方向 + 必杀类型决定招式
    if (input.up && this.grounded && this.specialType === "tornado") {
      // 升龙旋风腿
      this.vy = -7;
      this.grounded = false;
      this.attackTimer = 18;
      this.vx = this.facingRight ? 4 : -4;
    } else if (input.left || input.right) {
      // 冲刺必杀
      this.vx = (this.facingRight ? 1 : -1) * 7;
      this.attackTimer = 14;
    } else if (input.down) {
      // 下段必杀
      this.crouching = true;
      this.attackTimer = 12;
    } else {
      // 普通必杀
      this.attackTimer = 16;
    }
    this.attackCooldown = 30;
  }

  applyPhysics() {
    // 重力
    if (!this.grounded) {
      this.vy += 0.55;
      if (this.vy > 12) this.vy = 12;
    }

    this.x += this.vx;
    this.y += this.vy;

    // 地面碰撞
    if (this.y >= 0) {
      this.y = 0;
      this.vy = 0;
      this.grounded = true;
    }

    // 边界 (舞台范围)
    const minX = 30;
    const maxX = 730;
    if (this.x < minX) { this.x = minX; this.vx = 0; }
    if (this.x > maxX) { this.x = maxX; this.vx = 0; }
  }

  resolveAttack() {
    // 在 update loop 中由 Game 处理碰撞
  }

  getHitbox() {
    if (this.crouching) {
      return { x: this.x - 14, y: this.y - 16, w: 28, h: 32 };
    }
    return { x: this.x - 14, y: this.y - 22, w: 28, h: 44 };
  }

  getAttackHitbox() {
    if (!this.attacking || this.attackHit) return null;
    const range = this.attackType === "kick" ? 36 : this.attackType === "special" ? 44 : 28;
    const dir = this.facingRight ? 1 : -1;
    return {
      x: this.x + dir * 16,
      y: this.y - (this.crouching ? 10 : 20),
      w: range,
      h: this.crouching ? 20 : 40,
    };
  }

  takeDamage(amount, knockX, knockY) {
    if (this.invincible > 0) return;
    const dmg = Math.max(1, amount - this.defense * 1.5);
    this.hp = Math.max(0, this.hp - Math.floor(dmg));
    this.stunned = 10;
    this.invincible = 6;
    this.hitFlash = 6;
    this.vx = knockX;
    this.vy = knockY;
    if (this.attacking) { this.attacking = false; this.attackTimer = 0; }
  }

  serialize() {
    return {
      x: this.x, y: this.y, vx: this.vx, vy: this.vy,
      hp: this.hp, facingRight: this.facingRight,
      grounded: this.grounded, crouching: this.crouching,
      stunned: this.stunned, attacking: this.attacking,
      attackType: this.attackType, attackTimer: this.attackTimer,
      hitFlash: this.hitFlash, animFrame: this.animFrame,
    };
  }
}

// ==================== 角色生成 ====================
const Characters = {
  // 使用名字哈希生成属性
  generateStats(name) {
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = ((hash << 5) - hash) + name.charCodeAt(i);
      hash |= 0;
    }
    const absHash = Math.abs(hash);

    const colors = ["#e94560", "#4a90d9", "#50c878", "#f9ca24", "#a55eea", "#ff793f"];
    const specials = ["tornado", "mach", "burst", "headbutt"];

    return {
      hp: 80 + (absHash % 41),           // 80-120
      speed: 2 + (absHash % 4),          // 2-5
      power: 2 + ((absHash >> 4) % 4),   // 2-5
      defense: 1 + ((absHash >> 8) % 4), // 1-4
      color: colors[absHash % colors.length],
      specialType: specials[absHash % specials.length],
    };
  },

  getSpecialName(type) {
    const names = {
      tornado: "旋风腿",
      mach: "马赫拳",
      burst: "爆裂脚",
      headbutt: "铁头功",
    };
    return names[type] || "必杀技";
  },

  getSpecialDesc(type) {
    const descs = {
      tornado: "↑+必杀: 升龙旋风腿 | →+必杀: 冲刺旋风腿",
      mach: "↓+必杀: 蹲伏马赫拳 | →+必杀: 冲刺连打",
      burst: "↑+必杀: 飞天爆裂脚 | →+必杀: 滑铲爆裂",
      headbutt: "↓+必杀: 蹲防头突 | →+必杀: 猛牛冲撞",
    };
    return descs[type] || "";
  },

  presetNames: ["国夫", "力", "姬", "亮", "葵", "刚"],
};

// ==================== 游戏主模块 ====================
const Game = {
  canvas: null,
  ctx: null,
  state: "title",    // title, selecting, matching, fighting, result
  frame: 0,
  myIndex: -1,

  // 两个斗士
  fighters: [null, null],
  localInput: null,
  remoteInput: null,
  inputHistory: [],
  roundState: "idle",  // idle, announce, fighting, ko
  roundTimer: 0,
  roundCount: 0,
  myWins: 0,
  oppWins: 0,

  // 舞台
  stageWidth: 800,
  stageHeight: 450,

  init() {
    this.canvas = document.getElementById("game-canvas");
    this.ctx = this.canvas.getContext("2d");
    this.resize();
    window.addEventListener("resize", () => this.resize());

    Input.init();
    UI.init();
    UI.showScreen("title-screen");

    // 游戏主循环
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  },

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = w;
    this.canvas.height = h;
  },

  loop(timestamp) {
    requestAnimationFrame(this.loop);

    if (this.state === "fighting") {
      this.update();
    }
    this.render();
  },

  // ---- 战斗开始 ----
  startBattle(myIndex, oppName, myName) {
    this.myIndex = myIndex;
    this.frame = 0;
    this.myWins = 0;
    this.oppWins = 0;
    this.roundCount = 0;
    this.inputHistory = [];

    // 生成角色
    const myStats = Characters.generateStats(myName || "国夫");
    const oppStats = Characters.generateStats(oppName || "对手");

    const p1 = new Fighter(myName || "国夫", 250, true, true, myStats);
    const p2 = new Fighter(oppName || "对手", 550, false, false, oppStats);

    if (myIndex === 0) {
      this.fighters = [p1, p2];
    } else {
      this.fighters = [p2, p1];
    }

    this.localInput = { up: false, down: false, left: false, right: false, punch: false, kick: false, special: false, justPunch: false, justKick: false, justSpecial: false };
    this.remoteInput = { up: false, down: false, left: false, right: false, punch: false, kick: false, special: false, justPunch: false, justKick: false, justSpecial: false };

    UI.showScreen("battle-screen");
    UI.updateHUD();
    this.state = "fighting";
    this.startRound();
  },

  startRound() {
    this.roundCount++;
    const me = this.fighters[this.myIndex];
    const opp = this.fighters[1 - this.myIndex];

    me.reset(this.myIndex === 0 ? 250 : 550, this.myIndex === 0);
    opp.reset(this.myIndex === 0 ? 550 : 250, this.myIndex !== 0);

    this.roundState = "announce";
    this.roundTimer = 90;

    const announce = document.getElementById("round-announce");
    announce.textContent = `ROUND ${this.roundCount}`;
    announce.classList.remove("show");
    void announce.offsetWidth;
    announce.classList.add("show");
  },

  // ---- 主更新循环 ----
  update() {
    this.frame++;

    // 读取本地输入
    const raw = Input.getState();
    this.localInput = {
      up: raw.up, down: raw.down, left: raw.left, right: raw.right,
      punch: raw.punch, kick: raw.kick, special: raw.special,
      justPunch: raw.justPunch, justKick: raw.justKick, justSpecial: raw.justSpecial,
    };
    Input.clearJustPressed();

    // 处理网络消息
    while (Network.msgQueue.length > 0) {
      const msg = Network.msgQueue.shift();
      if (msg.type === "game_input") {
        this.remoteInput = msg.input;
      }
    }

    // 每3帧发送一次输入
    if (this.frame % 3 === 0) {
      Network.sendInput(this.localInput, this.frame);
    }

    // 取得双方引用
    const me = this.fighters[this.myIndex];
    const opp = this.fighters[1 - this.myIndex];

    if (this.roundState === "announce") {
      this.roundTimer--;
      if (this.roundTimer <= 0) {
        this.roundState = "fighting";
      }
      return;
    }

    if (this.roundState === "ko") {
      this.roundTimer--;
      if (this.roundTimer <= 0) {
        this.endRound();
      }
      return;
    }

    if (this.roundState !== "fighting") return;

    // 更新双方
    const myInput = this.myIndex === 0 ? this.localInput : this.remoteInput;
    const oppInput = this.myIndex === 0 ? this.remoteInput : this.localInput;

    me.update(this.localInput, opp);
    opp.update(this.remoteInput, me);

    // 碰撞检测
    this.checkCollisions();

    // 朝向对手
    if (!me.attacking) {
      me.facingRight = opp.x > me.x;
    }
    if (!opp.attacking) {
      opp.facingRight = me.x > opp.x;
    }

    // 检查 KO
    if (me.hp <= 0 || opp.hp <= 0) {
      this.roundState = "ko";
      this.roundTimer = 80;
      const winner = me.hp > 0 ? "me" : "opp";
      if (winner === "me") this.myWins++;
      else this.oppWins++;

      const announce = document.getElementById("round-announce");
      announce.textContent = winner === "me" ? "YOU WIN!" : "YOU LOSE";
      announce.classList.remove("show");
      void announce.offsetWidth;
      announce.classList.add("show");
    }

    UI.updateHUD();
  },

  checkCollisions() {
    const f0 = this.fighters[0];
    const f1 = this.fighters[1];

    // P0 攻击 P1
    const hit0 = f0.getAttackHitbox();
    if (hit0) {
      const def1 = f1.getHitbox();
      if (this.rectsOverlap(hit0, def1)) {
        this.applyHit(f0, f1);
      }
    }

    // P1 攻击 P0
    const hit1 = f1.getAttackHitbox();
    if (hit1) {
      const def0 = f0.getHitbox();
      if (this.rectsOverlap(hit1, def0)) {
        this.applyHit(f1, f0);
      }
    }
  },

  rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  },

  applyHit(attacker, defender) {
    if (attacker.attackHit) return;
    attacker.attackHit = true;
    attacker.comboCount++;

    let baseDmg = 6;
    let knockX = 3;
    let knockY = 0;

    switch (attacker.attackType) {
      case "punch":
        baseDmg = 6 + attacker.power * 1.5;
        knockX = 3.5;
        knockY = -1;
        break;
      case "kick":
        baseDmg = 8 + attacker.power * 2;
        knockX = 4.5;
        knockY = -2;
        break;
      case "special":
        baseDmg = 14 + attacker.power * 3;
        knockX = 6;
        knockY = -4;
        break;
    }

    const dir = attacker.facingRight ? 1 : -1;
    defender.takeDamage(baseDmg, knockX * dir, knockY);
  },

  endRound() {
    // 三局两胜
    if (this.myWins >= 2 || this.oppWins >= 2) {
      this.endMatch();
      return;
    }
    this.startRound();
  },

  endMatch() {
    this.state = "result";
    const iWon = this.myWins >= 2;
    document.getElementById("result-text").textContent = iWon ? "🏆 你赢了! 🏆" : "💀 你输了...";
    document.getElementById("result-overlay").classList.add("active");
  },

  // ---- 渲染 ----
  render() {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    ctx.clearRect(0, 0, w, h);

    if (this.state !== "fighting") return;

    // 缩放
    const scale = Math.min(w / this.stageWidth, h / this.stageHeight);
    const offsetX = (w - this.stageWidth * scale) / 2;
    const offsetY = (h - this.stageHeight * scale) / 2;

    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    this.drawStage(ctx);
    this.fighters.forEach((f) => this.drawFighter(ctx, f));

    ctx.restore();
  },

  drawStage(ctx) {
    // 背景
    const grad = ctx.createLinearGradient(0, 0, 0, this.stageHeight);
    grad.addColorStop(0, "#16213e");
    grad.addColorStop(0.6, "#1a1a2e");
    grad.addColorStop(1, "#0f3460");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.stageWidth, this.stageHeight);

    // 地面
    ctx.fillStyle = "#2d3436";
    ctx.fillRect(0, this.stageHeight - 60, this.stageWidth, 60);
    ctx.fillStyle = "#636e72";
    ctx.fillRect(0, this.stageHeight - 60, this.stageWidth, 3);

    // 场地线
    ctx.strokeStyle = "rgba(255,255,255,.08)";
    ctx.lineWidth = 1;
    for (let i = 0; i < this.stageWidth; i += 40) {
      ctx.beginPath();
      ctx.moveTo(i, this.stageHeight - 60);
      ctx.lineTo(i, this.stageHeight);
      ctx.stroke();
    }

    // 装饰粒子
    ctx.fillStyle = "rgba(255,255,255,.03)";
    for (let i = 0; i < 20; i++) {
      const px = (Math.sin(this.frame * 0.02 + i * 1.7) * 0.5 + 0.5) * this.stageWidth;
      const py = (Math.cos(this.frame * 0.03 + i * 2.1) * 0.5 + 0.5) * (this.stageHeight - 80);
      ctx.beginPath();
      ctx.arc(px, py, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  },

  drawFighter(ctx, f) {
    ctx.save();
    ctx.translate(f.x, this.stageHeight - 60 + f.y);

    // 闪光效果
    const flashOn = f.hitFlash > 0 && f.hitFlash % 2 === 0;

    // 阴影
    ctx.fillStyle = "rgba(0,0,0,.3)";
    ctx.fillRect(-14, -2, 28, 6);

    // 身体
    const bodyColor = flashOn ? "#fff" : f.color;
    const darkColor = flashOn ? "#ccc" : this.darkenColor(f.color, 0.4);

    // 腿蹲下或站立
    if (f.crouching) {
      // 蹲姿
      ctx.fillStyle = bodyColor;
      ctx.fillRect(-12, -8, 24, 18);
      ctx.fillStyle = darkColor;
      ctx.fillRect(-12, 10, 24, 6);
      // 头
      ctx.fillStyle = "#ffccaa";
      ctx.beginPath();
      ctx.arc(0, -18, 10, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // 站姿
      // 腿
      ctx.fillStyle = darkColor;
      ctx.fillRect(-10, 6, 8, 16);
      ctx.fillRect(2, 6, 8, 16);

      // 身体
      ctx.fillStyle = bodyColor;
      ctx.fillRect(-12, -16, 24, 24);

      // 手臂 - 根据攻击状态
      if (f.attacking) {
        const dir = f.facingRight ? 1 : -1;
        ctx.fillStyle = "#ffccaa";
        ctx.fillRect(f.facingRight ? 12 : -8, -12, 16, 6);
        // 攻击特效
        ctx.fillStyle = f.attackType === "special" ? "#f9ca24" : "#fff";
        ctx.globalAlpha = 0.6 + Math.sin(this.frame * 0.5) * 0.3;
        ctx.beginPath();
        ctx.arc(f.facingRight ? 30 : -30, -9, f.attackType === "special" ? 12 : 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = "#ffccaa";
        ctx.fillRect(-10, -16, 6, 10);
        ctx.fillRect(4, -16, 6, 10);
      }

      // 头
      ctx.fillStyle = "#ffccaa";
      ctx.beginPath();
      ctx.arc(0, -26, 10, 0, Math.PI * 2);
      ctx.fill();

      // 头巾
      ctx.fillStyle = f.color;
      ctx.fillRect(-12, -30, 24, 6);
      ctx.fillRect(-6, -36, 12, 8);

      // 眼睛
      ctx.fillStyle = "#000";
      const eyeX = f.facingRight ? 4 : -4;
      ctx.beginPath();
      ctx.arc(eyeX, -27, 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 名字
    ctx.fillStyle = "#fff";
    ctx.font = "9px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(f.name, 0, -48);

    // 攻击中名字变色
    if (f.attacking) {
      ctx.fillStyle = "#f9ca24";
      ctx.font = "bold 9px sans-serif";
      ctx.fillText(f.attackType === "special" ? "必杀!" : f.attackType === "kick" ? "踢!" : "拳!", 0, -58);
    }

    ctx.restore();
  },

  darkenColor(hex, factor) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgb(${Math.floor(r * factor)},${Math.floor(g * factor)},${Math.floor(b * factor)})`;
  },

  resetToTitle() {
    this.state = "title";
    document.getElementById("result-overlay").classList.remove("active");
    UI.showScreen("title-screen");
    Network.roomId = null;
  },
};

// ==================== UI 模块 ====================
const UI = {
  init() {
    // 标题画面按钮
    document.getElementById("btn-play").addEventListener("click", () => {
      UI.showScreen("select-screen");
      Game.state = "selecting";
      UI.buildCharGrid();
    });

    document.getElementById("btn-howto").addEventListener("click", () => {
      document.getElementById("howto-modal").classList.add("active");
    });

    document.getElementById("btn-close-howto").addEventListener("click", () => {
      document.getElementById("howto-modal").classList.remove("active");
    });

    document.getElementById("howto-modal").addEventListener("click", (e) => {
      if (e.target === e.currentTarget) {
        e.currentTarget.classList.remove("active");
      }
    });

    // 角色选择
    document.getElementById("btn-fight").addEventListener("click", async () => {
      const nameInput = document.getElementById("char-name");
      const charName = nameInput.value.trim() || Characters.presetNames[UI.selectedCharIdx || 0] || "国夫";

      UI.showScreen("match-screen");
      Game.state = "matching";
      UI.updateMatchStatus("正在连接服务器...");

      try {
        const serverUrl = `ws://${window.location.hostname}:3456`;
        await Network.connect(serverUrl);
        Network.joinQueue(charName);
        UI.updateMatchStatus("寻找对手中...");
      } catch (e) {
        UI.updateMatchStatus("连接失败! 请确认服务器已启动");
        setTimeout(() => UI.showScreen("select-screen"), 1500);
      }
    });

    document.getElementById("btn-cancel").addEventListener("click", () => {
      Network.leaveQueue();
      UI.showScreen("select-screen");
      Game.state = "selecting";
    });

    document.getElementById("btn-back").addEventListener("click", () => {
      UI.showScreen("title-screen");
      Game.state = "title";
    });

    // 结果画面
    document.getElementById("btn-rematch").addEventListener("click", () => {
      document.getElementById("result-overlay").classList.remove("active");
      Game.startBattle(Game.myIndex, Network.opponentName, Network.myName);
    });

    document.getElementById("btn-quit").addEventListener("click", () => {
      Game.resetToTitle();
    });

    // 名字输入
    const nameInput = document.getElementById("char-name");
    nameInput.addEventListener("input", () => {
      UI.updateCharStats(nameInput.value.trim());
    });
  },

  showScreen(id) {
    document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
    document.getElementById(id).classList.add("active");
  },

  updateMatchStatus(text) {
    document.getElementById("match-status").textContent = text;
  },

  selectedCharIdx: 0,

  buildCharGrid() {
    const grid = document.getElementById("char-grid");
    grid.innerHTML = "";
    Characters.presetNames.forEach((name, i) => {
      const card = document.createElement("div");
      card.className = "char-card" + (i === 0 ? " selected" : "");
      card.innerHTML = `<div class="char-avatar">🥊</div><div class="char-label">${name}</div>`;
      card.addEventListener("click", () => {
        document.querySelectorAll(".char-card").forEach((c) => c.classList.remove("selected"));
        card.classList.add("selected");
        UI.selectedCharIdx = i;
        document.getElementById("char-name").value = name;
        UI.updateCharStats(name);
      });
      grid.appendChild(card);
    });
    document.getElementById("char-name").value = Characters.presetNames[0];
    UI.updateCharStats(Characters.presetNames[0]);
  },

  updateCharStats(name) {
    if (!name) return;
    const stats = Characters.generateStats(name);
    const specialName = Characters.getSpecialName(stats.specialType);
    const specialDesc = Characters.getSpecialDesc(stats.specialType);
    document.getElementById("char-stats").innerHTML = `
      <div class="stat-row">❤️ HP: <span>${stats.hp}</span> &nbsp; ⚡速度: <span>${"★".repeat(stats.speed)}${"☆".repeat(5 - stats.speed)}</span></div>
      <div class="stat-row">👊 力量: <span>${"★".repeat(stats.power)}${"☆".repeat(5 - stats.power)}</span> &nbsp; 🛡️防御: <span>${"★".repeat(stats.defense)}${"☆".repeat(4 - stats.defense)}</span></div>
      <div class="stat-row">💥 必杀: <span>${specialName}</span></div>
      <div class="stat-row" style="font-size:.7rem;color:#888;">${specialDesc}</div>
    `;
  },

  updateHUD() {
    if (Game.state !== "fighting") return;
    const me = Game.fighters[Game.myIndex];
    const opp = Game.fighters[1 - Game.myIndex];

    document.getElementById("hud-name-p1").textContent = me.name;
    document.getElementById("hp-p1").style.width = Math.max(0, (me.hp / me.maxHp) * 100) + "%";
    document.getElementById("hp-text-p1").textContent = Math.ceil(me.hp);

    document.getElementById("hud-name-p2").textContent = opp.name;
    document.getElementById("hp-p2").style.width = Math.max(0, (opp.hp / opp.maxHp) * 100) + "%";
    document.getElementById("hp-text-p2").textContent = Math.ceil(opp.hp);

    // 回合胜场
    document.getElementById("hud-name-p1").textContent = `${me.name} (${Game.myWins})`;
    document.getElementById("hud-name-p2").textContent = `${opp.name} (${Game.oppWins})`;
  },

  showMessage(text) {
    const announce = document.getElementById("round-announce");
    announce.textContent = text;
    announce.classList.remove("show");
    void announce.offsetWidth;
    announce.classList.add("show");
  },
};

// ---- 启动 ----
window.addEventListener("DOMContentLoaded", () => {
  Game.init();
});
