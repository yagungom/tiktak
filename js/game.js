// 틱탁! 시계탑 — 게임 엔진 (진행·판정·그리기)
//  이야기: 동물 마을 시계탑이 멈췄어요. 들려주는 시간에 바늘을 맞추면 종이 '댕!' 울리고 그 시간의 동물 친구가 깨어나요
//  흐름: 대기실 → 3·2·1 → [문제 읽기 → 바늘 맞추기 → 정답(종·친구 등장)] × 하루 문제 수 → 불꽃놀이 → 결과
//  📺 카메라: 팔 = 시곗바늘. 혼자면 짧은바늘만(정각), 둘이면 큰 사람 = 긴바늘 · 작은 사람 = 짧은바늘
//  📱 폰: 시계 바늘을 손가락으로 돌리고, 손가락을 떼면 확인
//  틀려도 감점 없이 친구가 하품하며 "아직 졸려요~" 하고 다시 기회
import { SCREEN, RULES, MODES, HAND_COLORS, PERSON_VIEW, MAX_PLAYERS } from './config.js';
import { SCENES, makeDay, hourAngle, minuteAngle, angDiff, angLerp, norm, nearestNumber, sayTime, hintSpeech, shortTime, digital } from './clock.js';
import { Tracker, ArmHand } from './players.js';
import { ART, loadArt, drawFrame } from './art.js';
import { Juice } from './juice.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = (a, b) => a + Math.random() * (b - a);
const INK = '#2b2140';
const FONT = 'Pretendard, system-ui, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';
const EMOJI = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
const font = (px, w = 900) => `${w} ${px}px ${FONT}`;
const efont = (px) => `${px}px ${EMOJI}`;
const RAD = Math.PI / 180;
const SKY = {
  dawn: { top: '#ffb38a', bottom: '#ffe3b8', ground: '#8fcf7a', ground2: '#76b866', house: '#f6d7c3', roof: '#d96c5f', star: false },
  day: { top: '#6cc4ff', bottom: '#d6f1ff', ground: '#8fdc7a', ground2: '#74c463', house: '#fff2dc', roof: '#ef7d63', star: false },
  eve: { top: '#ff8a65', bottom: '#ffd59a', ground: '#7cbf6b', ground2: '#63a758', house: '#f5d2b8', roof: '#c75a4f', star: false },
  night: { top: '#1b1f4b', bottom: '#4b4f8f', ground: '#3f6e55', ground2: '#335c47', house: '#6c6f9c', roof: '#4a4d7c', star: true },
};

export class Engine {
  constructor(canvas, sound) {
    this.cv = canvas; this.c = canvas.getContext('2d');
    this.sound = sound;
    this.W = SCREEN.W; this.H = SCREEN.H;
    this.input = null;            // 카메라 (CameraVision)
    this.touchPlay = false;       // 📱
    this.modeKey = 'normal'; this.mode = MODES.normal;
    this.state = 'idle'; this.paused = false; this.hold = false;
    this.handlers = {};
    this.tracker = new Tracker(); this.lastSeq = -1; this.lobbyBodies = [];
    this.players = []; this.fx = []; this.balloons = []; this.friends = [];
    this.pointers = new Map(); this.drag = null;
    this.day = []; this.qi = 0; this.times = [];
    this.hourDeg = 300; this.minDeg = 60; this.shownNum = 10;
    this.sky = 'day'; this.debug = false; this.t = 0; this.shake = 0; this.flash = 0;
    this.bird = 0; this.bubble = null; this.yawnT = -99;
    this.bgCache = null;
    this.juice = new Juice({ ink: INK, font }); // 잡기·성공 순간 손맛 (js/juice.js)
    loadArt(() => { this.bgCache = null; });
    this._bindTouch();
    this._last = performance.now();
    this._tick = this._tick.bind(this);
    requestAnimationFrame(this._tick);
  }

  on(e, fn) { (this.handlers[e] ||= []).push(fn); }
  emit(e, ...a) { (this.handlers[e] || []).forEach((fn) => { try { fn(...a); } catch (err) { console.warn(err); } }); }

  resize(W, H) {
    W = Math.round(W); H = Math.round(H);
    if (W === this.W && H === this.H && this.cv.width === W) return;
    this.W = W; this.H = H; this.cv.width = W; this.cv.height = H; this.bgCache = null;
  }
  setMode(k) { this.modeKey = MODES[k] ? k : 'normal'; this.mode = MODES[this.modeKey]; }
  setInput(v) { this.input = v; this.touchPlay = false; }
  setTouch() { this.input = null; this.touchPlay = true; }
  get camera() { return !!this.input; }
  get active() { return ['countdown', 'ask', 'play', 'correct', 'finale'].includes(this.state); }
  get q() { return this.day[this.qi] || null; }
  get useMinute() { return !!this.q?.useMinute; }

  // 카메라 속 사람을 그리는 자리 (위쪽은 시계탑 자리라 조금 줄여서 아래에 붙임)
  get view() {
    const s = PERSON_VIEW.scale, w = this.W * s, h = this.H * s;
    return { ox: (this.W - w) / 2, oy: this.H - h, w, h };
  }
  // 시계탑 시계 자리: 카메라 = 오른쪽 위 (가운데 선 사람 얼굴을 가리지 않게) · 폰 = 화면 가운데 크게
  get clock() {
    const W = this.W, H = this.H;
    if (this.state === 'demo') { // 첫 화면: 넓으면 제목 왼쪽, 좁으면 제목 위
      if (W > H) { const r = Math.min(W * 0.1, H * 0.2); return { x: W * 0.13, y: H * 0.46, r }; }
      const r = Math.min(W * 0.24, H * 0.13); return { x: W / 2, y: H * 0.23, r };
    }
    if (!this.touchPlay) return { x: W - 200, y: 182, r: 112 };
    if (W >= H) { const r = Math.min(H * (this.lesson ? 0.3 : 0.33), W * 0.26); return { x: W / 2, y: H * (this.lesson ? 0.61 : 0.5) + 6, r }; } // 따라 하기는 위에 글자 자리
    const r = Math.min(W * 0.4, H * 0.24); return { x: W / 2, y: H * 0.53, r };
  }

  // ───────── 흐름 ─────────
  pause() { if (this.active && !this.lesson) { this.paused = true; this.sound.hush(); } }
  resume() { this.paused = false; this._last = performance.now(); }
  stop() { this.state = 'idle'; this.paused = false; this.hold = false; this.balloons = []; this.sound.hush(); }

  // 시작 화면 뒤: 바늘이 빙글빙글 돌며 하루가 흘러감 (소리 없음)
  startDemo() {
    this.state = 'demo'; this.paused = false; this.hold = false; this.balloons = []; this.fx = [];
    this.friends = []; this.day = []; this.demoT = 0; this.bubble = null;
    this.demoFriends = SCENES.slice().sort(() => Math.random() - 0.5).slice(0, 3);
  }

  enterLobby() {
    this.state = 'lobby'; this.paused = false; this.hold = false; this.fx = []; this.friends = []; this.bubble = null;
    this.day = []; this.players = []; this.bgCache = null; this.sky = 'dawn';
    this.hourDeg = 300; this.minDeg = 0;
    this.balloons = this.camera ? [this._balloon(this.W / 2, 340, '시작!', 'start', '#ff6b6b')] : [];
  }

  // 경기 시작. 처음이면 따라 하기부터 (js/learn.js). 다 하면 start(true) 로 진짜 경기 시작
  start(learned = false) {
    if (this.camera && !learned) {
      let bodies = this.lobbyBodies.length ? this.lobbyBodies : this.tracker.preview(this.input.persons || [], this.view, MAX_PLAYERS);
      if (!bodies.length) { this.emit('need-people'); return false; }
      bodies = bodies.slice(0, MAX_PLAYERS);
      this.tracker.lock(bodies);
      const roles = this._roles(bodies);
      this.players = bodies.map((b, i) => ({ slot: i, role: roles[i], hand: new ArmHand(), stableT: 0, anchor: null }));
    } else if (!this.camera) this.players = [];
    const useMinute = this.camera ? this.players.length >= 2 : this.modeKey !== 'kid';
    this.day = makeDay(this.mode.questions, this.mode, useMinute);
    this.qi = 0; this.times = []; this.friends = []; this.fx = []; this.balloons = []; this.bubble = null;
    this.hourDeg = 300; this.minDeg = useMinute ? 60 : 0;
    if (!learned && this.wantLearn?.()) { this.paused = false; this.hold = false; this.emit('learn'); return true; }
    this.state = 'countdown'; this.cd = RULES.COUNTDOWN_SEC; this._lastCd = -1;
    this.paused = false; this.hold = false; this.absentMs = 0; this.backMs = 0;
    this.sky = this.day[0].scene.sky; this.bgCache = null;
    this.emit('countdown');
    return true;
  }

  // 둘이면 몸이 큰 사람 = 긴바늘(어른), 작은 사람 = 짧은바늘(아이)
  _roles(bodies) {
    if (bodies.length < 2) return ['hour'];
    return bodies[0].b >= bodies[1].b ? ['minute', 'hour'] : ['hour', 'minute'];
  }
  _balloon(x, y, label, action, color) { return { x, y, r: 62, label, action, color, born: this.t, popped: 0 }; }

  _ask(repeat = 0) {
    const q = this.q;
    if (!repeat) {
      this.state = 'ask'; this.askT = 0; this.qT = 0; this.holdT = 0; this.repeatN = 0; this.nextRepeat = RULES.REPEAT_SEC;
      this.sky = q.scene.sky; this.bgCache = null; this.bubble = null;
      for (const p of this.players) { p.stableT = 0; p.anchor = null; }
      if (this.touchPlay && !q.useMinute) this.minDeg = 0;
    }
    const t = sayTime(q.h, q.m);
    if (!repeat) this.sound.say(`${t}!`);
    else this.sound.say([`${t}!`, this._hintSpeech()]);
  }

  // 다시 읽어 줄 때 붙이는 도움말: "짧은바늘은 숫자 팔을, 긴바늘은 숫자 십이를 가리켜요"
  _hintSpeech() { return hintSpeech(this.q.h, this.q.m, this.q.useMinute); }

  _correct() {
    const q = this.q;
    this.times.push(this.qT);
    this.state = 'correct'; this.corT = 0; this.flash = 0.45; this.shake = 4; this.bird = 0.001;
    // 바늘을 정답 위치로 딱 맞춰 보여 줌
    this.hourDeg = hourAngle(q.h, q.m); if (q.useMinute || this.touchPlay) this.minDeg = minuteAngle(q.m);
    this.sound.ding(); this.sound.chirp();
    const C = this.clock;
    // 종이 울리듯: 시계에서 고리가 차례로 퍼지고, 시계도 뎅그렁 흔들림 (_drawClock)
    this.sound.pow(0.7);
    this.juice.wave(C.x, C.y, { r: C.r, n: 4, grow: 1.3 });
    this.juice.hit(C.x, C.y - C.r, { c: '#ffd23f', p: 0.95, word: '댕!', wc: '#ff5a5f', dy: 0 });
    this.juice.chips(C.x, C.y, { n: 14, v: 1.5, c: '#ff9a3c' });
    this.juice.cheer(40);
    if (this.touchPlay) this.juice.buzz(30);
    this.friends.push({ scene: q.scene, x: -60, born: this.t });
    this.bubble = { scene: q.scene, born: this.t };
    setTimeout(() => { if (this.state === 'correct') this.sound.say(q.scene.line, { pitch: 1.3 }); }, 700);
  }

  _yawn(text) {
    if (this.t - this.yawnT < RULES.YAWN_GAP) return;
    this.yawnT = this.t;
    this.sound.yawn();
    setTimeout(() => this.sound.sayRecorded(text || '하아~암, 아직 졸려요~'), 450);
    const C = this.clock;
    this._text(C.x, C.y + C.r + 40, text || '하아~암, 아직 졸려요~', '#7a6b8f', 30);
    this.yawnBubble = { born: this.t, text: text || '아직 졸려요~' };
  }

  _finale() {
    this.state = 'finale'; this.finT = 0; this.sky = 'night'; this.bgCache = null; this.nextFw = 0;
    this.sound.goldBell();
    setTimeout(() => { if (this.state === 'finale') this.sound.say('하루를 다 채웠어요! 마을 친구들이 모두 모였어요!'); }, 900);
  }

  _gameOver() {
    this.state = 'over'; this.sound.hush();
    const total = this.times.reduce((a, b) => a + b, 0);
    this.balloons = this.camera ? [this._balloon(this.W / 2, 340, '다시!', 'retry', '#3ecfb2')] : [];
    this.emit('over', {
      mode: this.modeKey, input: this.camera ? 'camera' : 'touch', humans: this.camera ? this.players.length : 1,
      times: [...this.times], total, friends: this.day.map((q) => q.scene.id), questions: this.day.length,
    });
  }

  // ───────── 매 프레임 ─────────
  _tick(now) {
    const dt = Math.min(0.05, (now - this._last) / 1000); this._last = now;
    this.t += dt;
    try { this.update(dt); this.draw(); } catch (e) { console.error(e); }
    requestAnimationFrame(this._tick);
  }

  update(dt) {
    const inp = this.input;
    if (inp) inp.updatePerson?.();
    if (inp && inp.poseSeq !== this.lastSeq) {
      this.lastSeq = inp.poseSeq;
      if (this.state === 'lobby' || this.state === 'over') this.lobbyBodies = this.tracker.preview(inp.persons || [], this.view, MAX_PLAYERS);
      else if (this.tracker.slots.length) this.tracker.update(inp.persons || [], this.view, this.W);
      if (this.active) for (const p of this.players) p.hand.update(this.tracker.visible(p.slot, 500) ? this.tracker.slots[p.slot].body : null);
    }
    this._updateFx(dt);
    this._updateBalloons(dt);
    if (this.paused) return;

    if (this.state === 'demo') { this._demo(dt); return; }
    if (this.state === 'lobby' || this.state === 'over') return;
    if (!this.active) return;
    if (this.lesson) { this._followHands(dt); this.coach?.update(dt); return; }

    // 카메라: 아무도 안 보이면 잠깐 멈춤
    if (this.camera && (this.state === 'play' || this.state === 'ask')) {
      const any = this.players.some((p) => this.tracker.visible(p.slot, 700));
      if (!any) { this.absentMs += dt * 1000; this.backMs = 0; if (this.absentMs > RULES.ABSENT_PAUSE_MS) this.hold = true; }
      else { this.absentMs = 0; if (this.hold) { this.backMs += dt * 1000; if (this.backMs > RULES.RETURN_MS) this.hold = false; } }
      if (this.hold) return;
    }

    if (this.state === 'countdown') {
      this.cd -= dt;
      const n = Math.ceil(this.cd);
      if (n !== this._lastCd && n > 0) { this._lastCd = n; this.sound.beep(false); }
      if (this.cd <= 0) { this.sound.beep(true); this._ask(); }
      return;
    }
    if (this.state === 'ask' || this.state === 'play') {
      this._followHands(dt);
      if (this.state === 'ask') { this.askT += dt; if (this.askT >= RULES.ASK_SEC) { this.state = 'play'; this.playT = 0; } return; }
      this._play(dt);
      return;
    }
    if (this.state === 'correct') {
      this.corT += dt;
      if (this.corT >= RULES.CORRECT_SEC) {
        if (this.qi + 1 >= this.day.length) this._finale();
        else { this.qi++; this._ask(); }
      }
      return;
    }
    if (this.state === 'finale') {
      this.finT += dt; this.nextFw -= dt;
      if (this.nextFw <= 0) { this.nextFw = rnd(0.25, 0.5); this._firework(); }
      if (this.finT >= RULES.FINALE_SEC) this._gameOver();
    }
  }

  // 시작 화면 뒤 장식: 바늘이 빨리 돌아가며 하늘색이 바뀜
  _demo(dt) {
    this.demoT += dt;
    this.minDeg = norm(this.minDeg + dt * 90);
    this.hourDeg = norm(this.hourDeg + dt * 7.5);
    const sky = this.demoT % 32 < 8 ? 'dawn' : this.demoT % 32 < 18 ? 'day' : this.demoT % 32 < 24 ? 'eve' : 'night';
    if (sky !== this.sky) { this.sky = sky; this.bgCache = null; }
  }

  // 사람 팔(카메라) → 시계탑 바늘
  _followHands(dt) {
    if (!this.camera) return;
    for (const p of this.players) {
      const d = p.hand.deg;
      if (d == null) continue;
      if (p.role === 'hour') this.hourDeg = angLerp(this.hourDeg, d, clamp(dt * 18, 0, 1));
      else this.minDeg = angLerp(this.minDeg, d, clamp(dt * 18, 0, 1));
    }
    if (!this.useMinute) this.minDeg = angLerp(this.minDeg, 0, clamp(dt * 6, 0, 1));
    const n = nearestNumber(this.hourDeg);
    if (n !== this.shownNum) { this.shownNum = n; this.sound.click(); }
  }

  _ok(role) {
    const q = this.q;
    if (role === 'hour') return angDiff(this.hourDeg, hourAngle(q.h, q.m)) <= this.mode.tolH;
    if (!q.useMinute && !this.touchPlay) return true;
    return angDiff(this.minDeg, minuteAngle(q.m)) <= this.mode.tolM;
  }
  _handOk(p) {
    const d = p.hand.deg; if (d == null) return false;
    const q = this.q;
    return p.role === 'hour' ? angDiff(d, hourAngle(q.h, q.m)) <= this.mode.tolH : angDiff(d, minuteAngle(q.m)) <= this.mode.tolM;
  }

  _play(dt) {
    this.qT += dt; this.playT += dt;
    if (Math.floor(this.t * 2) !== Math.floor((this.t - dt) * 2)) this.sound.tick(Math.floor(this.t * 2) % 2 === 0);
    // 못 맞히면 다시 읽어 주기 (도움말과 함께)
    if (this.playT >= this.nextRepeat && this.repeatN < RULES.REPEAT_MAX) { this.repeatN++; this.nextRepeat += RULES.REPEAT_SEC; this._ask(this.repeatN); }
    if (!this.camera) return; // 📱 은 손가락을 뗄 때 확인
    const allOk = this.players.every((p) => this._handOk(p));
    if (allOk) { this.holdT += dt; if (this.holdT >= this.mode.hold) { this._correct(); return; } }
    else this.holdT = Math.max(0, this.holdT - dt * 2);
    // 틀린 곳을 한참 가리키고 있으면 "아직 졸려요~" (팔을 내리고 쉬는 중이면 말 안 함)
    for (const p of this.players) {
      const d = p.hand.deg;
      if (d == null || angDiff(d, 180) < 35 || this._handOk(p)) { p.stableT = 0; p.anchor = null; continue; }
      if (p.anchor == null || angDiff(d, p.anchor) > 14) { p.anchor = d; p.stableT = 0; }
      p.stableT += dt;
      if (p.stableT >= RULES.WRONG_HOLD) {
        p.stableT = 0;
        this._yawn(this.players.length > 1 ? `${HAND_COLORS[p.role].name}이 아직 졸려요~` : null);
      }
    }
  }

  // ───────── 효과 ─────────
  _spark(p, color, n = 10) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = rnd(120, 420);
      this.fx.push({ kind: 'spark', x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, color, age: 0, life: rnd(0.4, 0.8), r: rnd(3, 7), g: 700 });
    }
  }
  _firework() {
    const cols = ['#ffd93d', '#ff6b6b', '#3ecfb2', '#4d96ff', '#ff9ad5', '#ffffff'];
    const x = rnd(this.W * 0.12, this.W * 0.88), y = rnd(this.H * 0.12, this.H * 0.45), col = cols[Math.floor(Math.random() * cols.length)];
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2, v = rnd(160, 260);
      this.fx.push({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, color: col, age: 0, life: rnd(0.9, 1.3), r: rnd(3, 5), g: 120 });
    }
    this.juice.hit(x, y, { c: col, p: 0.4, pow: false }); // 터지는 순간 번쩍
    this.sound.firework();
  }
  _text(x, y, text, color, size = 34) { this.fx.push({ kind: 'text', x, y, text, color, size, age: 0, life: 1.4 }); }
  _updateFx(dt) {
    this.juice.update(dt);
    for (const f of this.fx) {
      f.age += dt;
      if (f.kind === 'spark') { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += f.g * dt; f.vx *= 0.99; }
      else if (f.kind === 'text') f.y -= 40 * dt;
    }
    this.fx = this.fx.filter((f) => f.age < f.life);
    this.shake = Math.max(0, this.shake - dt * 40);
    this.flash = Math.max(0, this.flash - dt * 2.5);
    if (this.bird) { this.bird += dt; if (this.bird > 2.4) this.bird = 0; }
    for (const f of this.friends) f.x += dt * 260;
  }

  // 카메라 대기실·결과 화면의 풍선: 손으로 톡 치면 시작
  _updateBalloons(dt) {
    if (!this.balloons.length || !this.camera) return;
    for (const b of this.balloons) {
      if (b.popped) { b.popped += dt; continue; }
      if (this.t - b.born < 0.8) continue;
      for (const body of this.lobbyBodies) {
        if (body.hands.some((h) => Math.hypot(h.x - b.x, h.y - b.y) < b.r + h.r * 0.6)) { this.popBalloon(b); break; }
      }
    }
    this.balloons = this.balloons.filter((b) => !b.popped || b.popped < 0.5);
  }
  popBalloon(b) {
    if (b.popped) return;
    b.popped = 0.001; this.sound.pop(); this.sound.pow(0.5); this.juice.hit(b.x, b.y, { c: b.color, p: 0.7 });
    if (b.action === 'start') { if (!this.start()) b.popped = 0; }
    else this.emit('balloon', b.action);
  }

  // ───────── 📱 터치: 바늘 잡고 돌리기 ─────────
  _bindTouch() {
    const cv = this.cv;
    const loc = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * cv.width, y: (e.clientY - r.top) / r.height * cv.height }; };
    const angAt = (p) => { const C = this.clock; return { deg: norm(Math.atan2(p.x - C.x, -(p.y - C.y)) / RAD), dist: Math.hypot(p.x - C.x, p.y - C.y) / C.r }; };
    cv.addEventListener('pointerdown', (e) => {
      if (!this.touchPlay || !['ask', 'play'].includes(this.state) || this.paused || this.drag) return;
      const p = loc(e), a = angAt(p);
      if (a.dist > 1.5) return;
      // 어느 바늘을 잡았나: 각도가 더 가까운 바늘. 비슷하면 가운데 쪽 = 짧은바늘, 바깥 = 긴바늘
      let which = this.lesson ? this.lessonHand : 'hour'; // 따라 하기에서는 알려 준 바늘만
      if (this.useMinute && !this.lesson) {
        const dh = angDiff(a.deg, this.hourDeg), dm = angDiff(a.deg, this.minDeg);
        if (Math.abs(dh - dm) < 25) which = a.dist < 0.62 ? 'hour' : 'minute';
        else which = dm < dh ? 'minute' : 'hour';
      }
      this.drag = { id: e.pointerId, which, moved: false };
      try { cv.setPointerCapture(e.pointerId); } catch { /* noop */ }
      this._dragTo(a.deg);
    });
    cv.addEventListener('pointermove', (e) => {
      if (!this.drag || this.drag.id !== e.pointerId) return;
      this._dragTo(angAt(loc(e)).deg);
    });
    const up = (e) => {
      if (!this.drag || this.drag.id !== e.pointerId) return;
      const d = this.drag; this.drag = null;
      if (d.which === 'minute') this.minDeg = norm(Math.round(this.minDeg / 30) * 30); // 긴바늘은 5분 칸에 딱 맞춤
      if (this.state === 'play' && !this.paused && !this.lesson) {
        if (this._ok('hour') && this._ok('minute')) this._correct();
        else if (d.moved) this._yawn(this._ok('hour') ? '긴바늘이 아직 졸려요~' : this.useMinute && this._ok('minute') ? '짧은바늘이 아직 졸려요~' : null);
      }
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  }
  _dragTo(deg) {
    const d = this.drag; if (!d) return;
    if (d.which === 'minute') this.minDeg = deg; else this.hourDeg = deg;
    d.moved = true;
    const n = nearestNumber(deg);
    if (n !== this.shownNum) { this.shownNum = n; this.sound.click(); }
  }

  // ───────── 그리기 ─────────
  draw() {
    const c = this.c, W = this.W, H = this.H;
    c.save();
    this.juice.fit(this.W, this.H); this.juice.push(c);
    if (this.shake > 0) c.translate(rnd(-this.shake, this.shake), rnd(-this.shake, this.shake) * 0.6);
    this._drawBg();
    if (this.camera && this.input?.hasFrame) {
      const v = this.view;
      c.drawImage(this.input.person, v.ox, v.oy, v.w, v.h);
    }
    if (this.state === 'demo') this._drawDemoFriends(); else this._drawFriends();
    if (this.camera) this._drawCamPlayers();
    this._drawClock();
    if (this.q && ['ask', 'play', 'correct'].includes(this.state)) this._drawQuestion();
    this._drawBubble();
    this._drawBalloons();
    this._drawFx(); this.juice.draw(c);
    this._drawOverlay();
    c.restore();
    if (this.flash > 0) { c.save(); c.globalAlpha = this.flash * 0.45; c.fillStyle = '#fff6c8'; c.fillRect(0, 0, W, H); c.restore(); }
    if (this.debug) this._drawDebug();
  }

  _drawBg() {
    const W = this.W, H = this.H, C = this.clock;
    const key = `${W}x${H}:${this.sky}:${Math.round(C.x)},${Math.round(C.y)},${Math.round(C.r)}:${ART.version}`;
    if (!this.bgCache || this.bgCache.key !== key) {
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      this._paintVillage(cv.getContext('2d'), W, H, SKY[this.sky], C);
      this.bgCache = { key, cv };
    }
    this.c.drawImage(this.bgCache.cv, 0, 0);
  }

  // 동물 마을 광장: 하늘 · 해/달 · 집들 · 시계탑 몸통 · 광장 바닥
  _paintVillage(c, W, H, S, C) {
    if (ART.bg) { this._paintArtBg(c, W, H, S); this._paintTower(c, H * 0.72, S, C); return; }
    const g = c.createLinearGradient(0, 0, 0, H * 0.75);
    g.addColorStop(0, S.top); g.addColorStop(1, S.bottom);
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    // 해·달·별
    if (S.star) {
      c.fillStyle = 'rgba(255,255,255,0.8)';
      for (let i = 0; i < 60; i++) { const x = (i * 197) % W, y = (i * 89) % (H * 0.55); c.beginPath(); c.arc(x, y, (i % 3) * 0.7 + 0.8, 0, 7); c.fill(); }
      c.fillStyle = '#fff6c8'; c.beginPath(); c.arc(W * 0.86, H * 0.16, 38, 0, 7); c.fill();
      c.fillStyle = S.top; c.beginPath(); c.arc(W * 0.86 + 16, H * 0.16 - 10, 32, 0, 7); c.fill();
    } else {
      const sx = this.sky === 'dawn' ? W * 0.12 : this.sky === 'eve' ? W * 0.88 : W * 0.85, sy = this.sky === 'day' ? H * 0.14 : H * 0.36;
      c.fillStyle = this.sky === 'day' ? '#fff3a0' : '#ffd27a'; c.beginPath(); c.arc(sx, sy, 46, 0, 7); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.75)';
      for (const [x, y, s] of [[0.22, 0.12, 1], [0.66, 0.08, 0.8], [0.4, 0.22, 0.6]]) { const cx = W * x, cy = H * y; c.beginPath(); c.arc(cx, cy, 26 * s, 0, 7); c.arc(cx + 30 * s, cy - 10 * s, 32 * s, 0, 7); c.arc(cx + 62 * s, cy, 24 * s, 0, 7); c.fill(); }
    }
    const gy = H * 0.72;
    // 먼 언덕
    c.fillStyle = S.ground2;
    c.beginPath(); c.moveTo(0, gy); for (let x = 0; x <= W; x += 40) c.lineTo(x, gy - 40 - Math.sin(x / 140) * 22); c.lineTo(W, gy); c.closePath(); c.fill();
    // 집들 (양옆)
    const house = (x, w, h, roof) => {
      c.fillStyle = S.house; c.strokeStyle = 'rgba(43,33,64,0.5)'; c.lineWidth = 3;
      c.beginPath(); c.rect(x, gy - h, w, h); c.fill(); c.stroke();
      c.fillStyle = roof; c.beginPath(); c.moveTo(x - 12, gy - h); c.lineTo(x + w / 2, gy - h - w * 0.55); c.lineTo(x + w + 12, gy - h); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = S.star ? '#ffe28a' : '#9fd8ff';
      c.fillRect(x + w * 0.18, gy - h * 0.72, w * 0.24, w * 0.22); c.fillRect(x + w * 0.58, gy - h * 0.72, w * 0.24, w * 0.22);
      c.fillStyle = 'rgba(43,33,64,0.55)'; c.fillRect(x + w * 0.4, gy - h * 0.38, w * 0.2, h * 0.38);
    };
    const u = Math.min(W, H) / 720;
    house(W * 0.02, 120 * u, 110 * u, S.roof); house(W * 0.15, 100 * u, 150 * u, '#7aa5e8');
    house(W * 0.78, 110 * u, 130 * u, '#f2b94b'); house(W * 0.9, 120 * u, 100 * u, S.roof);
    // 나무
    for (const tx of [W * 0.27, W * 0.71]) {
      c.fillStyle = '#8a5a3c'; c.fillRect(tx - 7 * u, gy - 70 * u, 14 * u, 70 * u);
      c.fillStyle = S.star ? '#2e5a46' : '#4fae5a'; c.beginPath(); c.arc(tx, gy - 92 * u, 40 * u, 0, 7); c.arc(tx - 26 * u, gy - 70 * u, 28 * u, 0, 7); c.arc(tx + 26 * u, gy - 70 * u, 28 * u, 0, 7); c.fill();
    }
    this._paintTower(c, gy, S, C);
    // 광장 바닥
    const pg = c.createLinearGradient(0, gy, 0, H);
    pg.addColorStop(0, S.ground); pg.addColorStop(1, S.ground2);
    c.fillStyle = pg; c.fillRect(0, gy, W, H - gy);
    c.fillStyle = 'rgba(255,255,255,0.18)';
    for (let i = 0; i < 26; i++) { const x = (i * 131) % W, y = gy + 14 + ((i * 53) % (H - gy - 20)); c.beginPath(); c.ellipse(x, y, 26, 9, 0, 0, 7); c.fill(); }
  }

  // Codex 배경 그림(낮 마을)을 화면에 꽉 채우고, 새벽·저녁·밤은 색을 입힘
  _paintArtBg(c, W, H, S) {
    const img = ART.bg, s = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const w = img.naturalWidth * s, h = img.naturalHeight * s;
    c.drawImage(img, (W - w) / 2, H - h, w, h);
    const tint = { dawn: 'rgba(255,150,90,0.22)', eve: 'rgba(255,100,60,0.3)', night: 'rgba(18,22,70,0.6)' }[this.sky];
    if (tint) { c.fillStyle = tint; c.fillRect(0, 0, W, H); }
    if (S.star) {
      c.fillStyle = 'rgba(255,255,255,0.85)';
      for (let i = 0; i < 50; i++) { const x = (i * 197) % W, y = (i * 89) % (H * 0.4); c.beginPath(); c.arc(x, y, (i % 3) * 0.7 + 0.8, 0, 7); c.fill(); }
      c.fillStyle = '#fff6c8'; c.beginPath(); c.arc(W * 0.14, H * 0.14, 34, 0, 7); c.fill();
    }
  }

  // 시계탑 몸통·지붕·종 (시계판은 _drawClock 이 위에 그림)
  _paintTower(c, gy, S, C) {
    const tw = C.r * 1.55, top = C.y - C.r * 1.25;
    c.fillStyle = S.star ? '#8b7bb0' : '#e9c99a'; c.strokeStyle = 'rgba(43,33,64,0.7)'; c.lineWidth = 4;
    c.beginPath(); c.rect(C.x - tw / 2, top, tw, gy - top); c.fill(); c.stroke();
    c.fillStyle = 'rgba(0,0,0,0.07)';
    for (let y = top + 20; y < gy; y += 26) c.fillRect(C.x - tw / 2 + 4, y, tw - 8, 3);
    // 지붕 + 종
    c.fillStyle = S.star ? '#5a4d8a' : '#c8553d';
    c.beginPath(); c.moveTo(C.x - tw / 2 - 18, top); c.lineTo(C.x, top - C.r * 0.95); c.lineTo(C.x + tw / 2 + 18, top); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#ffd24a'; c.beginPath(); c.arc(C.x, top - C.r * 0.95 - 8, 9, 0, 7); c.fill(); c.stroke();
    // 탑 문
    c.fillStyle = 'rgba(43,33,64,0.6)'; c.beginPath(); c.roundRect(C.x - tw * 0.16, gy - tw * 0.45, tw * 0.32, tw * 0.45, [tw * 0.16, tw * 0.16, 0, 0]); c.fill();
  }

  // ── 시계탑 시계 ──
  _drawClock() {
    const c = this.c, C = this.clock, q = this.q, R = C.r;
    const playing = q && ['ask', 'play'].includes(this.state);
    const hintOn = playing && this.state === 'play' && this.playT >= this.mode.hint;
    c.save();
    if (this.state === 'correct' && this.corT < 1.4) { c.translate(C.x, C.y); c.rotate(Math.sin(this.corT * 24) * Math.exp(-this.corT * 3.2) * 0.09); c.translate(-C.x, -C.y); }
    // 꼬마 새 집 (시계 위) — 정답이면 새가 튀어나옴
    const bx = C.x, by = C.y - R - 4;
    if (this.bird) {
      const k = this.bird < 0.3 ? this.bird / 0.3 : this.bird > 2 ? (2.4 - this.bird) / 0.4 : 1;
      const bs = Math.round(clamp(R * 0.42, 40, 90));
      const birdX = bx + (this.camera || !this.touchPlay ? -1 : 1) * R * 0.75 * k + Math.sin(this.t * 20) * 3, birdY = Math.max(bs * 0.6, by - k * R * 0.2);
      const bf = ART.bird[Math.floor(this.t * 8) % 2] || ART.bird[0];
      if (bf) drawFrame(c, bf, birdX, birdY + bs * 0.5, bs * 1.1);
      else { c.font = efont(bs); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('🐦', birdX, birdY); }
    }
    // 시계판
    c.shadowColor = 'rgba(0,0,0,0.25)'; c.shadowBlur = 12; c.shadowOffsetY = 5;
    c.fillStyle = '#b07a3c'; c.beginPath(); c.arc(C.x, C.y, R * 1.12, 0, 7); c.fill();
    c.shadowColor = 'transparent';
    c.fillStyle = '#ffd24a'; c.beginPath(); c.arc(C.x, C.y, R * 1.05, 0, 7); c.fill();
    c.fillStyle = '#fffaf0'; c.beginPath(); c.arc(C.x, C.y, R, 0, 7); c.fill();
    c.strokeStyle = INK; c.lineWidth = Math.max(3, R * 0.03); c.stroke();
    // 눈금
    for (let i = 0; i < 60; i++) {
      const a = i * 6 * RAD, big = i % 5 === 0, r0 = R * (big ? 0.86 : 0.91);
      c.strokeStyle = big ? INK : 'rgba(43,33,64,0.45)'; c.lineWidth = big ? Math.max(3, R * 0.025) : Math.max(1.5, R * 0.01);
      c.beginPath(); c.moveTo(C.x + Math.sin(a) * r0, C.y - Math.cos(a) * r0); c.lineTo(C.x + Math.sin(a) * R * 0.96, C.y - Math.cos(a) * R * 0.96); c.stroke();
    }
    // 정답 숫자 반짝 (도와주기)
    const glow = new Set();
    if (hintOn) {
      glow.add(q.h);
      if (q.useMinute) glow.add(q.m ? q.m / 5 : 12);
      if (q.m >= 30) glow.add(q.h % 12 + 1);
    }
    // 숫자
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let n = 1; n <= 12; n++) {
      const a = n * 30 * RAD, rr = R * 0.7, x = C.x + Math.sin(a) * rr, y = C.y - Math.cos(a) * rr;
      if (glow.has(n)) {
        const pulse = 1 + Math.sin(this.t * 6) * 0.12;
        c.fillStyle = 'rgba(255,217,61,0.85)'; c.beginPath(); c.arc(x, y, R * 0.15 * pulse, 0, 7); c.fill();
      }
      c.font = font(Math.round(R * (n % 3 === 0 ? 0.26 : 0.21))); c.fillStyle = n % 3 === 0 ? '#e8505a' : INK;
      c.fillText(String(n), x, y + R * 0.01);
    }
    // 아기 모드 도와주기: 정답 바늘을 흐리게 미리 보여 줌
    if (hintOn && this.modeKey === 'kid') {
      c.globalAlpha = 0.28 + Math.sin(this.t * 5) * 0.1;
      this._hand(C, hourAngle(q.h, q.m), R * 0.52, R * 0.12, HAND_COLORS.hour.main);
      c.globalAlpha = 1;
    }
    // 정답 유지 게이지 (카메라): 시계 테두리에 초록 띠
    if (playing && this.camera && this.holdT > 0) {
      c.strokeStyle = '#3ecf6b'; c.lineWidth = R * 0.09; c.lineCap = 'round';
      c.beginPath(); c.arc(C.x, C.y, R * 1.085, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(this.holdT / this.mode.hold, 0, 1)); c.stroke();
    }
    // 바늘: 긴바늘(파랑) 먼저, 짧은바늘(주황)이 위에
    const okH = playing && this._ok('hour'), okM = playing && this.useMinute && this._ok('minute');
    const minOn = this.state === 'demo' || this.useMinute || this.touchPlay || !q;
    c.globalAlpha = minOn ? 1 : 0.35;
    this._hand(C, this.minDeg, R * 0.82, R * 0.085, HAND_COLORS.minute.main, okM, this.drag?.which === 'minute');
    c.globalAlpha = 1;
    this._hand(C, this.hourDeg, R * 0.55, R * 0.13, HAND_COLORS.hour.main, okH, this.drag?.which === 'hour');
    c.fillStyle = INK; c.beginPath(); c.arc(C.x, C.y, R * 0.08, 0, 7); c.fill();
    c.fillStyle = '#ffd24a'; c.beginPath(); c.arc(C.x, C.y, R * 0.04, 0, 7); c.fill();
    c.restore();
  }

  // 바늘 하나 (끝이 둥근 화살표). ok = 맞는 자리면 초록 테두리
  _hand(C, deg, len, w, color, ok = false, grab = false) {
    const c = this.c, a = deg * RAD;
    c.save(); c.translate(C.x, C.y); c.rotate(a);
    if (ok || grab) { c.strokeStyle = ok ? '#3ecf6b' : 'rgba(255,255,255,0.9)'; c.lineWidth = w * 1.9; c.lineCap = 'round'; c.beginPath(); c.moveTo(0, w * 0.8); c.lineTo(0, -len); c.stroke(); }
    c.fillStyle = color; c.strokeStyle = INK; c.lineWidth = Math.max(2, w * 0.18); c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(-w / 2, w * 0.8); c.lineTo(-w / 2, -len + w * 1.3); c.lineTo(-w, -len + w * 1.3); c.lineTo(0, -len - w * 0.2);
    c.lineTo(w, -len + w * 1.3); c.lineTo(w / 2, -len + w * 1.3); c.lineTo(w / 2, w * 0.8); c.closePath();
    c.fill(); c.stroke();
    c.restore();
  }

  // ── 카메라: 사람 팔 위에 바늘 + 몸 둘레 시계 숫자 ──
  _drawCamPlayers() {
    const c = this.c;
    if (this.state === 'lobby' || this.state === 'over') {
      const roles = this._roles(this.lobbyBodies);
      this.lobbyBodies.forEach((b, i) => {
        const col = HAND_COLORS[roles[i]];
        this._pill(b.headX, Math.max(30, b.headY - 26), col.name, col.main, '#fff', 26);
      });
      return;
    }
    if (!this.active) return;
    const q = this.q;
    for (const p of this.players) {
      const s = this.tracker.slots[p.slot];
      if (!s?.body || !this.tracker.visible(p.slot, 800)) continue;
      const b = s.body, col = HAND_COLORS[p.role];
      const a = p.hand.raw;
      const ox = a ? a.sx : (p.hand.side === 'L' ? b.x[11] : b.x[12]) || b.scx, oy = a ? a.sy : b.scy;
      const R = clamp(b.b * 1.6, 70, 230);
      // 몸 둘레 시계 숫자 (어깨가 시계 가운데)
      if (['ask', 'play'].includes(this.state)) {
        c.save(); c.globalAlpha = 0.85;
        c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 3; c.setLineDash([6, 10]);
        c.beginPath(); c.arc(ox, oy, R, 0, 7); c.stroke(); c.setLineDash([]);
        c.textAlign = 'center'; c.textBaseline = 'middle';
        for (let n = 1; n <= 12; n++) {
          const ang = n * 30 * RAD, x = ox + Math.sin(ang) * R, y = oy - Math.cos(ang) * R;
          const big = n % 3 === 0, rr = big ? 20 : 15;
          c.fillStyle = 'rgba(255,250,240,0.92)'; c.beginPath(); c.arc(x, y, rr, 0, 7); c.fill();
          c.font = font(big ? 22 : 17); c.fillStyle = big ? '#e8505a' : INK; c.fillText(String(n), x, y + 1);
        }
        c.restore();
      }
      // 팔 위 바늘
      if (p.hand.deg != null) {
        const ok = q && this._handOk(p);
        c.save(); c.globalAlpha = 0.9;
        this._hand({ x: ox, y: oy }, p.hand.deg, R * 0.95, clamp(b.b * 0.16, 12, 34), col.main, ok);
        c.restore();
      }
      const label = p.hand.deg == null && this.state === 'play' ? `${col.name} · 팔을 쭉!` : col.name;
      this._pill(b.headX, Math.max(30, b.headY - 26), label, col.main, '#fff', 24);
    }
  }

  // ── 문제 카드: 장면 그림 + 시간 (글을 못 읽어도 소리로 읽어 줌) ──
  _drawQuestion() {
    const c = this.c, q = this.q, W = this.W;
    const narrow = W < this.H;
    const w = narrow ? Math.min(W - 40, 520) : 300, h = narrow ? 130 : 196;
    const x = narrow ? (W - w) / 2 : 20, y = (narrow ? 130 : 20) + (this.lesson ? 62 : 0);
    const k = this.state === 'ask' ? clamp(this.askT / 0.3, 0, 1) : 1;
    c.save(); c.globalAlpha = k;
    this._card(x, y, w, h);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    if (narrow) {
      c.font = efont(64); c.fillText(q.scene.icon, x + 64, y + h / 2);
      c.font = font(56); c.fillStyle = '#e8505a'; c.fillText(shortTime(q.h, q.m), x + w / 2 + 40, y + 52);
      c.font = font(22, 800); c.fillStyle = '#5a4d72'; c.fillText(`${q.scene.text} · ${digital(q.h, q.m)}`, x + w / 2 + 40, y + 100);
    } else {
      c.font = efont(54); c.fillText(q.scene.icon, x + 58, y + 58);
      c.font = font(24, 800); c.fillStyle = '#5a4d72'; c.textAlign = 'left'; c.fillText(q.scene.text, x + 104, y + 58);
      c.textAlign = 'center';
      c.font = font(q.m ? 50 : 64); c.fillStyle = '#e8505a'; c.fillText(shortTime(q.h, q.m), x + w / 2, y + 126);
      c.font = font(22, 800); c.fillStyle = '#7a6b8f'; c.fillText(`${digital(q.h, q.m)}`, x + w / 2, y + 172);
    }
    c.restore();
    if (this.lesson) return;
    // 진행: 하루 중 몇 번째
    const n = this.day.length, dotY = narrow ? y + h + 26 : y + h + 26, gap = 30;
    for (let i = 0; i < n; i++) {
      const dx = (narrow ? W / 2 - (n - 1) * gap / 2 : x + 22) + i * gap;
      c.fillStyle = i < this.qi || (i === this.qi && this.state === 'correct') ? '#ffd93d' : i === this.qi ? '#fff' : 'rgba(255,255,255,0.45)';
      c.strokeStyle = INK; c.lineWidth = 3; c.beginPath(); c.arc(dx, dotY, 10, 0, 7); c.fill(); c.stroke();
    }
  }

  // 첫 화면: 광장 친구들이 똑딱 박자에 맞춰 까딱까딱
  _drawDemoFriends() {
    const c = this.c, W = this.W, H = this.H, wide = W > H;
    const h = wide ? Math.min(H * 0.28, W * 0.135) : Math.min(H * 0.13, W * 0.25);
    const spots = wide ? [[0.79, 0.93, 0.95], [0.92, 0.95, 1], [0.865, 0.6, 1.05]] : [[0.14, 0.42, 1], [0.86, 0.42, 1], [0.5, 0.97, 0.9]];
    this.demoFriends.forEach((s, i) => {
      const [x, y, k] = spots[i], beat = Math.sin(this.t * Math.PI + i * Math.PI);
      c.save(); c.translate(W * x, H * y); c.rotate(beat * 0.09); this._friend(s, 0, -Math.abs(Math.cos(this.t * Math.PI + i)) * h * 0.05, h * k); c.restore();
    });
  }

  // ── 광장에 모인 동물 친구들 ──
  _drawFriends() {
    const c = this.c, W = this.W, H = this.H;
    const n = Math.max(this.day.length, 1), size = Math.min(58, W / (n + 2));
    const y = H - size * 0.75;
    c.save(); c.textAlign = 'center'; c.textBaseline = 'middle';
    this.friends.forEach((f, i) => {
      const tx = W / 2 + (i - (n - 1) / 2) * size * 1.25;
      if (f.x > tx) f.x = tx;
      const hop = f.x < tx ? Math.abs(Math.sin(this.t * 12)) * 12 : Math.abs(Math.sin(this.t * 2 + i)) * 3;
      this._friend(f.scene, f.x, y + size * 0.5 - hop, size * 1.15);
    });
    c.restore();
  }

  // 친구 말풍선 (정답) / 하품 말풍선 (틀림)
  _drawBubble() {
    const c = this.c, C = this.clock;
    if (this.state === 'correct' && this.bubble) {
      const s = this.bubble.scene, age = this.t - this.bubble.born, k = clamp(age / 0.25, 0, 1);
      const narrow = this.W < this.H;
      const x = narrow ? this.W / 2 : this.camera ? 20 : C.x + C.r * 1.4 + 20, y = narrow ? C.y + C.r + 90 : this.camera ? 330 : C.y - 20;
      c.save(); c.globalAlpha = k;
      c.font = font(26, 800);
      const text = s.line, w = Math.max(c.measureText(text).width, c.measureText(s.fname).width + 70) + 46, h = 104;
      const bx = narrow ? x - w / 2 : Math.min(x, this.W - w - 16);
      this._card(bx, y - h / 2, w, h);
      c.textAlign = 'left'; c.textBaseline = 'middle';
      this._friend(s, bx + 40, y + 4, 46);
      c.font = font(22, 900); c.fillStyle = '#e8505a'; c.fillText(s.fname, bx + 70, y - 18);
      c.font = font(26, 800); c.fillStyle = INK; c.fillText(text, bx + 22, y + 26);
      c.restore();
    }
    if (this.yawnBubble && this.t - this.yawnBubble.born < 1.8 && this.state === 'play' && this.q) {
      const age = this.t - this.yawnBubble.born;
      const x = this.W < this.H ? this.W / 2 : C.x - C.r * 1.6 - 60, y = this.W < this.H ? C.y + C.r + 80 : C.y + (this.camera ? 60 : 10);
      c.save(); c.globalAlpha = clamp(Math.min(age / 0.2, (1.8 - age) / 0.3), 0, 1);
      c.textAlign = 'center'; c.textBaseline = 'middle';
      this._friend(this.q.scene, x, y + 36, 76);
      c.font = efont(30); c.fillText('💤', x + 40, y - 36 - Math.sin(this.t * 4) * 6);
      c.restore();
    }
  }

  // 동물 친구 하나: Codex 그림이 있으면 그림, 없으면 이모지. x = 가운데, y = 발끝, h = 키
  _friend(scene, x, y, h) {
    const c = this.c, f = ART.friends[scene.id];
    if (f) { drawFrame(c, f, x, y, h); return; }
    c.save(); c.font = efont(Math.round(h * 0.86)); c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(scene.friend, x, y - h * 0.5); c.restore();
  }

  _pill(x, y, text, bg, fg, size = 24) {
    const c = this.c;
    c.save(); c.font = font(size); c.textAlign = 'center'; c.textBaseline = 'middle';
    const w = c.measureText(text).width + size * 1.1, h = size * 1.6;
    x = clamp(x, w / 2 + 6, this.W - w / 2 - 6);
    c.fillStyle = 'rgba(30,44,96,0.3)'; c.beginPath(); c.roundRect(x - w / 2, y - h / 2 + 4, w, h, h / 2); c.fill();
    c.fillStyle = bg; c.beginPath(); c.roundRect(x - w / 2, y - h / 2, w, h, h / 2); c.fill();
    c.fillStyle = fg; c.fillText(text, x, y + 1);
    c.restore();
  }

  _drawBalloons() {
    const c = this.c;
    for (const b of this.balloons) {
      const bob = Math.sin(this.t * 2.4 + b.x) * 8, y = b.y + bob;
      const s = b.popped ? 1 + b.popped * 3 : clamp((this.t - b.born) / 0.4, 0.2, 1);
      c.save(); c.globalAlpha = b.popped ? clamp(1 - b.popped * 2, 0, 1) : 1;
      c.strokeStyle = INK; c.lineWidth = 3; c.beginPath(); c.moveTo(b.x, y + b.r * s); c.quadraticCurveTo(b.x + 10, y + b.r * s + 40, b.x, y + b.r * s + 80); c.stroke();
      c.fillStyle = b.color; c.lineWidth = 5;
      c.beginPath(); c.ellipse(b.x, y, b.r * 0.92 * s, b.r * s, 0, 0, 7); c.fill(); c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.45)'; c.beginPath(); c.ellipse(b.x - b.r * 0.35 * s, y - b.r * 0.4 * s, b.r * 0.16 * s, b.r * 0.28 * s, -0.5, 0, 7); c.fill();
      c.font = font(Math.round(26 * s)); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff';
      c.lineWidth = 6; c.strokeStyle = INK; c.strokeText(b.label, b.x, y); c.fillText(b.label, b.x, y);
      c.restore();
    }
  }

  _drawFx() {
    const c = this.c;
    for (const f of this.fx) {
      const a = 1 - f.age / f.life;
      c.save();
      if (f.kind === 'spark') { c.globalAlpha = a; c.fillStyle = f.color; c.beginPath(); c.arc(f.x, f.y, f.r * a + 1, 0, 7); c.fill(); }
      else if (f.kind === 'text') {
        c.globalAlpha = Math.min(1, a * 2); c.font = font(f.size); c.textAlign = 'center'; c.textBaseline = 'middle';
        c.lineWidth = 6; c.strokeStyle = '#fff'; c.strokeText(f.text, f.x, f.y); c.fillStyle = f.color; c.fillText(f.text, f.x, f.y);
      }
      c.restore();
    }
  }

  _drawOverlay() {
    const c = this.c, W = this.W, H = this.H;
    if (this.state === 'countdown') {
      const n = Math.max(1, Math.ceil(this.cd)), k = this.cd - Math.floor(this.cd);
      c.save(); c.translate(W / 2, H * 0.5); c.scale(1 + k * 0.4, 1 + k * 0.4);
      c.font = font(170); c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineWidth = 16; c.strokeStyle = INK; c.strokeText(String(n), 0, 0); c.fillStyle = '#ffd93d'; c.fillText(String(n), 0, 0);
      c.restore();
    }
    if (this.state === 'finale') {
      const k = clamp(this.finT / 0.5, 0, 1);
      c.save(); c.globalAlpha = k; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = font(Math.min(76, W / 11)); c.lineWidth = 12; c.strokeStyle = INK;
      const y = this.camera ? H * 0.5 : this.clock.y - this.clock.r - 70;
      c.strokeText('하루 끝! 다 모였어요', W / 2, Math.max(70, y)); c.fillStyle = '#ffd93d'; c.fillText('하루 끝! 다 모였어요', W / 2, Math.max(70, y));
      c.restore();
    }
    if (this.state === 'lobby') this._lobbyText();
    if (this.hold) {
      c.save(); c.fillStyle = 'rgba(20,12,50,0.55)'; c.fillRect(0, 0, W, H);
      this._pill(W / 2, H / 2, '화면 안에 서 주세요', '#fff', INK, 40); c.restore();
    }
    if (this.camera && this.input?.close?.on && ['lobby', 'play', 'ask', 'countdown'].includes(this.state)) {
      const cl = this.input.close, v = this.view;
      this._pill(clamp(v.ox + cl.x / this.W * v.w, 200, W - 200), clamp(v.oy + cl.y / this.H * v.h, 300, H - 160), '한 걸음 뒤로!', '#ffd93d', INK, 30);
    }
    if (this.paused) { c.save(); c.fillStyle = 'rgba(20,12,50,0.3)'; c.fillRect(0, 0, W, H); c.restore(); }
  }

  _card(x, y, w, h) {
    const c = this.c;
    c.save();
    c.beginPath(); c.roundRect(x, y + 7, w, h, 28); c.fillStyle = '#bccbe8'; c.fill();
    c.beginPath(); c.roundRect(x, y, w, h, 28); c.fillStyle = '#fff'; c.fill(); c.restore();
  }

  _lobbyText() {
    const W = this.W, H = this.H;
    if (this.camera) {
      const n = this.lobbyBodies.length;
      const msg = n >= 2 ? '둘이 같이! 큰 사람 = 긴바늘 · 작은 사람 = 짧은바늘 · 풍선을 톡!'
        : n === 1 ? '혼자서 짧은바늘! 풍선을 손으로 톡! (둘이 서면 긴바늘도)'
          : '2~3걸음 뒤에 서 주세요 (1~2명)';
      this._pill(W / 2, H - 46, msg, '#fff', INK, n ? 24 : 28);
    } else {
      this._pill(W / 2, H - 46, '바늘을 손가락으로 돌려요', '#fff', INK, 28);
    }
  }

  _drawDebug() {
    const c = this.c, v = this.input;
    const lines = [];
    if (v) lines.push(`인식 ${v.fps.toFixed(1)}fps · 분리 ${v.segMs.toFixed(0)}ms · 자세 ${v.poseMs.toFixed(0)}ms · ${v.delegate}/${v.poseDelegate}${v.threaded ? ' · 워커' : ''}`);
    const q = this.q;
    lines.push(`상태 ${this.state} · 문제 ${this.qi + 1}/${this.day.length} ${q ? digital(q.h, q.m) : ''} · 짧은 ${this.hourDeg.toFixed(0)}° 긴 ${this.minDeg.toFixed(0)}° · 유지 ${(this.holdT || 0).toFixed(2)}`);
    for (const p of this.players) lines.push(`${HAND_COLORS[p.role].name}: ${p.hand.deg == null ? '팔 없음' : `${p.hand.deg.toFixed(0)}° (${p.hand.side}) 뻗음 ${p.hand.ext.toFixed(2)}`}`);
    c.save(); c.font = '600 16px monospace'; c.textBaseline = 'top';
    c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(this.W - 600, 70, 580, lines.length * 22 + 10);
    c.fillStyle = '#fff'; lines.forEach((l, i) => c.fillText(l, this.W - 592, 76 + i * 22));
    c.restore();
  }
}

export { SCENES };
