// 카메라 + 인식 연결 (와르르 캐치 vision.js 를 고친 것)
// 무거운 인식(자세·사람 분리)은 별도 처리(Web Worker)에서 돌리고, 여기서는 화면 합성만 → 게임 화면이 끊기지 않음
// 워커를 못 쓰는 브라우저에서는 같은 코드(vision-core.js)를 화면 쪽에서 그대로 실행
// 개인정보: 카메라 영상은 이 기기의 메모리 안에서만 처리되고, 저장·전송되지 않습니다.
import { PATHS, QUALITY, SCREEN, MAX_PLAYERS } from './config.js';
import { VisionCore } from './vision-core.js';

const abs = (p) => new URL(p, document.baseURI).href;

export class CameraVision {
  constructor({ quality = 'high', mirror = true } = {}) {
    this.kind = 'camera';
    this.W = SCREEN.W; this.H = SCREEN.H;
    this.mirror = mirror;
    this.video = document.createElement('video');
    this.video.muted = true; this.video.playsInline = true; this.video.setAttribute('playsinline', '');
    this.person = document.createElement('canvas'); this.person.width = this.W; this.person.height = this.H;
    this.pctx = this.person.getContext('2d');
    this.frameCv = document.createElement('canvas'); this.frameCv.width = this.W; this.frameCv.height = this.H;
    this.fctx = this.frameCv.getContext('2d');
    // 사람 합성 방식: true = 영상은 매 프레임(부드러움) / false = 인식된 프레임만(가벼움)
    this.live = true;
    this.stream = null; this.running = false;
    this.coverage = 0; this.segMs = 0; this.poseMs = 0; this.fps = 0; this._fpsT = performance.now(); this._fpsN = 0;
    this.hasFrame = false; this.persons = []; this.poseSeq = 0; this.poseAt = 0;
    this.close = { on: false, x: 0, y: 0, ratio: 0 };
    this.delegate = '-'; this.poseDelegate = '-'; this.threaded = false;
    this.worker = null; this.core = null; this.busy = false; this.fid = 0;
    this.useWorker = typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined'
      && typeof createImageBitmap === 'function' && !/[?&]noworker/.test(location.search);
    this.setQuality(quality);
  }

  setQuality(q) {
    const p = QUALITY[q] || QUALITY.high;
    this.quality = QUALITY[q] ? q : 'high';
    this.SW = p.segW; this.SH = p.segH; this.PW = p.poseW; this.PH = p.poseH; this.poseKind = p.pose;
    this.small = document.createElement('canvas'); this.small.width = this.PW; this.small.height = this.PH;
    this.sctx = this.small.getContext('2d');
    this.maskCv = document.createElement('canvas'); this.maskCv.width = this.SW; this.maskCv.height = this.SH;
    this.mctx = this.maskCv.getContext('2d');
    this._killWorker(); this.core = null; this.engineReady = false;
  }

  _cfg() {
    return {
      W: this.W, H: this.H, segW: this.SW, segH: this.SH,
      bundleUrl: abs(PATHS.BUNDLE), wasmBase: abs(PATHS.WASM).replace(/\/$/, ''),
      segModel: abs(PATHS.SEG_MODEL), poseModel: abs(PATHS.POSE_MODELS[this.poseKind]), maxPeople: MAX_PLAYERS,
    };
  }

  async init(progress) {
    if (this.engineReady) return;
    if (this.useWorker) {
      try { await this._initWorker(progress); this.threaded = true; this.engineReady = true; return; }
      catch (e) { console.warn('별도 처리(워커) 사용 불가 → 화면 쪽에서 처리', e); this._killWorker(); }
    }
    this.core = new VisionCore(this._cfg());
    this._setInfo(await this.core.init(progress));
    this.threaded = false; this.engineReady = true;
  }

  _initWorker(progress) {
    return new Promise((resolve, reject) => {
      const w = new Worker(new URL('./vision-worker.js', import.meta.url));
      this.worker = w;
      const timer = setTimeout(() => reject(new Error('worker init timeout')), 90000);
      w.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'progress') progress?.(m.msg);
        else if (m.type === 'ready') { clearTimeout(timer); this._setInfo(m.info); w.onmessage = (ev) => this._apply(ev.data); resolve(); }
        else if (m.type === 'error') { clearTimeout(timer); reject(new Error(m.message)); }
      };
      w.onerror = (ev) => { clearTimeout(timer); ev.preventDefault?.(); reject(new Error(ev.message || 'worker error')); };
      w.postMessage({ type: 'init', cfg: this._cfg() });
    });
  }

  _setInfo(info) { this.delegate = info.delegate; this.poseDelegate = info.poseDelegate; }
  _killWorker() { try { this.worker?.terminate(); } catch { /* noop */ } this.worker = null; this.busy = false; }

  static async listCameras() {
    try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); } catch { return []; }
  }

  async startCamera({ deviceId = null, facing = 'user' } = {}) {
    this.stopCamera();
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no-camera-api'), { name: 'NotSupportedError' });
    const video = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } };
    if (deviceId) video.deviceId = { exact: deviceId }; else video.facingMode = { ideal: facing };
    this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    this.video.srcObject = this.stream;
    await this.video.play();
    const st = this.stream.getVideoTracks()[0]?.getSettings?.() || {};
    this.deviceId = st.deviceId || deviceId;
    this.facing = st.facingMode || facing;
    this.running = true; this.hasFrame = false; this.busy = false;
    this._loop();
  }

  stopCamera() {
    this.running = false;
    if (this.stream) { this.stream.getTracks().forEach((t) => t.stop()); this.stream = null; }
    this.video.srcObject = null;
    this.coverage = 0; this.hasFrame = false; this.persons = []; this.fps = 0;
    this.close = { on: false, x: 0, y: 0, ratio: 0 };
  }

  _loop() {
    if (!this.running) return;
    const v = this.video;
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(() => { this._process(); this._loop(); });
    else requestAnimationFrame(() => { if (v.currentTime !== this._lastVT) { this._lastVT = v.currentTime; this._process(); } this._loop(); });
  }

  _process() {
    const v = this.video;
    if (!this.running || !v.videoWidth || !this.engineReady) return;
    // 이전 프레임을 아직 처리 중이면 이번 프레임은 건너뜀 (밀리지 않게)
    if (this.busy) { if (performance.now() - this.busySince < 1500) return; this.busy = false; }
    if (this.live) this._drawVideo(this.sctx, this.PW, this.PH);
    else { this._drawVideo(this.fctx, this.W, this.H); this.sctx.drawImage(this.frameCv, 0, 0, this.PW, this.PH); }
    this.busy = true; this.busySince = performance.now();
    if (this.worker) {
      createImageBitmap(this.small).then((bmp) => {
        if (!this.worker || !this.running) { bmp.close(); this.busy = false; return; }
        this.worker.postMessage({ type: 'frame', id: ++this.fid, bitmap: bmp }, [bmp]);
      }, () => { this.busy = false; });
    } else {
      try { this._apply({ type: 'result', ...this.core.process(this.small) }); } catch (e) { console.warn(e); this.busy = false; }
    }
  }

  _apply(r) {
    if (r?.type !== 'result') return;
    this.busy = false;
    if (!this.running) return;
    if (r.rgba) {
      this.mctx.putImageData(new ImageData(r.rgba, this.SW, this.SH), 0, 0);
      this._maskDirty = true;
      if (!this.live) this._composite(this.frameCv);
      this.coverage = r.coverage; this.hasFrame = true;
    }
    if (r.poseNew) { this.persons = r.persons || []; this.poseSeq++; this.poseAt = performance.now(); }
    if (r.close) this.close = r.close;
    this.segMs = r.segMs || 0; this.poseMs = r.poseMs || 0;
    this._fpsN++; const now = performance.now();
    if (now - this._fpsT > 1000) {
      this.fps = this._fpsN * 1000 / (now - this._fpsT); this._fpsN = 0; this._fpsT = now;
      if (this.hasFrame) {
        if (this.live && this.fps < 7) this.setLive(false);
        else if (!this.live && this.fps >= 10) this.setLive(true);
      }
    }
  }

  // 카메라 영상을 16:9 로 잘라(가운데) 좌우 반전해서 그리기
  _drawVideo(ctx, w, h) {
    const v = this.video, tr = this.W / this.H, vr = v.videoWidth / v.videoHeight;
    let sx = 0, sy = 0, sw = v.videoWidth, sh = v.videoHeight;
    if (vr > tr) { sw = sh * tr; sx = (v.videoWidth - sw) / 2; } else { sh = sw / tr; sy = (v.videoHeight - sh) / 2; }
    ctx.save(); ctx.globalCompositeOperation = 'copy';
    if (this.mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
    ctx.drawImage(v, sx, sy, sw, sh, 0, 0, w, h);
    ctx.restore();
  }

  // 사람 합성: 카메라 영상은 새 프레임마다 바로 쓰고, 사람 모양(마스크)만 인식될 때마다 바꿈
  updatePerson() {
    if (!this.live || !this.running || !this.hasFrame || !this.video.videoWidth) return;
    const t = this.video.currentTime;
    if (t === this._liveT && !this._maskDirty) return;
    this._liveT = t; this._maskDirty = false;
    this._composite(null);
  }
  setLive(on) { if (this.live === on) return; this.live = on; this._maskDirty = true; }
  _composite(frame) {
    const p = this.pctx, { W, H } = this;
    if (frame) { p.globalCompositeOperation = 'copy'; p.drawImage(frame, 0, 0); } else this._drawVideo(p, W, H);
    p.globalCompositeOperation = 'destination-in';
    p.imageSmoothingEnabled = true; p.imageSmoothingQuality = 'high';
    p.drawImage(this.maskCv, 0, 0, W, H);
    p.globalCompositeOperation = 'source-over';
  }

  destroy() { this.stopCamera(); }
}
