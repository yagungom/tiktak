// 온라인 랭킹 API (Supabase RPC 3개만 호출, 테이블 직접 접근 없음)
//  와르르 캐치·뻥! 승부차기·딱! 홈런과 같은 Supabase 프로젝트를 쓰고, 틱탁! 시계탑 함수(tt_*)만 부름 (꼼짝! 무궁화까지 같은 프로젝트)
import { ONLINE } from './config.js';

function validUrl(u) {
  try { const x = new URL(u); return x.protocol === 'https:' && !x.username && !x.password; } catch { return false; }
}

export const online = {
  get enabled() { return validUrl(ONLINE.SUPABASE_URL) && typeof ONLINE.SUPABASE_KEY === 'string' && ONLINE.SUPABASE_KEY.length > 20; },

  async rpc(fn, body, timeoutMs = 7000) {
    if (!this.enabled) throw new Error('offline');
    const key = ONLINE.SUPABASE_KEY;
    const headers = { 'Content-Type': 'application/json', apikey: key };
    // 예전 형식(anon JWT) 키만 Authorization 헤더에 넣음. 새 publishable 키는 apikey 헤더만 사용
    if (!key.startsWith('sb_')) headers.Authorization = `Bearer ${key}`;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(`${ONLINE.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, {
        method: 'POST', headers, body: JSON.stringify(body), signal: ctl.signal,
        credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', mode: 'cors',
      });
      const text = await res.text();
      let data = null; try { data = text ? JSON.parse(text) : null; } catch { /* noop */ }
      if (!res.ok) {
        // 함수가 없으면(404) 아직 supabase/schema.sql 을 실행하지 않은 것
        const msg = res.status === 404 ? 'server_update' : (data && (data.message || data.hint)) || `http_${res.status}`;
        throw Object.assign(new Error(msg), { code: msg, status: res.status });
      }
      return data;
    } finally { clearTimeout(timer); }
  },

  // 경기 시작(1단계부터 할 때만): 팀마다 1회용 세션
  startSession({ mode, team, input, players }) {
    return this.rpc('tt_start_session', { p_mode: mode, p_team: team, p_input: input, p_players: players });
  },
  // 단계마다 걸린 시간 목록(0.1초 단위)을 같이 보내면 서버가 단계 수·합계를 다시 계산해 비교
  submit(sessionId, { stages, timeDs, log }) {
    return this.rpc('tt_submit_score', { p_session: sessionId, p_stages: stages, p_time: timeDs, p_log: log.join(',') });
  },
  // 순위: 깬 단계가 많을수록, 같으면 시간이 짧을수록 위
  board({ mode, input, period, myStages = null, myTime = null }) {
    return this.rpc('tt_get_leaderboard', { p_mode: mode, p_input: input, p_period: period, p_stages: myStages, p_time: myTime });
  },
};

export function errorText(code) {
  const map = {
    bad_mode: '경기 정보가 올바르지 않아요',
    server_update: '랭킹 서버 준비가 필요해요 (supabase/schema.sql 실행)',
    rate_limited: '잠시 후 다시 시도해 주세요 (요청이 너무 많아요)',
    banned_name: '이 이름은 온라인 랭킹에 쓸 수 없어요',
    bad_name_length: '팀 이름 길이를 확인해 주세요',
    bad_name_chars: '팀 이름에 쓸 수 없는 글자가 있어요',
    bad_name_digits: '팀 이름에 숫자가 너무 길어요',
    invalid_session: '기록 등록 시간이 지났어요',
    implausible: '기록을 확인할 수 없어 온라인 등록을 건너뛰었어요',
    offline: '온라인 랭킹이 아직 설정되지 않았어요',
  };
  return map[code] || '온라인 연결이 원활하지 않아요';
}
