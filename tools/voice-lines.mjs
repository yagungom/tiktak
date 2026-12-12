// 녹음 목소리 대사표 만들기 — 게임이 읽어 주는 모든 문장을 파일 이름과 함께 모아요
//  실행: node tools/voice-lines.mjs   (저장소 맨 위 폴더에서, Node 22 이상)
//  결과: docs/voice-lines.json (목소리 만드는 스크립트가 읽음) · docs/VOICE-LINES.md (사람이 보는 표)
//  목소리 만들기는 아빠표 게임 포털 저장소(yagungom/appagames)의 docs/VOICE.md 를 보세요
import { writeFileSync } from 'node:fs';
import { voiceId } from '../js/voice.js';
import { SCENES, sayTime, hintSpeech } from '../js/clock.js';
import { HAND_COLORS } from '../js/config.js';

const GAME = { repo: 'tiktak', title: '틱탁! 시계탑' };
// style: 목소리 분위기 — teacher = 밝고 또박또박한 선생님, friend = 귀여운 동물 친구, cheer = 신나게 축하
const lines = [];
const hours = [...new Set(SCENES.map((s) => s.hour))].sort((a, b) => a - b);
for (const h of hours) {
  for (const m of [0, 15, 30, 45]) lines.push({ group: '시간', lang: 'ko', text: `${sayTime(h, m)}!`, style: 'teacher' });
}
for (const h of hours) {
  lines.push({ group: '도움말', lang: 'ko', text: hintSpeech(h, 0, false), style: 'teacher' });
  for (const m of [0, 15, 30, 45]) lines.push({ group: '도움말', lang: 'ko', text: hintSpeech(h, m, true), style: 'teacher' });
}
for (const s of SCENES) lines.push({ group: `친구 (${s.fname})`, lang: 'ko', text: s.line, style: 'friend' });
lines.push({ group: '하품', lang: 'ko', text: '하아~암, 아직 졸려요~', style: 'sleepy' });
for (const c of Object.values(HAND_COLORS)) lines.push({ group: '하품', lang: 'ko', text: `${c.name}이 아직 졸려요~`, style: 'sleepy' });
lines.push({ group: '끝', lang: 'ko', text: '하루를 다 채웠어요! 마을 친구들이 모두 모였어요!', style: 'cheer' });

const seen = new Map();
for (const l of lines) {
  const id = voiceId(l.lang, l.text);
  if (!seen.has(id)) seen.set(id, { id, file: `assets/voice/${l.lang.startsWith('ko') ? 'woman/' : ''}${id}.mp3`, lang: l.lang.slice(0, 2), text: l.text.replace(/\s+/g, ' ').trim(), group: l.group, style: l.style });
}
const list = [...seen.values()];
const chars = list.reduce((n, l) => n + l.text.length, 0);
writeFileSync(new URL('../docs/voice-lines.json', import.meta.url), `${JSON.stringify({ ...GAME, count: list.length, chars, lines: list }, null, 1)}\n`);

const esc = (s) => s.replace(/\|/g, '\\|');
const md = [`# ${GAME.title} — 녹음 목소리 대사표`, '',
  `문장 ${list.length}개 · 글자 ${chars}자. \`node tools/voice-lines.mjs\` 로 만든 표예요 (손으로 고치지 마세요).`,
  '목소리 파일은 `assets/voice/<파일 이름>.mp3` 로 넣고, 다 넣은 뒤 `assets/voice/index.json` 에 파일 이름 목록을 적어요.',
  '만드는 방법: 포털 저장소(yagungom/appagames) `docs/VOICE.md`', '',
  '| 파일 이름 | 언어 | 분위기 | 묶음 | 문장 |', '|---|---|---|---|---|',
  ...list.map((l) => `| ${l.id} | ${l.lang} | ${l.style} | ${l.group} | ${esc(l.text)} |`), ''].join('\n');
writeFileSync(new URL('../docs/VOICE-LINES.md', import.meta.url), md);
console.log(`${GAME.title}: 문장 ${list.length}개, 글자 ${chars}자 → docs/voice-lines.json, docs/VOICE-LINES.md`);
