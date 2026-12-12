// 녹음 목소리 — assets/voice/ 에 미리 만들어 둔 목소리 파일(mp3)이 있으면 그걸 틀어요
//  · 파일 이름은 '언어 + 문장'으로 정해져요: voiceId('ko', '사과를 찾아요') → 'ko-1a2b3c4d'
//  · 목소리 종류(여자·남자·여자아이·남자아이)마다 폴더가 따로: assets/voice/<종류>/<파일 이름>.mp3
//  · 어떤 파일이 있는지는 assets/voice/index.json 에 적혀 있어요 (목소리 만드는 스크립트가 같이 만듦)
//      { "provider": "melotts+elevenlabs", "sets": { "woman": ["ko-…", …] }, "files": ["en-…", …] }
//      (files = 종류 구분 없이 assets/voice/<파일 이름>.mp3 에 있는 것. 지금은 영어 문장)
//  · 고른 목소리에 없는 문장은 다른 목소리 → 그래도 없거나 재생이 막히면 false → 기기 음성(Web Speech API)
//  · 같은 사이트 안의 파일만 써서 보안 규칙(CSP media-src 'self')을 그대로 지켜요
//  · 이 파일은 가나다·콕콕·틱탁 세 게임에 똑같이 들어 있어요 (고치면 셋 다 같이)
export const VOICE_DIR = 'assets/voice/';

// 목소리 종류 (설정 화면 순서)
export const VOICE_SETS = Object.freeze([
  { key: 'woman', label: '여자' },
  { key: 'man', label: '남자' },
  { key: 'girl', label: '여자아이' },
  { key: 'boy', label: '남자아이' },
]);

const normLang = (lang) => String(lang || 'ko').slice(0, 2).toLowerCase();
const normText = (text) => String(text || '').replace(/\s+/g, ' ').trim();

// FNV-1a 32비트 (UTF-16 글자 단위) → 8자리 16진수. 목소리 목록 스크립트(tools/voice-lines.mjs)도 이 함수를 그대로 씀
export function voiceId(lang, text) {
  const s = `${normLang(lang)}|${normText(text)}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${normLang(lang)}-${h.toString(16).padStart(8, '0')}`;
}

const PROVIDER_NAME = { melotts: 'MeloTTS', typecast: '타입캐스트', elevenlabs: 'ElevenLabs', openai: 'OpenAI', clova: '클로바 보이스', google: 'Google' };

class VoicePlayer {
  constructor() {
    this.sets = null;       // { 종류: Set(파일 id) }. 목록을 못 받으면 빈 객체
    this.chosen = 'woman';  // 설정에서 고른 목소리
    this.audio = null;      // 오디오 하나를 계속 씀 (폰에서 한 번 허락되면 계속 됨)
    this.volume = 1;
    this.provider = '';
    this._loading = null;
    this._stopFn = null;
  }
  get ready() { return !!this.sets; }
  // 들어 있는 목소리 종류 (설정 화면에 보여 줄 것)
  get available() { return this.sets ? VOICE_SETS.filter((v) => this.sets[v.key]?.size) : []; }
  get count() { const k = this._setKey(); return (k ? this.sets[k]?.size || 0 : 0) + (this.sets?.['']?.size || 0); }
  // 설정 화면에 보여 줄 말: 'AI 목소리 494개 · 타입캐스트로 만듦' (무료 플랜은 출처 표기가 필요해요)
  get credit() {
    if (!this.count) return '';
    const by = this.provider.split('+').filter(Boolean).map((p) => PROVIDER_NAME[p] || p).join('·');
    return `AI 목소리 ${this.count}개${by ? ` · ${by}로 만듦` : ''}`;
  }

  // 게임 시작 때 한 번. 목록이 없으면(아직 녹음 전) 조용히 넘어감
  load() {
    if (this._loading) return this._loading;
    if (typeof fetch !== 'function') { this.sets = {}; return Promise.resolve(); }
    this._loading = fetch(`${VOICE_DIR}index.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        const sets = {};
        if (j?.sets && typeof j.sets === 'object') {
          for (const v of VOICE_SETS) if (Array.isArray(j.sets[v.key])) sets[v.key] = new Set(j.sets[v.key]);
        }
        if (Array.isArray(j?.files)) sets[''] = new Set(j.files);   // 종류 없는 파일(영어 등): assets/voice/<id>.mp3
        this.sets = sets;
        this.provider = typeof j?.provider === 'string' ? j.provider : '';
      })
      .catch(() => { this.sets = {}; });
    return this._loading;
  }

  choose(key) { this.chosen = key || 'woman'; }
  // 고른 종류가 없으면 들어 있는 첫 번째 종류
  _setKey() {
    if (!this.sets) return null;
    if (this.sets[this.chosen]?.size) return this.chosen;
    if (this.sets['']) return '';
    return this.available[0]?.key ?? null;
  }
  // 이 문장을 틀 파일 경로 (고른 목소리 → 다른 목소리 순서), 없으면 null
  _file(lang, text) {
    if (!this.sets) return null;
    const id = voiceId(lang, text);
    const order = [this._setKey(), ...VOICE_SETS.map((v) => v.key), ''];
    for (const k of order) {
      if (k == null || !this.sets[k]?.has(id)) continue;
      return k ? `${VOICE_DIR}${k}/${id}.mp3` : `${VOICE_DIR}${id}.mp3`;
    }
    return null;
  }

  has(lang, text) { return !!this._file(lang, text); }

  // 녹음 파일로 한 문장 읽기 → 다 읽으면 true, 파일이 없거나 재생이 막히면 false (그때는 기기 음성으로)
  //  끊겼으면 'stopped'. rate: 빠르기 (아기 모드 천천히). 높낮이는 그대로 두고 빠르기만 바꿈
  play(lang, text, { rate = 1, maxMs = 15000 } = {}) {
    const src = this._file(lang, text);
    if (!src || typeof Audio !== 'function') return Promise.resolve(false);
    this.stop();
    return new Promise((resolve) => {
      let done = false, started = false, timer = 0;
      const a = this.audio || (this.audio = new Audio());
      const finish = (ok) => {
        if (done) return; done = true; clearTimeout(timer);
        a.onended = a.onerror = a.onplaying = null;
        if (this._stopFn === stopMe) this._stopFn = null;
        resolve(ok);
      };
      const stopMe = () => { try { a.pause(); } catch { /* noop */ } finish(started ? 'stopped' : false); };
      this._stopFn = stopMe;
      a.onplaying = () => { started = true; };
      a.onended = () => finish(true);
      a.onerror = () => finish(started ? true : false);
      timer = setTimeout(() => stopMe(), maxMs);
      try {
        a.src = src;
        a.volume = this.volume;
        a.preservesPitch = true;
        a.playbackRate = Math.min(2, Math.max(0.5, rate || 1));
        const p = a.play();
        if (p && p.catch) p.catch(() => finish(false));   // 자동 재생 막힘 → 기기 음성으로
      } catch { finish(false); }
    });
  }

  // 지금 나오는 목소리 끊기
  stop() { const f = this._stopFn; this._stopFn = null; if (f) f(); }
}

export const voice = new VoicePlayer();
