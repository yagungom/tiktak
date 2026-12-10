// 시계 계산 + 하루 장면 + 한국어로 시간 읽기
//  각도는 '12시 = 0도, 시계 방향으로 커짐' (3시 = 90도, 6시 = 180도, 9시 = 270도)

export const norm = (a) => ((a % 360) + 360) % 360;
// 두 각도 차이 (0~180)
export const angDiff = (a, b) => { const d = Math.abs(norm(a) - norm(b)); return d > 180 ? 360 - d : d; };
// 각도 부드럽게 따라가기 (359도 → 1도도 짧은 쪽으로)
export const angLerp = (a, b, t) => { let d = norm(b) - norm(a); if (d > 180) d -= 360; if (d < -180) d += 360; return norm(a + d * t); };

export const hourAngle = (h, m = 0) => norm((h % 12) * 30 + m * 0.5);
export const minuteAngle = (m) => norm(m * 6);
// 각도 → 가장 가까운 숫자 (1~12)
export const nearestNumber = (a) => { const n = Math.round(norm(a) / 30) % 12; return n === 0 ? 12 : n; };

// ── 한국어로 시간 읽기 ──
const HOURS = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열', '열한', '열두'];
const MINS = { 0: '', 15: '십오 분', 30: '삼십 분', 45: '사십오 분' };
export function sayTime(h, m) { return `${HOURS[h]} 시${m ? ` ${MINS[m]}` : ''}`; }
// 다시 읽어 줄 때 붙이는 도움말: "짧은바늘은 숫자 팔을, 긴바늘은 숫자 십이를 가리켜요"
//  시계 숫자는 '일, 이, 삼…'으로 읽음 + 뒤에 붙는 '과/와', '을/를'
const SINO = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구', '십', '십일', '십이'];
const HAS_END = [1, 3, 6, 7, 8, 10, 11]; // 받침 있는 숫자 (일·삼·육·칠·팔·십·십일)
const WA = (n) => (HAS_END.includes(n) ? '과' : '와');
const EUL = (n) => (HAS_END.includes(n) ? '을' : '를');
export function hintSpeech(h, m, useMinute) {
  const n2 = h % 12 + 1;
  const hs = m >= 30 ? `짧은바늘은 ${SINO[h]}${WA(h)} ${SINO[n2]} 사이를` : `짧은바늘은 숫자 ${SINO[h]}${EUL(h)}`;
  if (!useMinute) return `${hs} 가리켜요`;
  const mn = m ? m / 5 : 12;
  return `${hs}, 긴바늘은 숫자 ${SINO[mn]}${EUL(mn)} 가리켜요`;
}
export function shortTime(h, m) { return m ? `${h}시 ${m}분` : `${h}시`; }
export function digital(h, m) { return `${h}:${String(m).padStart(2, '0')}`; }

// ── 하루 장면: 시간 순서대로. 맞힐 때마다 그 시간의 동물 친구가 깨어나 광장으로 와요 ──
//  hour: 시계 숫자(1~12) · sky: 하늘 (dawn 새벽 · day 낮 · eve 저녁노을 · night 밤)
//  icon: 장면 그림(이모지) · friend: 동물 친구 · line: 친구가 하는 말
export const SCENES = [
  { id: 'sunrise', hour: 6, sky: 'dawn', text: '해님이 떠요', icon: '🌅', friend: '🐓', fname: '꼬꼬 닭', line: '꼬끼오! 아침이다!' },
  { id: 'wake', hour: 7, sky: 'dawn', text: '일어나요', icon: '⏰', friend: '🐰', fname: '깡총 토끼', line: '잘 잤다~ 기지개 쭉!' },
  { id: 'breakfast', hour: 8, sky: 'day', text: '아침 먹어요', icon: '🍳', friend: '🐻', fname: '곰돌이', line: '냠냠, 꿀빵 최고!' },
  { id: 'school', hour: 9, sky: 'day', text: '유치원 가요', icon: '🎒', friend: '🐥', fname: '삐약 병아리', line: '다녀오겠습니다!' },
  { id: 'blocks', hour: 10, sky: 'day', text: '블록 쌓아요', icon: '🧱', friend: '🐘', fname: '코끼리', line: '높이높이 쌓자!' },
  { id: 'walk', hour: 11, sky: 'day', text: '산책해요', icon: '🌳', friend: '🐢', fname: '느림보 거북', line: '천천히 같이 가요~' },
  { id: 'lunch', hour: 12, sky: 'day', text: '점심 먹어요', icon: '🍚', friend: '🐷', fname: '꿀꿀 돼지', line: '밥 한 그릇 더!' },
  { id: 'nap', hour: 1, sky: 'day', text: '낮잠 자요', icon: '💤', friend: '🐨', fname: '코알라', line: '쿨쿨… 음냐음냐' },
  { id: 'draw', hour: 2, sky: 'day', text: '그림 그려요', icon: '🖍️', friend: '🦊', fname: '여우', line: '무지개를 그렸어!' },
  { id: 'snack', hour: 3, sky: 'day', text: '간식 먹어요', icon: '🍓', friend: '🐿️', fname: '다람쥐', line: '도토리 간식 시간!' },
  { id: 'play', hour: 4, sky: 'day', text: '놀이터에서 놀아요', icon: '🛝', friend: '🐶', fname: '멍멍 강아지', line: '미끄럼틀 슝~' },
  { id: 'home', hour: 5, sky: 'eve', text: '집에 와요', icon: '🏡', friend: '🐱', fname: '야옹 고양이', line: '다녀왔습니다!' },
  { id: 'dinner', hour: 6, sky: 'eve', text: '저녁 먹어요', icon: '🍲', friend: '🐼', fname: '판다', line: '대나무 국수 맛있다!' },
  { id: 'bath', hour: 7, sky: 'night', text: '목욕해요', icon: '🛁', friend: '🦆', fname: '꽥꽥 오리', line: '보글보글 거품 놀이!' },
  { id: 'book', hour: 8, sky: 'night', text: '책 읽어요', icon: '📚', friend: '🐑', fname: '복슬 양', line: '옛날 옛날에…' },
  { id: 'sleep', hour: 9, sky: 'night', text: '잘 자요', icon: '🌙', friend: '🦉', fname: '부엉이', line: '부엉부엉, 잘 자요!' },
];

const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// 하루 문제 만들기: 장면 n개를 고르되 아침 → 밤 순서 유지. 첫 장면은 아침, 마지막은 '잘 자요'
//  useMinute: 긴바늘도 쓰는지 (카메라 둘이 · 폰) · mode.minutes: 앞쪽/뒤쪽 문제에서 나올 수 있는 분
export function makeDay(n, mode, useMinute) {
  const first = Math.random() < 0.5 ? 0 : 1;
  const last = SCENES.length - 1;
  const middle = shuffle(SCENES.slice(first + 1, last).map((_, i) => i + first + 1)).slice(0, Math.max(0, n - 2)).sort((a, b) => a - b);
  const picks = [first, ...middle, last].slice(0, n);
  let prev = -1;
  return picks.map((si, qi) => {
    const s = SCENES[si];
    let m = 0;
    if (useMinute) {
      const pool = mode.minutes[qi < Math.ceil(n / 2) ? 0 : 1];
      m = pool[Math.floor(Math.random() * pool.length)];
      // 같은 시간이 두 번 연달아 나오지 않게
      if (s.hour * 100 + m === prev && pool.length > 1) m = pool.find((x) => x !== m);
    }
    prev = s.hour * 100 + m;
    return { scene: s, h: s.hour, m, useMinute };
  });
}
