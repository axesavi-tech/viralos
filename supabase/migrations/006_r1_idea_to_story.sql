-- Kathavi Release 1 "Idea to story": ventures, the nine-stage journey, the Evidence Ledger, real customer interviews,
-- locked decisions with the critic's case against them, model-call metering, and the Idea Pass.
-- Safe to re-run. Every table is workspace-scoped and protected by row-level security like the core tables.
-- Free text written by founders and respondents (artifacts, claims, notes, transcripts, decisions) arrives sealed
-- (AES-256-GCM, per-venture key derived on the server): the database never holds it in the clear.

-- 1. Ventures: one per idea or brand.
create table if not exists public.vx_ventures(
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.vx_workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  language text not null default 'en' check (language in ('en','hi-Latn','hi','mr','ta','te','bn','or','kn','gu')),
  stage text not null default 'spark' check (stage in ('spark','empathise','define','ideate','story','prototype','test','roadmap','run')),
  status text not null default 'active' check (status in ('active','paused','killed','launched')),
  pass_id uuid,
  created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index if not exists vx_ventures_ws on public.vx_ventures(workspace_id, updated_at desc);
alter table public.vx_ventures enable row level security;
drop policy if exists ven_sel on public.vx_ventures; drop policy if exists ven_ins on public.vx_ventures;
drop policy if exists ven_upd on public.vx_ventures; drop policy if exists ven_del on public.vx_ventures;
create policy ven_sel on public.vx_ventures for select to authenticated using (vx_is_member(workspace_id));
create policy ven_ins on public.vx_ventures for insert to authenticated with check (vx_can_write(workspace_id) and created_by = auth.uid() and pass_id is null);
create policy ven_upd on public.vx_ventures for update to authenticated using (vx_can_write(workspace_id)) with check (vx_can_write(workspace_id));
create policy ven_del on public.vx_ventures for delete to authenticated using (vx_can_manage(workspace_id));
-- a pass is attached only through vx_use_pass(); nobody can set or move it with a plain update
create or replace function public.vx_ventures_guard() returns trigger language plpgsql as $$
begin
  if new.pass_id is distinct from old.pass_id and coalesce(current_setting('kathavi.pass_ok', true),'') <> 'yes' then raise exception 'forbidden: pass'; end if;
  if new.workspace_id <> old.workspace_id or new.created_by <> old.created_by then raise exception 'forbidden: owner'; end if;
  new.updated_at := now(); return new;
end $$;
drop trigger if exists vx_ventures_guard on public.vx_ventures;
create trigger vx_ventures_guard before update on public.vx_ventures for each row execute function public.vx_ventures_guard();

-- helper: the venture belongs to the workspace (keeps child rows from pointing across workspaces)
create or replace function public.vx_venture_in(v uuid, ws uuid) returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from vx_ventures where id = v and workspace_id = ws) $$;

-- 2. Artifacts: what each stage produces, versioned. A locked artifact is the founder's decision and is never rewritten.
create table if not exists public.vx_artifacts(
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.vx_workspaces(id) on delete cascade,
  venture_id uuid not null references public.vx_ventures(id) on delete cascade,
  stage text not null check (stage in ('spark','empathise','define','ideate','story','prototype','test','roadmap','run')),
  kind text not null check (kind ~ '^[a-z][a-z_]{2,40}$'),
  version smallint not null check (version between 1 and 500),
  body text not null check (body like 'v1.%' and char_length(body) <= 200000),
  status text not null default 'draft' check (status in ('draft','locked','rejected')),
  source text not null default 'ai' check (source in ('ai','founder','ai_edited')),
  locked_by uuid, locked_at timestamptz,
  created_by uuid not null, created_at timestamptz not null default now(),
  unique(venture_id, kind, version));
create index if not exists vx_artifacts_v on public.vx_artifacts(venture_id, kind, version desc);
alter table public.vx_artifacts enable row level security;
drop policy if exists art_sel on public.vx_artifacts; drop policy if exists art_ins on public.vx_artifacts; drop policy if exists art_upd on public.vx_artifacts;
create policy art_sel on public.vx_artifacts for select to authenticated using (vx_is_member(workspace_id));
create policy art_ins on public.vx_artifacts for insert to authenticated with check (vx_can_write(workspace_id) and created_by = auth.uid() and vx_venture_in(venture_id, workspace_id) and status <> 'locked');
create policy art_upd on public.vx_artifacts for update to authenticated using (vx_can_write(workspace_id) and status = 'draft') with check (vx_can_write(workspace_id));
create or replace function public.vx_artifacts_guard() returns trigger language plpgsql as $$
begin
  if old.status <> 'draft' then raise exception 'forbidden: a locked or rejected artifact cannot change'; end if;
  if new.body <> old.body or new.kind <> old.kind or new.version <> old.version or new.venture_id <> old.venture_id or new.workspace_id <> old.workspace_id then
    raise exception 'forbidden: write a new version instead'; end if;
  if new.status = 'locked' then new.locked_by := auth.uid(); new.locked_at := now(); end if;
  return new;
end $$;
drop trigger if exists vx_artifacts_guard on public.vx_artifacts;
create trigger vx_artifacts_guard before update on public.vx_artifacts for each row execute function public.vx_artifacts_guard();

-- 3. Assumptions and evidence: the Evidence Ledger.
create table if not exists public.vx_assumptions(
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.vx_workspaces(id) on delete cascade,
  venture_id uuid not null references public.vx_ventures(id) on delete cascade,
  category text not null check (category in ('customer','problem','solution','price','channel','story','other')),
  claim text not null check (claim like 'v1.%' and char_length(claim) <= 4000),
  impact smallint not null default 3 check (impact between 1 and 5),
  status text not null default 'open' check (status in ('open','supported','contradicted','retired')),
  created_by uuid not null, created_at timestamptz not null default now());
create index if not exists vx_assumptions_v on public.vx_assumptions(venture_id, created_at);
alter table public.vx_assumptions enable row level security;
drop policy if exists asm_sel on public.vx_assumptions; drop policy if exists asm_ins on public.vx_assumptions; drop policy if exists asm_upd on public.vx_assumptions;
create policy asm_sel on public.vx_assumptions for select to authenticated using (vx_is_member(workspace_id));
create policy asm_ins on public.vx_assumptions for insert to authenticated with check (vx_can_write(workspace_id) and created_by = auth.uid() and vx_venture_in(venture_id, workspace_id));
create policy asm_upd on public.vx_assumptions for update to authenticated using (vx_can_write(workspace_id)) with check (vx_can_write(workspace_id) and vx_venture_in(venture_id, workspace_id));

create table if not exists public.vx_evidence(
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.vx_workspaces(id) on delete cascade,
  venture_id uuid not null references public.vx_ventures(id) on delete cascade,
  assumption_id uuid references public.vx_assumptions(id) on delete cascade,
  level text not null check (level in ('assumption','desk','synthetic','conversation','behaviour','sales')),
  direction text not null check (direction in ('supports','contradicts','mixed')),
  strength smallint not null default 2 check (strength between 1 and 3),
  source_ref text check (char_length(source_ref) <= 400),
  note text not null check (note like 'v1.%' and char_length(note) <= 8000),
  created_by uuid, created_at timestamptz not null default now());
create index if not exists vx_evidence_v on public.vx_evidence(venture_id, assumption_id);
alter table public.vx_evidence enable row level security;
drop policy if exists evd_sel on public.vx_evidence; drop policy if exists evd_ins on public.vx_evidence; drop policy if exists evd_del on public.vx_evidence;
create policy evd_sel on public.vx_evidence for select to authenticated using (vx_is_member(workspace_id));
-- members may log desk research, synthetic answers or their own notes of a conversation; behaviour and sales come from
-- systems (pages, store, payments) through the server, so a person cannot type "we sold 200" into the ledger
create policy evd_ins on public.vx_evidence for insert to authenticated with check (
  vx_can_write(workspace_id) and created_by = auth.uid() and vx_venture_in(venture_id, workspace_id)
  and level in ('assumption','desk','synthetic','conversation')
  and (assumption_id is null or exists(select 1 from vx_assumptions a where a.id = assumption_id and a.venture_id = vx_evidence.venture_id)));
create policy evd_del on public.vx_evidence for delete to authenticated using (vx_can_manage(workspace_id));

-- 4. Interviews: a private link per respondent. Respondents never sign in; the server records their answers through
--    vx_interview_* functions guarded by the server secret. Audio is transcribed and dropped, never stored.
create table if not exists public.vx_interviews(
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.vx_workspaces(id) on delete cascade,
  venture_id uuid not null references public.vx_ventures(id) on delete cascade,
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{24,64}$'),
  language text not null check (language in ('en','hi-Latn','hi','mr','ta','te','bn','or','kn','gu')),
  guide text not null check (guide like 'v1.%' and char_length(guide) <= 40000),
  label text not null default 'Respondent' check (char_length(label) between 1 and 60),
  status text not null default 'invited' check (status in ('invited','answering','done','analysed','closed')),
  consent_at timestamptz,
  expires_at timestamptz not null default now() + interval '21 days',
  created_by uuid not null, created_at timestamptz not null default now());
create index if not exists vx_interviews_v on public.vx_interviews(venture_id, created_at desc);
alter table public.vx_interviews enable row level security;
drop policy if exists int_sel on public.vx_interviews; drop policy if exists int_ins on public.vx_interviews; drop policy if exists int_upd on public.vx_interviews;
create policy int_sel on public.vx_interviews for select to authenticated using (vx_is_member(workspace_id));
create policy int_ins on public.vx_interviews for insert to authenticated with check (vx_can_write(workspace_id) and created_by = auth.uid() and vx_venture_in(venture_id, workspace_id) and consent_at is null and status = 'invited');
create policy int_upd on public.vx_interviews for update to authenticated using (vx_can_write(workspace_id)) with check (vx_can_write(workspace_id) and status in ('analysed','closed'));

-- members may only close or mark an interview analysed; the link, language, guide and consent never change
create or replace function public.vx_interviews_guard() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('kathavi.interview_ok', true),'') = 'yes' then return new; end if;
  if new.token <> old.token or new.guide <> old.guide or new.language <> old.language or new.venture_id <> old.venture_id
     or new.workspace_id <> old.workspace_id or new.consent_at is distinct from old.consent_at or new.expires_at <> old.expires_at then
    raise exception 'forbidden: only the status of an interview can change'; end if;
  return new;
end $$;
drop trigger if exists vx_interviews_guard on public.vx_interviews;
create trigger vx_interviews_guard before update on public.vx_interviews for each row execute function public.vx_interviews_guard();

create table if not exists public.vx_interview_answers(
  id bigserial primary key,
  interview_id uuid not null references public.vx_interviews(id) on delete cascade,
  workspace_id uuid not null references public.vx_workspaces(id) on delete cascade,
  question smallint not null check (question between 0 and 40),
  kind text not null check (kind in ('voice','text')),
  transcript text not null check (transcript like 'v1.%' and char_length(transcript) <= 20000),
  detected_language text check (char_length(detected_language) <= 12),
  seconds numeric(6,1) check (seconds between 0 and 600),
  created_at timestamptz not null default now());
create index if not exists vx_interview_answers_i on public.vx_interview_answers(interview_id, question, created_at);
alter table public.vx_interview_answers enable row level security;
drop policy if exists ina_sel on public.vx_interview_answers;
create policy ina_sel on public.vx_interview_answers for select to authenticated using (vx_is_member(workspace_id));
-- no insert policy: answers arrive only through vx_interview_answer()

create or replace function public.vx_interview_open(p_token text, p_secret text) returns jsonb language plpgsql security definer set search_path=public as $$
declare i record;
begin
  if not vx_secret_ok(p_secret) then raise exception 'forbidden'; end if;
  select iv.*, v.name as venture_name into i from vx_interviews iv join vx_ventures v on v.id = iv.venture_id where iv.token = p_token;
  if i is null or i.status = 'closed' or i.expires_at < now() then return null; end if;
  return jsonb_build_object('id', i.id, 'venture_id', i.venture_id, 'venture', i.venture_name, 'language', i.language, 'guide', i.guide,
    'status', i.status, 'consented', i.consent_at is not null,
    'answered', (select coalesce(jsonb_agg(distinct a.question), '[]') from vx_interview_answers a where a.interview_id = i.id));
end $$;

create or replace function public.vx_interview_consent(p_token text, p_secret text) returns boolean language plpgsql security definer set search_path=public as $$
begin
  if not vx_secret_ok(p_secret) then raise exception 'forbidden'; end if;
  perform set_config('kathavi.interview_ok', 'yes', true);
  update vx_interviews set consent_at = coalesce(consent_at, now()), status = case when status = 'invited' then 'answering' else status end
   where token = p_token and status <> 'closed' and expires_at > now();
  perform set_config('kathavi.interview_ok', '', true);
  return found;
end $$;

create or replace function public.vx_interview_answer(p_token text, p_secret text, p_question smallint, p_kind text, p_transcript text, p_language text, p_seconds numeric)
returns bigint language plpgsql security definer set search_path=public as $$
declare i record; n integer; new_id bigint;
begin
  if not vx_secret_ok(p_secret) then raise exception 'forbidden'; end if;
  select * into i from vx_interviews where token = p_token for update;
  if i is null or i.status = 'closed' or i.expires_at < now() then raise exception 'interview_closed'; end if;
  if i.consent_at is null then raise exception 'no_consent'; end if;
  select count(*) into n from vx_interview_answers where interview_id = i.id;
  if n >= 120 then raise exception 'too_many_answers'; end if;
  insert into vx_interview_answers(interview_id, workspace_id, question, kind, transcript, detected_language, seconds)
  values (i.id, i.workspace_id, p_question, p_kind, p_transcript, p_language, p_seconds) returning id into new_id;
  return new_id;
end $$;

create or replace function public.vx_interview_finish(p_token text, p_secret text) returns boolean language plpgsql security definer set search_path=public as $$
begin
  if not vx_secret_ok(p_secret) then raise exception 'forbidden'; end if;
  update vx_interviews set status = 'done' where token = p_token and status = 'answering'
    and exists(select 1 from vx_interview_answers a where a.interview_id = vx_interviews.id);
  return found;
end $$;

-- 5. Decisions: every locked step keeps the alternatives, the critic's case against it and the founder's reason.
create table if not exists public.vx_decisions(
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.vx_workspaces(id) on delete cascade,
  venture_id uuid not null references public.vx_ventures(id) on delete cascade,
  stage text not null check (stage in ('spark','empathise','define','ideate','story','prototype','test','roadmap','run')),
  verdict text not null check (verdict in ('accept','edit','reject','go','pivot','kill')),
  artifact_id uuid references public.vx_artifacts(id) on delete set null,
  body text not null check (body like 'v1.%' and char_length(body) <= 20000),
  decided_by uuid not null, created_at timestamptz not null default now());
create index if not exists vx_decisions_v on public.vx_decisions(venture_id, created_at);
alter table public.vx_decisions enable row level security;
drop policy if exists dec_sel on public.vx_decisions; drop policy if exists dec_ins on public.vx_decisions;
create policy dec_sel on public.vx_decisions for select to authenticated using (vx_is_member(workspace_id));
create policy dec_ins on public.vx_decisions for insert to authenticated with check (vx_can_write(workspace_id) and decided_by = auth.uid() and vx_venture_in(venture_id, workspace_id));
-- decisions are history: no update or delete policy

-- 6. Model calls: what every AI step cost, for routing, margin and the cost caps.
create table if not exists public.vx_model_calls(
  id bigserial primary key,
  workspace_id uuid not null references public.vx_workspaces(id) on delete cascade,
  venture_id uuid references public.vx_ventures(id) on delete cascade,
  task text not null check (task ~ '^[a-z][a-z_]{2,40}$'),
  provider text not null check (provider in ('anthropic','openai','sarvam','fake')),
  model text not null check (char_length(model) <= 80),
  tokens_in integer not null default 0 check (tokens_in >= 0), tokens_out integer not null default 0 check (tokens_out >= 0),
  seconds numeric(8,1) not null default 0, cost_inr numeric(10,3) not null default 0 check (cost_inr >= 0),
  ok boolean not null, error text check (char_length(error) <= 300),
  created_by uuid, created_at timestamptz not null default now());
create index if not exists vx_model_calls_v on public.vx_model_calls(venture_id, created_at);
create index if not exists vx_model_calls_ws on public.vx_model_calls(workspace_id, created_at desc);
alter table public.vx_model_calls enable row level security;
drop policy if exists mc_sel on public.vx_model_calls; drop policy if exists mc_ins on public.vx_model_calls;
create policy mc_sel on public.vx_model_calls for select to authenticated using (vx_can_manage(workspace_id) or vx_is_admin());
create policy mc_ins on public.vx_model_calls for insert to authenticated with check (vx_is_member(workspace_id) and created_by = auth.uid() and (venture_id is null or vx_venture_in(venture_id, workspace_id)));
-- what a venture has spent so far (members may see their own venture's total, not the per-call detail)
create or replace function public.vx_venture_spend(v uuid) returns numeric language sql stable security definer set search_path=public as $$
  -- model calls, plus voice transcription at about ₹0.5 a minute (vx_settings.router.stt_inr_per_min overrides it)
  select case when exists(select 1 from vx_ventures where id = v and vx_is_member(workspace_id))
    then coalesce((select sum(cost_inr) from vx_model_calls where venture_id = v), 0)
       + coalesce((select sum(a.seconds) from vx_interview_answers a join vx_interviews i on i.id = a.interview_id where i.venture_id = v and a.kind = 'voice'), 0) / 60.0
         * coalesce((select (value->>'stt_inr_per_min')::numeric from vx_settings where key = 'router'), 0.5)
    else null end $$;

-- 7. Idea Pass: bought once, attached to one venture, unlocks every stage for 45 days.
create table if not exists public.vx_venture_passes(
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.vx_workspaces(id) on delete cascade,
  payment_id uuid unique references public.vx_payments(id) on delete set null,
  venture_id uuid unique references public.vx_ventures(id) on delete set null,
  days smallint not null default 45 check (days between 1 and 365),
  used_at timestamptz, expires_at timestamptz,
  created_at timestamptz not null default now());
alter table public.vx_venture_passes enable row level security;
drop policy if exists vp_sel on public.vx_venture_passes;
create policy vp_sel on public.vx_venture_passes for select to authenticated using (vx_is_member(workspace_id));
-- no insert or update policy: passes come from paid orders and are attached by vx_use_pass()

create or replace function public.vx_grant_pass() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.status = 'paid' and old.status <> 'paid' and new.product = 'idea_pass' then
    insert into vx_venture_passes(workspace_id, payment_id) values (new.workspace_id, new.id) on conflict (payment_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists vx_grant_pass on public.vx_payments;
create trigger vx_grant_pass after update of status on public.vx_payments for each row execute function public.vx_grant_pass();

create or replace function public.vx_use_pass(v uuid) returns jsonb language plpgsql security definer set search_path=public as $$
declare ven record; p record;
begin
  select * into ven from vx_ventures where id = v for update;
  if ven is null or not vx_can_write(ven.workspace_id) then raise exception 'forbidden'; end if;
  if ven.pass_id is not null then
    select * into p from vx_venture_passes where id = ven.pass_id;
    return jsonb_build_object('pass', p.id, 'expires_at', p.expires_at, 'already', true);
  end if;
  select * into p from vx_venture_passes where workspace_id = ven.workspace_id and venture_id is null order by created_at limit 1 for update skip locked;
  if p is null then raise exception 'no_pass'; end if;
  update vx_venture_passes set venture_id = v, used_at = now(), expires_at = now() + make_interval(days => days) where id = p.id returning * into p;
  perform set_config('kathavi.pass_ok', 'yes', true);
  update vx_ventures set pass_id = p.id where id = v;
  perform set_config('kathavi.pass_ok', '', true);
  return jsonb_build_object('pass', p.id, 'expires_at', p.expires_at, 'already', false);
end $$;

-- 8. Prices: Idea Pass (₹1,999 once) and the Founder plan (₹2,499 a month). Existing products are left as they are.
update public.vx_settings set value = value || '{"idea_pass":{"name":"Idea Pass · one idea, 45 days","credits":0,"inr_minor":199900,"usd_minor":2499},"plan_founder":{"name":"Founder · 30 days","credits":1000,"plan":"founder","inr_minor":249900,"usd_minor":2999}}'::jsonb
 where key = 'products' and not (value ? 'idea_pass');
update public.vx_settings set value = jsonb_set(value, '{tiers,founder}', '{"name":"Founder","credits":1000}'::jsonb, true)
 where key = 'plans' and not (value->'tiers' ? 'founder');

-- 9. Product analytics vocabulary is enforced in the app (lib/events.ts); nothing to change here.

revoke execute on function public.vx_interview_open(text, text), public.vx_interview_consent(text, text),
  public.vx_interview_answer(text, text, smallint, text, text, text, numeric), public.vx_interview_finish(text, text) from public, authenticated;
grant execute on function public.vx_interview_open(text, text), public.vx_interview_consent(text, text),
  public.vx_interview_answer(text, text, smallint, text, text, text, numeric), public.vx_interview_finish(text, text) to anon, authenticated;
revoke execute on function public.vx_use_pass(uuid), public.vx_venture_spend(uuid), public.vx_venture_in(uuid, uuid) from public, anon;
grant execute on function public.vx_use_pass(uuid), public.vx_venture_spend(uuid), public.vx_venture_in(uuid, uuid) to authenticated;
revoke execute on function public.vx_grant_pass(), public.vx_ventures_guard(), public.vx_artifacts_guard(), public.vx_interviews_guard() from public, anon, authenticated;

grant select, insert, update, delete on public.vx_ventures to authenticated;
grant select, insert, update on public.vx_artifacts, public.vx_assumptions to authenticated;
grant select, insert, delete on public.vx_evidence to authenticated;
grant select, insert, update on public.vx_interviews to authenticated;
grant select on public.vx_interview_answers, public.vx_venture_passes to authenticated;
grant select, insert on public.vx_decisions, public.vx_model_calls to authenticated;
grant usage, select on sequence public.vx_model_calls_id_seq, public.vx_interview_answers_id_seq to authenticated;
-- history stays history: no one changes decisions, answers, passes or the cost log, whatever an older blanket grant says
revoke update, delete, truncate on public.vx_decisions, public.vx_interview_answers, public.vx_model_calls, public.vx_venture_passes from authenticated, anon;
revoke insert, update, delete, truncate on public.vx_interview_answers, public.vx_venture_passes from authenticated, anon;
