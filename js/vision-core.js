// 영상 인식 핵심 — 메인 스레드와 워커(별도 처리)에서 같이 씀 (와르르 캐치 vision-core.js 를 고친 것)
//  1) 자세 인식(Pose Landmarker): 최대 4명, 사람마다 관절 33개 위치 → 움직임 판정·별 잡기
//  2) 셀피 분리(Selfie Segmentation): 사람 윤곽 마스크 → 배경 위에 사람만 오려서 보여 줌
//  → 자세 인식으로 찾은 사람 영역 안은 마스크를 또렷하게 + 뼈대 실루엣 덧칠
//  → 자세 인식이 못 찾은 큰 덩어리(카메라 바로 앞 얼굴 등)는 반투명 + '한 걸음 뒤로' 안내
// 개인정보: 영상 프레임은 이 기기 안에서만 처리되고 저장·전송되지 않습니다.

const ARMS = [[11, 13], [13, 15], [12, 14], [14, 16]];
const LEGS = [[23, 25], [25, 27], [24, 26], [26, 28]];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}

async function withGpuFallback(create) {
  try { return { task: await create('GPU'), delegate: 'GPU' }; }
  catch (e) { console.warn('GPU 가속 불가, CPU로 전환', e); return { task: await create('CPU'), delegate: 'CPU' }; }
}

export class VisionCore {
  // o: { W, H, segW, segH, poseW, poseH, bundleUrl, wasmBase, segModel, poseModel, maxPeople }
  constructor(o) {
    Object.assign(this, o);
    const { segW: SW, segH: SH } = o;
    this.SW = SW; this.SH = SH;
    this.segCv = makeCanvas(SW, SH); this.segCtx = this.segCv.getContext('2d');
    this.silCv = makeCanvas(SW, SH); this.silCtx = this.silCv.getContext('2d', { willReadFrequently: true });
    this.mask = new Float32Array(SW * SH);
    this.persons = []; this.sil = null;
    this.poseEvery = 1; this.frame = 0; this.lastTs = -1; this.lastPoseTs = -1;
    this.segMs = 0; this.poseMs = 0; this.poseT = 0;
    this.close = { on: false, x: 0, y: 0, ratio: 0 };
    this.closePose = null;
  }

  async init(progress) {
    progress?.('사람 인식 엔진 불러오는 중… (처음 한 번만 조금 걸려요)');
    const mod = await import(this.bundleUrl);
    const fileset = await mod.FilesetResolver.forVisionTasks(this.wasmBase);
    progress?.('몸 인식 준비 중…');
    const [seg, pose] = await Promise.all([
      withGpuFallback((delegate) => mod.ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: this.segModel, delegate }, runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false,
      })),
      withGpuFallback((delegate) => mod.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: this.poseModel, delegate }, runningMode: 'VIDEO',
        numPoses: this.maxPeople, minPoseDetectionConfidence: 0.45, minPosePresenceConfidence: 0.45, minTrackingConfidence: 0.45,
        outputSegmentationMasks: false,
      })),
    ]);
    this.segmenter = seg.task; this.delegate = seg.delegate;
    this.poser = pose.task; this.poseDelegate = pose.delegate;
    return { delegate: this.delegate, poseDelegate: this.poseDelegate, poseOk: true };
  }

  // src: 이미 좌우반전·16:9로 잘린 프레임
  process(src) {
    let poseNew = false;
    if (this.frame++ % this.poseEvery === 0) {
      const t0 = performance.now();
      let ts = t0; if (ts <= this.lastPoseTs) ts = this.lastPoseTs + 1; this.lastPoseTs = ts;
      try { this.poser.detectForVideo(src, ts, (res) => this._onPose(res)); poseNew = true; } catch (e) { console.warn('pose error', e); }
      this.poseMs = this.poseMs * 0.85 + (performance.now() - t0) * 0.15;
      this.poseEvery = this.poseMs > 70 ? 2 : 1;
    }
    this.segCtx.drawImage(src, 0, 0, this.SW, this.SH);
    const t1 = performance.now();
    let ts = t1; if (ts <= this.lastTs) ts = this.lastTs + 1; this.lastTs = ts;
    const out = { rgba: null, coverage: 0 };
    try {
      this.segmenter.segmentForVideo(this.segCv, ts, (res) => {
        const m = res.confidenceMasks;
        if (m?.length) Object.assign(out, this._updateMask(m[0].getAsFloat32Array()));
      });
    } catch (e) { console.warn('segment error', e); }
    this.segMs = this.segMs * 0.85 + (performance.now() - t1) * 0.15;
    return { ...out, persons: this.persons, poseNew, close: this.close, segMs: this.segMs, poseMs: this.poseMs, poseEvery: this.poseEvery };
  }

  _onPose(res) {
    const { W, H } = this;
    const all = res.landmarks || [];
    const lms = [], persons = [];
    let near = null;
    for (const lm of all) {
      const ear = Math.hypot((lm[7].x - lm[8].x) * W, (lm[7].y - lm[8].y) * H);
      const sh = Math.hypot((lm[11].x - lm[12].x) * W, (lm[11].y - lm[12].y) * H);
      const isNear = ear > W * 0.1 || sh > W * 0.38; // 대략 1m 이내 → '한 걸음 뒤로'
      if (isNear) { if (!near) near = { x: lm[0].x * W, y: lm[0].y * H }; } else lms.push(lm);
      // 관절 33개 × (x, y, 보이는 정도) — 0~1 (화면 비율)
      const a = new Array(99);
      for (let i = 0; i < 33; i++) { a[i * 3] = +lm[i].x.toFixed(4); a[i * 3 + 1] = +lm[i].y.toFixed(4); a[i * 3 + 2] = +(lm[i].visibility ?? 1).toFixed(2); }
      persons.push({ lm: a, near: isNear });
    }
    this.closePose = near;
    this.persons = persons;
    this._drawSilhouettes(lms);
  }

  // 작은 캔버스에 R = 뼈대 실루엣, G = 사람 영역(박스)
  _drawSilhouettes(lms) {
    const c = this.silCtx, SW = this.SW, SH = this.SH;
    c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, SW, SH);
    if (!lms.length) { this.sil = null; return; }
    c.globalCompositeOperation = 'lighter';
    c.lineCap = 'round'; c.lineJoin = 'round';
    const P = (lm, i) => [lm[i].x * SW, lm[i].y * SH];
    const ok = (lm, i) => (lm[i].visibility ?? 1) > 0.3;
    for (const lm of lms) {
      const [lsx, lsy] = P(lm, 11), [rsx, rsy] = P(lm, 12);
      const shoulder = Math.hypot(lsx - rsx, lsy - rsy);
      const torso = Math.hypot(lsx - lm[23].x * SW, lsy - lm[23].y * SH);
      const b = Math.max(shoulder, torso * 0.7, 4);
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let i = 0; i < 33; i++) { if (!ok(lm, i)) continue; const [x, y] = P(lm, i); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      if (x1 < x0) continue;
      const pad = b * 0.45;
      c.fillStyle = 'rgb(0,255,0)';
      c.fillRect(x0 - pad, y0 - b * 0.9, x1 - x0 + pad * 2, y1 - y0 + b * 0.9 + pad);
      c.strokeStyle = 'rgb(255,0,0)'; c.fillStyle = 'rgb(255,0,0)';
      const limb = (pairs, w) => {
        c.lineWidth = w; c.beginPath();
        for (const [a, z] of pairs) { if (!ok(lm, a) || !ok(lm, z)) continue; const [ax, ay] = P(lm, a), [zx, zy] = P(lm, z); c.moveTo(ax, ay); c.lineTo(zx, zy); }
        c.stroke();
      };
      limb(ARMS, b * 0.2);
      limb(LEGS, b * 0.25);
      if (ok(lm, 11) && ok(lm, 12) && ok(lm, 23) && ok(lm, 24)) {
        c.beginPath(); for (const i of [11, 12, 24, 23]) { const [x, y] = P(lm, i); c.lineTo(x, y); } c.closePath(); c.fill();
        c.lineWidth = b * 0.12; c.stroke();
      }
      if (ok(lm, 0)) {
        const [nx, ny] = P(lm, 0);
        c.lineWidth = b * 0.28; c.beginPath(); c.moveTo((lsx + rsx) / 2, (lsy + rsy) / 2); c.lineTo(nx, ny); c.stroke();
        c.beginPath(); c.arc(nx, ny - b * 0.08, b * 0.27, 0, Math.PI * 2); c.fill();
      }
    }
    this.sil = c.getImageData(0, 0, SW, SH).data;
  }

  _updateMask(f) {
    const m = this.mask, n = m.length, SW = this.SW;
    const rgba = new Uint8ClampedArray(n * 4);
    const sil = this.sil;
    let cov = 0, closeN = 0, cx = 0, cy = 0;
    for (let i = 0; i < n; i++) {
      let v = f[i];
      let inPerson = false;
      if (sil) {
        const j = i * 4;
        inPerson = sil[j + 1] > 0;
        if (inPerson) v = Math.min(1, v * 2.2);                 // 사람으로 확인된 영역: 흐릿한 마스크를 또렷하게
        const sv = sil[j] / 255 * 0.85; if (sv > v) v = sv;      // 뼈대 실루엣으로 빈 곳 채우기
      }
      v = m[i] * 0.3 + v * 0.7; // 깜빡임 줄이기
      m[i] = v;
      let a = clamp((v - 0.3) / 0.4, 0, 1);
      if (!inPerson && v > 0.5) {                                // 손이 안 보일 만큼 가까운 사람 → 반투명
        a *= 0.4; closeN++; cx += i % SW; cy += (i / SW) | 0;
      }
      const k = i * 4; rgba[k] = rgba[k + 1] = rgba[k + 2] = 255; rgba[k + 3] = a * 255;
      if (v > 0.5) cov++;
    }
    // 카메라 바로 앞 큰 덩어리 → '한 걸음 뒤로!' (켜고 끄는 기준을 달리해 깜빡임 방지)
    const ratio = closeN / n, cl = this.close;
    cl.ratio = ratio;
    const cp = this.closePose;
    if (!cl.on && (ratio > 0.07 || cp)) cl.on = true; else if (cl.on && ratio < 0.04 && !cp) cl.on = false;
    if (cp) { cl.x = cp.x; cl.y = cp.y; } else if (closeN) { cl.x = cx / closeN / SW * this.W; cl.y = cy / closeN / this.SH * this.H; }
    return { rgba, coverage: cov / n };
  }
}
