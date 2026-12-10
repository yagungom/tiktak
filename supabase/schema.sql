-- ════════════════════════════════════════════════════════════════
--  틱탁! 시계탑 온라인 랭킹 스키마 (Supabase)
--  사용법: Supabase 대시보드 → SQL Editor → 이 파일 전체 붙여넣기 → Run
--  여러 번 실행해도 안전합니다(idempotent).
--
--  ✅ 와르르 캐치·뻥! 승부차기·딱! 홈런·꼼짝! 무궁화와 같은 Supabase 프로젝트에 그대로 실행하면 됩니다.
--     틱탁! 시계탑 기록은 따로 저장(private.tt_*)되고, 다른 게임 기록은 건드리지 않습니다.
--     공용 부품(금지어·IP 해시·팀 이름 검사·기간 계산)은 다른 게임과 글자까지 같은 내용이라 같이 써요.
--
--  랭킹: 하루(아침~밤 문제 전부)를 다 맞힌 한 판 = 기록 1개 (팀 단위)
--   · 걸린 시간(문제마다 시간의 합)이 짧을수록 위
--   · 문제 수: 일반 8개 · 아기 6개 (js/config.js MODES 와 같음)
--   · 나누는 기준: 난이도(일반/아기) × 방식(카메라/폰) × 기간(오늘/이번 주/이번 달, 한국시간)
--
--  보안 설계 (다른 게임과 같음)
--   · 테이블은 모두 private 스키마 → REST API 로 직접 읽기/쓰기 불가, RLS + 권한 회수
--   · 브라우저는 함수 3개만 호출: tt_start_session / tt_submit_score / tt_get_leaderboard
--   · 점수는 서버가 발급한 1회용 세션으로만 등록, 서버 시계로 경기 시간 검증
--   · 문제마다 걸린 시간 목록을 받아 서버가 문제 수·합계를 다시 계산해서 비교
--   · 팀 이름 규칙·욕설 필터, IP 기준 요청 제한. IP 는 '날짜별 솔트 해시'로만, 2일만 보관
-- ════════════════════════════════════════════════════════════════

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
revoke all on schema private from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on schema private from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on schema private from authenticated'; end if;
end $$;

-- ── 비밀 솔트 (IP 해시용, 외부 노출 없음) ──
create table if not exists private.app_secret (
  id   int primary key default 1 check (id = 1),
  salt text not null
);
insert into private.app_secret (id, salt)
values (1, encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (id) do nothing;

-- ── 금지어 (팀 이름) — 소문자·공백/기호 제거 후 부분일치로 검사 ──
create table if not exists private.banned_words (word text primary key);
insert into private.banned_words (word) values
  ('시발'),('씨발'),('씨빨'),('시빨'),('씨바'),('ㅅㅂ'),('ㅆㅂ'),('ㅅ1ㅂ'),('병신'),('븅신'),('빙신'),('ㅂㅅ'),('개새'),('개색'),('개세'),('새끼'),('섀끼'),('ㅅㄲ'),
  ('좆'),('존나'),('졸라'),('ㅈㄴ'),('지랄'),('ㅈㄹ'),('미친'),('ㅁㅊ'),('엠창'),('니애미'),('느금'),('염병'),('썅'),('쌍년'),('창녀'),('걸레'),('보지'),('자지'),('섹스'),('야동'),
  ('일베'),('메갈'),('한남'),('김치녀'),('틀딱'),('장애인새'),('찐따'),('애미'),('애비'),
  ('fuck'),('shit'),('bitch'),('sex'),('porn'),('dick'),('pussy'),('nigger'),('nigga'),('slut'),('whore'),
  ('admin'),('관리자'),('운영자'),('운영진')
on conflict do nothing;

-- ── 경기 세션 (1팀 × 1판 = 1세션, 1회만 등록) ── (카메라는 1~2명)
create table if not exists private.tt_sessions (
  id           uuid primary key default gen_random_uuid(),
  mode         text not null check (mode in ('normal', 'kid')),
  input        text not null default 'camera' check (input in ('camera', 'touch')),
  players      int  not null check (players between 1 and 2),
  team_name    text not null,
  ip_hash      text not null,
  started_at   timestamptz not null default now(),
  submitted_at timestamptz
);
create index if not exists tt_sessions_ip_time_idx on private.tt_sessions (ip_hash, started_at desc);
create index if not exists tt_sessions_time_idx on private.tt_sessions (started_at);

-- ── 기록 ──
--  stages: 맞힌 문제 수 · time_ds: 문제마다 걸린 시간의 합 (0.1초 단위) · stage_log: 문제마다 시간 (예: '83,140,52')
create table if not exists private.tt_scores (
  id           bigint generated always as identity primary key,
  mode         text not null check (mode in ('normal', 'kid')),
  input        text not null default 'camera' check (input in ('camera', 'touch')),
  players      int  not null check (players between 1 and 2),
  team_name    text not null check (char_length(team_name) between 2 and 12),
  stages       int  not null check (stages between 1 and 8),
  time_ds      int  not null check (time_ds between 1 and 24000),
  stage_log    text not null,
  created_at   timestamptz not null default now(),
  hidden       boolean not null default false     -- 관리자가 부적절한 기록을 숨길 때
);
create index if not exists tt_scores_rank_idx on private.tt_scores (mode, input, created_at desc, time_ds asc);

alter table private.app_secret   enable row level security;
alter table private.banned_words enable row level security;
alter table private.tt_sessions  enable row level security;
alter table private.tt_scores    enable row level security;
revoke all on all tables in schema private from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on all tables in schema private from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on all tables in schema private from authenticated'; end if;
end $$;


-- ════════════════ 공용 내부 함수 (와르르 캐치와 같은 내용) ════════════════

-- 막대그래프 구간 폭 (js/util.js niceStep 과 같은 규칙)
create or replace function private.nice_step(raw numeric)
returns int language plpgsql immutable set search_path = '' as $$
declare p numeric; f numeric; m numeric;
begin
  if raw is null or raw <= 1 then return 1; end if;
  p := power(10::numeric, floor(log(10::numeric, raw)));
  f := raw / p;
  m := case when f <= 1 then 1 when f <= 2 then 2 when f <= 2.5 then 2.5 when f <= 5 then 5 else 10 end;
  return ceil(m * p)::int;
end $$;

-- 요청 IP → 날짜별 솔트 해시 (원본 IP 는 저장하지 않음)
create or replace function private.client_ip_hash()
returns text language plpgsql stable security definer set search_path = '' as $$
declare h json; ip text; s text;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::json;
  exception when others then h := null;
  end;
  ip := coalesce(
    nullif(h ->> 'cf-connecting-ip', ''),
    nullif(btrim(split_part(coalesce(h ->> 'x-forwarded-for', ''), ',', 1)), ''),
    nullif(h ->> 'x-real-ip', ''),
    'unknown');
  select a.salt into s from private.app_secret a where a.id = 1;
  return encode(extensions.digest(ip || '|' || to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD') || '|' || s, 'sha256'), 'hex');
end $$;

-- 팀 이름 검사 (js/nickname.js 와 같은 규칙). 통과하면 정규화된 이름을 돌려줌
create or replace function private.check_team(p text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare n text; k text;
begin
  n := btrim(regexp_replace(normalize(coalesce(p, ''), NFC), '\s+', ' ', 'g'));
  if char_length(n) < 2 or char_length(n) > 12 then raise exception 'bad_name_length' using errcode = '22023'; end if;
  if n !~ '^[가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9 _♥★-]+$' then raise exception 'bad_name_chars' using errcode = '22023'; end if;
  k := lower(regexp_replace(n, '[^가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9]', '', 'g'));
  if k ~ '[0-9]{7,}' then raise exception 'bad_name_digits' using errcode = '22023'; end if;
  if exists (select 1 from private.banned_words w where position(w.word in k) > 0) then
    raise exception 'banned_name' using errcode = '22023';
  end if;
  return n;
end $$;

-- 한국시간 기준 기간 시작 (주간은 월요일 시작)
create or replace function private.period_from(p_period text)
returns timestamptz language plpgsql stable set search_path = '' as $$
begin
  if p_period not in ('day', 'week', 'month') then raise exception 'bad_period' using errcode = '22023'; end if;
  return date_trunc(p_period, now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul';
end $$;

-- ════════════════ 틱탁! 시계탑 공개 함수 (브라우저가 호출) ════════════════

-- 1) 경기 시작: 팀마다 1회용 세션 발급
create or replace function public.tt_start_session(p_mode text, p_team text, p_input text default 'camera', p_players int default 1)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_hash text; v_team text; v_id uuid; v_cnt int;
begin
  if p_mode is null or p_mode not in ('normal', 'kid') then raise exception 'bad_mode' using errcode = '22023'; end if;
  if p_input is null or p_input not in ('camera', 'touch') then raise exception 'bad_mode' using errcode = '22023'; end if;
  if p_players is null or p_players not between 1 and 2 then raise exception 'bad_mode' using errcode = '22023'; end if;
  v_team := private.check_team(p_team);
  v_hash := private.client_ip_hash();

  select count(*) into v_cnt from private.tt_sessions
   where ip_hash = v_hash and started_at > now() - interval '1 minute';
  if v_cnt >= 12 then raise exception 'rate_limited' using errcode = 'P0001'; end if;
  select count(*) into v_cnt from private.tt_sessions
   where ip_hash = v_hash and started_at > now() - interval '1 hour';
  if v_cnt >= 240 then raise exception 'rate_limited' using errcode = 'P0001'; end if;

  insert into private.tt_sessions (mode, input, players, team_name, ip_hash)
  values (p_mode, p_input, p_players, v_team, v_hash)
  returning id into v_id;

  if random() < 0.05 then
    delete from private.tt_sessions where started_at < now() - interval '2 days';
  end if;
  return v_id;
end $$;

-- 2) 기록 등록: 세션당 1회. 문제마다 걸린 시간 목록(p_log, 0.1초 단위, 예: '83,140,52')으로 서버가 다시 계산 (js/config.js 와 같은 숫자)
--    · 문제 수: 일반 8개 · 아기 6개 (하루를 다 채운 판만)
--    · 문제 하나: 1초(10) ~ 300초(3000)
--    · 경기 시간: 문제 시간 합 + 문제마다 읽어 주기·정답 장면 2.5초 이상
create or replace function public.tt_submit_score(p_session uuid, p_stages int, p_time int, p_log text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  s record; v_elapsed_ms bigint; v_sum int := 0; v_n int := 0; d int; part text;
  v_from timestamptz; v_rank int; v_count int;
begin
  -- 세션 소모 (실패해도 다시 쓸 수 없음 → 숫자 바꿔가며 재시도 불가)
  update private.tt_sessions
     set submitted_at = now()
   where id = p_session and submitted_at is null and started_at > now() - interval '24 hours'
  returning mode, input, players, team_name, started_at into s;
  if not found then return json_build_object('ok', false, 'reason', 'invalid_session'); end if;

  if p_stages is null or p_time is null or p_log is null
     or char_length(p_log) > 200 or p_log !~ '^[0-9]{1,4}(,[0-9]{1,4})*$' then
    return json_build_object('ok', false, 'reason', 'implausible');
  end if;

  foreach part in array string_to_array(p_log, ',') loop
    d := part::int;
    if d < 10 or d > 3000 then return json_build_object('ok', false, 'reason', 'implausible'); end if;
    v_sum := v_sum + d; v_n := v_n + 1;
  end loop;

  v_elapsed_ms := floor(extract(epoch from (now() - s.started_at)) * 1000)::bigint;
  if v_n <> (case s.mode when 'kid' then 6 else 8 end) or p_stages <> v_n or p_time <> v_sum
     or v_elapsed_ms < v_sum::bigint * 100 + v_n * 2500 then
    return json_build_object('ok', false, 'reason', 'implausible');
  end if;

  insert into private.tt_scores (mode, input, players, team_name, stages, time_ds, stage_log)
  values (s.mode, s.input, s.players, s.team_name, v_n, v_sum, p_log);

  v_from := private.period_from('day');
  select count(*) filter (where sc.time_ds < v_sum) + 1, count(*) into v_rank, v_count
    from private.tt_scores sc
   where sc.mode = s.mode and sc.input = s.input and sc.created_at >= v_from and not sc.hidden;

  return json_build_object('ok', true, 'rank', v_rank, 'count', v_count);
end $$;

-- 3) 랭킹: 난이도 × 방식 × 기간 → TOP10 + 걸린 시간 분포 + 내 순위
--    분포 구간 폭(0.1초 단위) = nice_step(가장 느린 기록 / 10) — js/ranking.js timeBins 와 같은 규칙
create or replace function public.tt_get_leaderboard(p_mode text, p_input text, p_period text, p_stages int default null, p_time int default null)
returns json language plpgsql stable security definer set search_path = '' as $$
declare v_from timestamptz; v_total int; v_best int; v_worst int; v_step int; v_top json; v_bins json; v_rank int;
begin
  if p_mode is null or p_mode not in ('normal', 'kid') then raise exception 'bad_mode' using errcode = '22023'; end if;
  if p_input is null or p_input not in ('camera', 'touch') then raise exception 'bad_mode' using errcode = '22023'; end if;
  v_from := private.period_from(p_period);

  select count(*), coalesce(min(sc.time_ds), 0), coalesce(max(sc.time_ds), 0) into v_total, v_best, v_worst
    from private.tt_scores sc
   where sc.mode = p_mode and sc.input = p_input and sc.created_at >= v_from and not sc.hidden;
  v_step := private.nice_step(v_worst / 10.0);

  -- 순위 = 나보다 빠른 기록 수 + 1 (시간이 같으면 공동 순위, '내 순위'와 같은 기준). 같은 순위끼리는 먼저 한 기록이 위
  select coalesce(json_agg(x order by x.rank, x.at), '[]'::json) into v_top from (
    select rank() over (order by t.time asc) as rank, t.team, t.stages, t.time, t.players, t.at
      from (select sc.team_name as team, sc.stages, sc.time_ds as time, sc.players, sc.created_at as at
              from private.tt_scores sc
             where sc.mode = p_mode and sc.input = p_input and sc.created_at >= v_from and not sc.hidden) t
     order by t.time asc, t.at asc limit 10) x;

  select coalesce(json_agg(json_build_object('b', x.b, 'c', x.c) order by x.b), '[]'::json) into v_bins from (
    select (sc.time_ds / v_step) * v_step as b, count(*) as c
      from private.tt_scores sc
     where sc.mode = p_mode and sc.input = p_input and sc.created_at >= v_from and not sc.hidden
     group by 1) x;

  if p_time is not null then
    select count(*) + 1 into v_rank from private.tt_scores sc
     where sc.mode = p_mode and sc.input = p_input and sc.created_at >= v_from and not sc.hidden
       and sc.time_ds < p_time;
  end if;

  return json_build_object('total', v_total, 'best', v_best, 'step', v_step, 'top', v_top, 'bins', v_bins, 'my_rank', v_rank);
end $$;

-- ── 실행 권한: 공개 함수 3개만 ──
revoke all on function public.tt_start_session(text, text, text, int) from public;
revoke all on function public.tt_submit_score(uuid, int, int, text) from public;
revoke all on function public.tt_get_leaderboard(text, text, text, int, int) from public;
revoke all on all functions in schema private from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function public.tt_start_session(text, text, text, int) to anon';
    execute 'grant execute on function public.tt_submit_score(uuid, int, int, text) to anon';
    execute 'grant execute on function public.tt_get_leaderboard(text, text, text, int, int) to anon';
    execute 'revoke all on all functions in schema private from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.tt_start_session(text, text, text, int) to authenticated';
    execute 'grant execute on function public.tt_submit_score(uuid, int, int, text) to authenticated';
    execute 'grant execute on function public.tt_get_leaderboard(text, text, text, int, int) to authenticated';
    execute 'revoke all on all functions in schema private from authenticated';
  end if;
end $$;

-- ════════════════ 오래된 세션 자동 삭제 (예약 작업) ════════════════
--  화면 안내 '도배 방지용 IP는 2일만 보관'을 지키는 장치. 매시간 2일 지난 세션(IP 해시 포함)을 지웁니다.
--  (방문자가 없어도 실행됨. 세션을 만들 때 가끔 지우는 기존 정리는 보조로 그대로 둠)
--  pg_cron(예약 작업 확장)을 켜고 등록합니다. 같은 이름으로 다시 실행하면 덮어써서 중복되지 않아요.
--  pg_cron 을 켤 수 없으면 알림만 남기고 넘어갑니다(나머지 설치에는 영향 없음).
--  확인:  select jobname, schedule, active from cron.job;
--  실행 기록:  select jobid, status, start_time from cron.job_run_details order by start_time desc limit 10;
do $$ begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron 을 켜지 못했어요: %', sqlerrm;
  end;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('tiktak-session-cleanup', '47 * * * *',
      $job$delete from private.tt_sessions where started_at < now() - interval '2 days'$job$);
  else
    raise notice '세션 자동 삭제를 등록하지 못했어요 — Database → Extensions 에서 pg_cron 을 켠 뒤 이 파일을 다시 실행하세요';
  end if;
end $$;

-- ════════════════ 관리자용 (SQL Editor 에서 직접 실행) ════════════════
-- 최근 기록 보기:
--   select id, mode, input, players, team_name, stages, time_ds, stage_log, created_at from private.tt_scores order by created_at desc limit 50;
-- 부적절한 이름 숨기기:
--   update private.tt_scores set hidden = true where team_name = '문제되는이름';
-- 금지어 추가 (모든 게임에 같이 적용):
--   insert into private.banned_words(word) values ('추가할단어') on conflict do nothing;
-- 13개월 지난 기록 정리:
--   delete from private.tt_scores where created_at < now() - interval '13 months';
