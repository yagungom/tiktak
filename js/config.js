// ─────────────────────────────────────────────────────────────
//  틱탁! 시계탑 설정 — 숫자만 바꿔서 규칙·난이도를 조절할 수 있어요
//  하루 장면(시간·동물 친구)은 js/clock.js 에 있어요
// ─────────────────────────────────────────────────────────────

// 온라인 랭킹 (Supabase) — 와르르 캐치·뻥! 승부차기·딱! 홈런·꼼짝! 무궁화와 같은 프로젝트. 둘 다 비워두면 "우리 기기 기록"만 동작합니다.
// 키는 publishable(anon) 키: 원래 브라우저에 공개되는 값이고, 보안은 서버 쪽 RLS·검증 함수가 담당합니다.
// ⚠ service_role / secret 키는 절대 넣지 마세요. 처음 한 번 supabase/schema.sql 을 SQL Editor 에서 실행해야 켜집니다.
export const ONLINE = Object.freeze({
  SUPABASE_URL: 'https://hofykldrsauhmwepehnf.supabase.co',
  SUPABASE_KEY: 'sb_publishable_JzCBAjrAhOgG9ZOqKhwz4Q_92R80GrW',
});

// 사람 인식 엔진·모델 (이 폴더에 같이 들어 있어 외부 서버를 부르지 않습니다)
export const PATHS = Object.freeze({
  BUNDLE: 'vendor/mediapipe/vision_bundle.mjs',
  WASM: 'vendor/mediapipe/wasm',
  SEG_MODEL: 'models/selfie_segmentation.tflite',
  POSE_MODELS: { full: 'models/pose_landmarker_full.task', lite: 'models/pose_landmarker_lite.task' },
});

// 카메라 모드 화면 (16:9 고정). 폰 모드는 폰 화면에 맞춰 늘어남 (짧은 쪽 = 720)
export const SCREEN = Object.freeze({ W: 1280, H: 720 });

// 카메라 속 사람을 화면 어디에 놓을지 (위쪽은 시계탑 자리라서 조금 줄여서 아래에 붙임)
export const PERSON_VIEW = Object.freeze({ scale: 0.86, bottom: 720 });

// 인식할 사람 수: 혼자면 짧은바늘, 둘이면 큰 사람 = 긴바늘 · 작은 사람 = 짧은바늘
export const MAX_PLAYERS = 2;
// 바늘 색
export const HAND_COLORS = Object.freeze({
  hour: { name: '짧은바늘', main: '#ff7a3c', dark: '#b8480f', light: '#ffe0cc' },
  minute: { name: '긴바늘', main: '#3d8bff', dark: '#1f56b0', light: '#d6e6ff' },
});

export const RULES = Object.freeze({
  MIN_Q_SEC: 1.0,           // 한 문제를 이보다 빨리 맞힐 수는 없음 (랭킹 서버도 같은 숫자로 확인: 10 = 0.1초 단위)
  MAX_Q_SEC: 300,           // 한 문제에 이보다 오래 걸리면 랭킹에 안 올라감 (서버: 3000)
  COUNTDOWN_SEC: 3,
  ASK_SEC: 1.3,             // 문제를 읽어 주는 동안은 판정하지 않음
  CORRECT_SEC: 3.0,         // 맞힌 뒤 종소리·친구 등장 장면
  FINALE_SEC: 5.5,          // 하루를 다 채우면 불꽃놀이
  REPEAT_SEC: 9,            // 못 맞히면 이 간격으로 다시 읽어 줌
  REPEAT_MAX: 3,
  ABSENT_PAUSE_MS: 2500,    // 카메라에 아무도 안 보이면 이 시간 뒤 잠깐 멈춤
  RETURN_MS: 800,

  // 📺 카메라: 팔 = 시곗바늘. 어깨 → 손목 방향이 바늘 방향 (화면에 보이는 대로, 위 = 12시, 오른쪽 = 3시)
  ARM_MIN: 0.8,             // 어깨~손목 거리가 어깨 폭의 이만큼 이상이어야 '뻗은 팔' (구부리면 바늘 없음)
  ARM_SWITCH: 25,           // 다른 팔로 바꿔 잡으려면 이만큼(도) 더 '움직인 팔'이어야 함 (깜빡임 방지)
  SMOOTH: 0.45,             // 바늘 각도 부드럽게 (0 = 그대로, 1 = 안 움직임)
  WRONG_HOLD: 1.8,          // 틀린 곳을 이만큼 가리키고 있으면 친구가 "아직 졸려요~"
  YAWN_GAP: 4,              // "아직 졸려요~" 사이 최소 간격
  // 📱 폰: 손가락을 떼는 순간 확인
});

// 난이도 (시작 화면에서 고름)
//  questions: 하루 문제 수 · tolH/tolM: 짧은바늘/긴바늘 허용 각도(±도, 숫자 사이 = 30도)
//  hold: 맞는 곳을 이 시간(초)만큼 가리키면 정답 (카메라) · hint: 이 시간 뒤 정답 숫자가 반짝 (도와주기)
//  minutes: 긴바늘을 쓸 때 나오는 분 (앞쪽 문제 / 뒤쪽 문제)
export const MODES = Object.freeze({
  normal: { label: '일반', emoji: '🧑', questions: 8, tolH: 15, tolM: 16, hold: 1.0, hint: 12, minutes: [[0, 30], [0, 30, 15, 45]] },
  kid: { label: '아기', emoji: '🍼', questions: 6, tolH: 22, tolM: 26, hold: 0.7, hint: 5, minutes: [[0], [0]] },
});

// 인식 화질: 사람 분리 입력 크기 + 자세 인식 입력 크기·모델 (와르르 캐치와 같음)
export const QUALITY = Object.freeze({
  best: { segW: 384, segH: 216, poseW: 640, poseH: 360, pose: 'full', label: '최고 (정확, 최신 폰)' },
  high: { segW: 384, segH: 216, poseW: 512, poseH: 288, pose: 'lite', label: '고화질' },
  normal: { segW: 288, segH: 162, poseW: 448, poseH: 252, pose: 'lite', label: '표준' },
  low: { segW: 224, segH: 126, poseW: 384, poseH: 216, pose: 'lite', label: '절전' },
});
