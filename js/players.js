// 카메라 속 사람 → 시곗바늘: 사람마다 몸·손 위치를 화면 좌표로 바꾸고, 같은 사람을 계속 따라가며, 팔 방향을 잼
//  · 몸 위치·사람 따라가기는 꼼짝! 무궁화 players.js 와 같음 (몸 가운데 위치가 가장 가까운 사람 = 같은 사람)
//  · 팔 = 바늘: 어깨 → 손목 방향 (화면에 보이는 대로, 위 = 12시 · 오른쪽 = 3시). 두 팔 중 '더 움직인 팔'(아래로 늘어뜨린 쪽 말고)을 씀
import { RULES } from './config.js';
import { norm, angDiff, angLerp } from './clock.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const HANDS = [[15, 17, 19, 21], [16, 18, 20, 22]];

// 인식 결과(0~1 비율) → 화면 좌표. view = { ox, oy, w, h }
export function bodyFrom(person, view) {
  const a = person.lm, n = 33;
  const x = new Float32Array(n), y = new Float32Array(n), v = new Float32Array(n);
  for (let i = 0; i < n; i++) { x[i] = view.ox + a[i * 3] * view.w; y[i] = view.oy + a[i * 3 + 1] * view.h; v[i] = a[i * 3 + 2]; }
  const shoulder = Math.hypot(x[11] - x[12], y[11] - y[12]);
  const torso = Math.hypot((x[11] + x[12]) / 2 - (x[23] + x[24]) / 2, (y[11] + y[12]) / 2 - (y[23] + y[24]) / 2);
  const b = Math.max(shoulder, torso * 0.62, 18);         // 몸 크기 기준
  const scx = (x[11] + x[12]) / 2, scy = (y[11] + y[12]) / 2;
  const hipx = (x[23] + x[24]) / 2;
  const cx = v[23] > 0.4 && v[24] > 0.4 ? (scx * 0.6 + hipx * 0.4) : scx;
  const headY = Math.min(y[0], y[2], y[5]) - b * 0.55;
  const hands = [];
  const hr = clamp(b * 0.42, 22, 95);
  for (const [w, pk, ix, th] of HANDS) {
    if (Math.max(v[w], v[ix]) < 0.35) continue;
    const kx = (x[pk] + x[ix] + x[th]) / 3, ky = (y[pk] + y[ix] + y[th]) / 3;
    hands.push({ x: x[w] + (kx - x[w]) * 1.25, y: y[w] + (ky - y[w]) * 1.25, r: hr });
  }
  return { x, y, v, b, cx, cy: scy, scx, scy, headY, headX: v[0] > 0.3 ? x[0] : scx, hands, near: person.near };
}

export class Tracker {
  constructor() { this.slots = []; this.seq = -1; }

  // 대기실: 지금 보이는 사람들을 왼쪽부터 차례로 (최대 4명)
  preview(persons, view, max) {
    return persons.map((p) => bodyFrom(p, view)).sort((a, b) => a.cx - b.cx).slice(0, max);
  }

  // 게임 시작: 보이는 사람마다 자리 하나
  lock(bodies) {
    this.slots = bodies.map((b) => ({ body: b, prevHands: b.hands, cx: b.cx, seen: performance.now(), fresh: true }));
    return this.slots.length;
  }

  // 새 인식 결과가 왔을 때만 호출. 자리마다 가장 가까운 사람을 짝지음
  update(persons, view, W) {
    const bodies = persons.map((p) => bodyFrom(p, view));
    const used = new Set();
    const now = performance.now();
    // 가까운 순서대로 짝짓기 (몸 가운데 x 거리)
    const pairs = [];
    this.slots.forEach((s, si) => bodies.forEach((b, bi) => pairs.push({ si, bi, d: Math.abs(b.cx - s.cx) })));
    pairs.sort((a, b) => a.d - b.d);
    const done = new Set();
    for (const p of pairs) {
      if (done.has(p.si) || used.has(p.bi)) continue;
      if (p.d > W * 0.22) continue;
      const s = this.slots[p.si], b = bodies[p.bi];
      s.prevHands = s.body?.hands || b.hands;
      s.body = b; s.cx = s.cx * 0.5 + b.cx * 0.5; s.seen = now; s.fresh = true;
      used.add(p.bi); done.add(p.si);
    }
    this.slots.forEach((s, si) => { if (!done.has(si)) s.fresh = false; });
  }

  visible(i, ms = 600) { const s = this.slots[i]; return !!s && performance.now() - s.seen < ms; }
}

// 팔 하나의 방향 (0~360도, 12시 = 0) + 뻗은 정도(어깨 폭 단위)
function armOf(body, s, w) {
  if (body.v[s] < 0.4 || body.v[w] < 0.4) return null;
  const dx = body.x[w] - body.x[s], dy = body.y[w] - body.y[s];
  const ext = Math.hypot(dx, dy) / body.b;
  return { deg: norm(Math.atan2(dx, -dy) * 180 / Math.PI), ext, sx: body.x[s], sy: body.y[s], wx: body.x[w], wy: body.y[w] };
}

// 사람 한 명의 바늘 (부드럽게 + 팔 바꿀 때 깜빡이지 않게)
export class ArmHand {
  constructor() { this.reset(); }
  reset() { this.side = null; this.deg = null; this.raw = null; this.ext = 0; this.lastNum = 0; }

  update(body) {
    if (!body) { this.raw = null; return; }
    // 화면 왼쪽 팔 = 11→15, 화면 오른쪽 팔 = 12→16
    const arms = { L: armOf(body, 11, 15), R: armOf(body, 12, 16) };
    const score = (a) => (a && a.ext >= RULES.ARM_MIN ? angDiff(a.deg, 180) : -1); // 아래로 늘어뜨린 팔일수록 점수 낮음
    const sL = score(arms.L), sR = score(arms.R);
    let side = this.side;
    if (side == null || score(arms[side]) < 0) side = sL >= sR ? 'L' : 'R';
    const other = side === 'L' ? 'R' : 'L';
    if (score(arms[other]) > score(arms[side]) + RULES.ARM_SWITCH) side = other;
    const a = arms[side];
    if (!a || a.ext < RULES.ARM_MIN) { this.raw = null; this.deg = null; this.side = null; return; }
    this.side = side; this.raw = a; this.ext = a.ext;
    this.deg = this.deg == null ? a.deg : angLerp(this.deg, a.deg, 1 - RULES.SMOOTH);
  }
}
