// 틱탁! 시계탑 소리 — 기본 소리 엔진(직접 합성, 음원 파일 없음)에 종소리·새소리·째깍 소리를 더함
//  문제는 미리 녹음한 AI 목소리(assets/voice/)로 읽어 주고, 녹음이 없는 문장은 브라우저에 들어 있는 한국어 읽기 기능(음성 합성)으로 읽어요.
import { Sound } from './audio.js';
import { voice } from './voice.js';

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

export class GameSound extends Sound {
  constructor() {
    super();
    this.voiceOn = true;
    this.voice = null;
    this._sayToken = 0;
    voice.load();
    this._pickVoice();
    try { speechSynthesis?.addEventListener?.('voiceschanged', () => this._pickVoice()); } catch { /* 없음 */ }
  }

  _noise(dur, { type = 'bandpass', freq = 1800, q = 1.2, vol = 0.4, when = 0, slideTo = null } = {}) {
    if (!this.ctx || !this.noise) return;
    const t = this.ctx.currentTime + when;
    const src = this.ctx.createBufferSource(); src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(freq, t);
    if (slideTo) f.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t); src.stop(t + dur + 0.05);
  }

  // 오래 울리는 종: 기본음 + 종 특유의 배음들이 천천히 사라짐
  _bell(freq, { vol = 0.3, when = 0, len = 2.4 } = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    for (const [k, v, d] of [[1, 1, 1], [2.0, 0.5, 0.7], [2.76, 0.35, 0.5], [5.4, 0.18, 0.3], [0.5, 0.25, 1.1]]) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.value = freq * k;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol * v, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + len * d);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + len * d + 0.05);
    }
  }

  // 정답: 댕~ (시계탑 종) + 꼬마 새 삐삐
  ding() { this.sfx(() => { this._bell(midi(67), { vol: 0.32 }); this._bell(midi(74), { vol: 0.16, when: 0.04, len: 1.6 }); }); }
  chirp(when = 0.35) {
    this.sfx(() => {
      for (let i = 0; i < 3; i++) this.tone(2200, 0.07, { type: 'sine', vol: 0.12, when: when + i * 0.11, slide: 3400 });
    });
  }
  // 하루를 다 채우면: 금빛 종 여러 번
  goldBell() { this.sfx(() => [0, 4, 7, 12].forEach((s, i) => this._bell(midi(64 + s), { vol: 0.24, when: i * 0.32, len: 2.6 }))); }
  firework(when = 0) {
    this.sfx(() => {
      this._noise(0.25, { type: 'highpass', freq: 1200, slideTo: 3500, vol: 0.12, when });
      this._noise(0.7, { type: 'lowpass', freq: 1600, slideTo: 200, vol: 0.4, when: when + 0.28 });
      this.tone(110, 0.4, { type: 'sine', vol: 0.3, slide: 50, when: when + 0.28 });
    });
  }
  // 틀린 곳: 친구가 하품 "하아~암"
  yawn() { this.sfx(() => { this.tone(520, 0.55, { type: 'triangle', vol: 0.14, slide: 300 }); this.tone(330, 0.5, { type: 'sine', vol: 0.1, when: 0.5, slide: 250 }); }); }
  // 째깍째깍 (문제를 푸는 동안 아주 작게)
  tick(hi = false) { this.sfx(() => this.tone(hi ? 1500 : 1100, 0.03, { type: 'square', vol: 0.025 })); }
  // 바늘이 숫자를 지날 때 '딸깍'
  click() { this.sfx(() => this.tone(1800, 0.02, { type: 'sine', vol: 0.05 })); }
  // 손맛: 낮은 '퍽' 위에 짧은 '착' (p = 세기 0~1). 다른 소리와 겹쳐서 맞는 느낌을 더함
  pow(p = 0.5) {
    this.sfx(() => {
      this.tone(150 + p * 50, 0.1 + p * 0.06, { type: 'sine', vol: 0.2 + p * 0.25, slide: 55 });
      this._noise(0.05, { type: 'highpass', freq: 3000, vol: 0.1 + p * 0.14 });
    });
  }
  pop() { this.sfx(() => { this.tone(660, 0.08, { type: 'triangle', vol: 0.25, slide: 1200 }); this._noise(0.08, { type: 'highpass', freq: 2000, vol: 0.2 }); }); }
  whoosh() { this.sfx(() => this._noise(0.3, { type: 'bandpass', freq: 500, slideTo: 2400, q: 0.8, vol: 0.2 })); }

  // ── 소리 내어 읽기 ──
  _pickVoice() {
    try {
      const vs = speechSynthesis.getVoices() || [];
      this.voice = vs.find((v) => /ko[-_]KR/i.test(v.lang) && /google|samsung|yuna|female/i.test(v.name)) || vs.find((v) => /^ko/i.test(v.lang)) || null;
    } catch { this.voice = null; }
  }
  get canSpeak() { return typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined'; }
  // 소리 내어 읽기: 문장마다 녹음한 AI 목소리(assets/voice/)가 있으면 그걸, 없으면 기기 음성으로
  //  text 는 문장 하나 또는 여러 개(차례로 읽음). 앞에 읽던 건 끊음
  say(text, { rate = 0.92, pitch = 1.15 } = {}) {
    if (!this.voiceOn || !this.sfxOn) return;
    const list = [].concat(text).filter(Boolean);
    this.hush();
    const token = ++this._sayToken;
    this.speaking = true;
    (async () => {
      for (const t of list) {
        if (token !== this._sayToken) return;
        const ok = await voice.play('ko', t, { rate: rate / 0.92 });
        if (token !== this._sayToken) return;
        if (ok === false) await this._tts(t, rate, pitch);
      }
    })().finally(() => { if (token === this._sayToken) this.speaking = false; });
  }
  // 녹음이 있을 때만 읽기 (하품 소리처럼 기기 음성으로는 어색한 말)
  sayRecorded(text) {
    if (!this.voiceOn || !this.sfxOn || this.speaking || !voice.has('ko', text)) return; // 문제를 읽는 중이면 끊지 않음
    this.say(text);
  }
  _tts(text, rate, pitch) {
    return new Promise((resolve) => {
      if (!this.canSpeak) { resolve(); return; }
      let done = false;
      const finish = () => { if (!done) { done = true; clearTimeout(timer); resolve(); } };
      const timer = setTimeout(finish, 2500 + text.length * 180);
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'ko-KR'; u.rate = rate; u.pitch = pitch; u.volume = 1;
        if (this.voice) u.voice = this.voice;
        u.onend = u.onerror = finish;
        speechSynthesis.speak(u);
      } catch { finish(); } // 읽기 기능이 없으면 글자만
    });
  }
  hush() { this._sayToken = (this._sayToken || 0) + 1; this.speaking = false; voice.stop(); try { if (this.canSpeak) speechSynthesis.cancel(); } catch { /* noop */ } }
  get recorded() { return voice.count; }
  get credit() { return voice.credit; }
}
