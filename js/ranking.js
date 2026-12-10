// 우리 기기 기록 + 랭킹 데이터 형식 통일 (온라인 응답과 같은 모양)
//  기록 1개 = 하루(아침~밤 문제 전부)를 다 맞힌 한 판:
//   { team, mode(normal/kid), input(camera/touch), players, stages(맞힌 문제 수), time(초), log(문제마다 0.1초 단위) }
//  순위: 걸린 시간이 짧을수록 위 (문제 수는 난이도마다 같음)
import { store, periodStart, uid, niceStep } from './util.js';

const KEY = 'tiktak.records.v1';
const MAX = 1500;

export function loadLocal() {
  const arr = store.get(KEY, []);
  return Array.isArray(arr) ? arr.filter((r) => r && typeof r.stages === 'number' && typeof r.time === 'number') : [];
}

export function addLocal(rec) {
  const arr = loadLocal();
  const row = { id: uid(), ts: Date.now(), ...rec };
  arr.push(row);
  if (arr.length > MAX) arr.splice(0, arr.length - MAX);
  store.set(KEY, arr);
  return row;
}

export function clearLocal() { store.remove(KEY); }

// 시간 막대그래프: 구간 폭 = niceStep(가장 느린 기록 / 10) — 서버 SQL 과 같은 규칙 (0.1초 단위로 계산)
export function timeBins(dsList) {
  if (!dsList.length) return { step: 1, bins: [] };
  const step = niceStep(Math.max(...dsList) / 10);
  const m = new Map();
  for (const d of dsList) { const b = Math.floor(d / step) * step; m.set(b, (m.get(b) || 0) + 1); }
  return { step, bins: [...m.entries()].sort((a, b) => a[0] - b[0]).map(([b, c]) => ({ b: b / 10, c })) };
}

export function buildBoard(rows, my = null) {
  const sorted = [...rows].sort((a, b) => a.time - b.time || a.ts - b.ts);
  // 순위 = 나보다 빠른 기록 수 + 1 (시간이 같으면 공동 순위)
  const rankOf = (t) => sorted.filter((x) => x.time < t).length + 1;
  const top = sorted.slice(0, 10).map((r) => ({ rank: rankOf(r.time), team: r.team, stages: r.stages, time: r.time, players: r.players, at: r.ts }));
  const { step, bins } = timeBins(rows.map((r) => Math.round(r.time * 10)));
  return { total: rows.length, best: sorted[0]?.time || 0, top, bins, step: step / 10, my_rank: my ? rankOf(my.time) : null };
}

export function localBoard({ mode, input, period, my = null }) {
  const from = periodStart(period);
  const rows = loadLocal().filter((r) => r.mode === mode && (r.input || 'camera') === input && r.ts >= from);
  return buildBoard(rows, my);
}

// 서버 응답(시간은 0.1초 단위) → 화면용 (초)
export function normalizeOnline(data) {
  if (!data || typeof data !== 'object') return { total: 0, best: 0, top: [], bins: [], step: 1, my_rank: null };
  return {
    total: Number(data.total) || 0,
    best: (Number(data.best) || 0) / 10,
    step: (Number(data.step) || 10) / 10,
    top: Array.isArray(data.top) ? data.top.map((t) => ({ ...t, stages: Number(t.stages), time: Number(t.time) / 10, at: Date.parse(t.at) || Date.now() })) : [],
    bins: Array.isArray(data.bins) ? data.bins.map((x) => ({ b: Number(x.b) / 10, c: Number(x.c) })) : [],
    my_rank: data.my_rank == null ? null : Number(data.my_rank),
  };
}
