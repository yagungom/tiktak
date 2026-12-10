// 녹음 목소리 — assets/voice/ 에 미리 만들어 둔 목소리 파일(mp3)이 있으면 그걸 틀어요
//  · 파일 이름은 '언어 + 문장'으로 정해져요: voiceId('ko', '사과를 찾아요') → 'ko-1a2b3c4d' → assets/voice/ko-1a2b3c4d.mp3
//  · 어떤 파일이 있는지는 assets/voice/index.json 에 적혀 있어요 (목소리 만드는 스크립트가 같이 만듦)
//  · 파일이 없거나, 문장을 고쳐서 이름이 달라졌거나, 재생이 막히면 false → 원래처럼 기기 음성(Web Speech API)으로 읽어요
//  · 같은 사이트 안의 파일만 써서 보안 규칙(CSP media-src 'self')을 그대로 지켜요
//  · 이 파일은 가나다·콕콕·틱탁 세 게임에 똑같이 들어 있어요 (고치면 셋 다 같이)
export const VOICE_DIR = 'assets/voice/';

const normLang = (lang) => String(lang || 'ko').slice(0, 2).toLowerCase();
const normText = (text) => String(text || '').replace(/\s+/g, ' ').trim();

// FNV-1a 32비트 (UTF-16 글자 단위) → 8자리 16진수. 목소리 목록 스크립트(tools/voice-lines.mjs)도 이 함수를 그대로 씀
export function voiceId(lang, text) {
  const s = `${normLang(lang)}|${normText(text)}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${normLang(lang)}-${h.toString(16).padStart(8, '0')}`;
}

class VoicePlayer {
  constructor() {
    this.files = null;      // 있는 파일 id 모음 (Set). 목록을 못 받으면 빈 Set
    this.audio = null;      // 오디오 하나를 계속 씀 (폰에서 한 번 허락되면 계속 됨)
    this.volume = 1;
    this.provider = '';
    this._loading = null;
    this._stopFn = null;
  }
  get ready() { return !!this.files; }
  get count() { return this.files ? this.files.size : 0; }
  // 설정 화면에 보여 줄 말: 'AI 목소리 494개 · ElevenLabs로 만듦' (무료 플랜은 출처 표기가 필요해요)
  get credit() {
    if (!this.count) return '';
    const by = { elevenlabs: 'ElevenLabs', openai: 'OpenAI' }[this.provider] || this.provider;
    return `AI 목소리 ${this.count}개${by ? ` · ${by}로 만듦` : ''}`;
  }

  // 게임 시작 때 한 번. 목록이 없으면(아직 녹음 전) 조용히 넘어감
  load() {
    if (this._loading) return this._loading;
    if (typeof fetch !== 'function') { this.files = new Set(); return Promise.resolve(); }
    this._loading = fetch(`${VOICE_DIR}index.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { this.files = new Set(Array.isArray(j?.files) ? j.files : []); this.provider = typeof j?.provider === 'string' ? j.provider : ''; })
      .catch(() => { this.files = new Set(); });
    return this._loading;
  }

  has(lang, text) { return !!this.files && this.files.has(voiceId(lang, text)); }

  // 녹음 파일로 한 문장 읽기 → 다 읽으면 true, 파일이 없거나 재생이 막히면 false (그때는 기기 음성으로)
  //  rate: 빠르기 (아기 모드 천천히). 높낮이는 그대로 두고 빠르기만 바꿈
  play(lang, text, { rate = 1, maxMs = 15000 } = {}) {
    if (!this.has(lang, text) || typeof Audio !== 'function') return Promise.resolve(false);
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
        a.src = `${VOICE_DIR}${voiceId(lang, text)}.mp3`;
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
