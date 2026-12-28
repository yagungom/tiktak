// 따라 하기 (처음 한 번): 바늘 맞추기 → (폰 일반 모드) 긴바늘 맞추기 → 시간을 듣고 맞추기.  틀은 js/coach.js
//  맞았는지 보는 법은 진짜 놀이의 것(_ok · _handOk)을 그대로 씀
import { Coach, at } from './coach.js';
import { SCENES, sayTime } from './clock.js';
import { HAND_COLORS } from './config.js';

export const KEY = 'tk.learned';
const SAY_AT = 2.8, SAY_AGAIN = 7; // 시간을 말해 주는 때 (초). 따라 하기 말이 끝난 다음
const LEN = { hour: 0.5, minute: 0.72 }; // 손가락이 짚을 바늘 자리 (시계 반지름 기준)

export function startLearn(G, opts) {
  const touch = !G.camera, duo = G.players.length > 1, both = touch && G.modeKey !== 'kid';
  const shirt = HAND_COLORS.hour.main, scene = (h) => SCENES.find((s) => s.hour === h);
  let from = 0, to = 0, say = Infinity, ok = false;
  G.state = 'play'; G.lesson = true; G.players.forEach((p) => p.hand.reset());

  // which = 이번에 돌릴 바늘 (폰). 카메라는 팔이 곧 바늘이라 다 같이
  const ask = (h, which, start, speak = false) => () => {
    G.day = [{ h, m: 0, scene: scene(h), useMinute: touch ? which === 'minute' || (both && speak) : duo }]; G.qi = 0;
    G.lessonHand = which; G.drag = null; G.holdT = 0; G.askT = 9; G.playT = speak ? 0 : 99; ok = false; // playT 99 = 가리킬 숫자가 반짝
    if (start != null) G[which === 'hour' ? 'hourDeg' : 'minDeg'] = start;
    from = start; to = which === 'hour' ? h * 30 : 360;
    if (G.sky !== scene(h).sky) { G.sky = scene(h).sky; G.bgCache = null; }
    say = speak ? SAY_AT : Infinity;
  };
  const right = () => (touch ? !G.drag && G._ok(G.lessonHand) : G.players.every((p) => G._handOk(p)));
  const tick = (dt, t) => {
    if (t > say) { say += SAY_AGAIN; G.sound.say(`${sayTime(G.q.h, G.q.m)}!`); if (t > SAY_AT + SAY_AGAIN) G.playT = 99; } // 두 번째부터는 숫자도 반짝
    if (touch) { ok = right(); return; }
    G.holdT = right() ? G.holdT + dt : Math.max(0, G.holdT - dt * 2);
    ok = G.holdT >= G.mode.hold;
  };
  const leave = () => { // 맞춘 순간: 바늘을 딱 맞추고 새가 나옴
    G.hourDeg = G.q.h * 30; if (G.q.useMinute) G.minDeg = 0;
    G.flash = 1; G.bird = 0.001; G.sound.ding(); G.sound.chirp(); const C = G.clock; G._spark({ x: C.x, y: C.y - C.r }, '#ffd93d', 24);
  };
  const finger = () => {
    const C = G.clock, r = C.r * LEN[G.lessonHand], pt = (d) => ({ x: (C.x + Math.sin(d * Math.PI / 180) * r) / G.W, y: (C.y - Math.cos(d * Math.PI / 180) * r) / G.H });
    const q = G.coach.t % 2.6, k = at(q, 0.5, 0, 1.7, 1), d = from + (to - from) * k;
    return { ...pt(d), press: at(q, 0.2, 0, 0.45, 1, 1.8, 1, 2.1, 0) };
  };
  // 어린이가 팔을 옆으로(3시) · 다른 쪽 옆으로(9시) 쭉
  const arm = (side) => (q) => {
    const k = at(q, 0.2, 0, 0.8, 1, 1.9, 1, 2.3, 0), out = [side * (58 + 74 * k), 74 - 72 * k], down = [-side * 58, 74];
    return { shirt, L: side < 0 ? out : down, R: side > 0 ? out : down, face: k > 0.8 ? 'open' : 'smile' };
  };
  const common = { side: 'R', tick, leave, done: () => ok, help: () => { ok = true; } };
  const steps = touch ? [
    { ...common, id: both ? 'turn-short' : 'turn', say: both ? '짧은바늘을 숫자 3으로 돌려요!' : '바늘을 숫자 3으로 돌려요!', enter: ask(3, 'hour', 0), finger },
    ...(both ? [{ ...common, id: 'long', say: '이제 긴바늘을 맨 위로 돌려요!', enter: ask(3, 'minute', 240), finger }] : []),
    { ...common, id: 'listen', say: '시간을 듣고 바늘을 맞춰요!', enter: ask(6, 'hour', 90, true), finger: () => (G.coach.t > SAY_AT + 2 ? finger() : null) },
  ] : [
    { ...common, id: duo ? 'arms' : 'arm', say: duo ? '위로는 긴바늘, 옆으로는 짧은바늘!' : '팔을 쭉 뻗어 숫자 3을 가리켜요!', enter: ask(3, 'hour', null), kid: arm(1), loop: 2.6 },
    { ...common, id: 'listen', say: '시간을 듣고 바늘을 맞춰요!', enter: ask(9, 'hour', null, true), kid: arm(-1), loop: 2.6 },
  ];
  const coach = G.coach = new Coach({ ...opts, key: KEY, input: touch ? 'touch' : 'camera', low: !touch, here: () => touch || G.players.some((p) => G.tracker.visible(p.slot, 1200)), steps });
  const end = opts.onDone; coach.onDone = () => { G.lesson = false; end(); };
  return coach;
}
