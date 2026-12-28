-- Ещё секундочку! — production migration for Supabase Postgres.
-- Idempotent schema migration. No data reset. Run as the project owner in SQL Editor.
begin;

create schema if not exists sek_private;
revoke all on schema sek_private from public, anon, authenticated, service_role;

create table if not exists sek_private.game (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{1,80}$'),
  base_ms bigint not null check (base_ms between 1 and 9007199254740991),
  plus_count bigint not null default 0 check (plus_count >= 0),
  minus_count bigint not null default 0 check (minus_count >= 0),
  version bigint not null default 0 check (version >= 0),
  finished_at_ms bigint
);
-- Keep accepted IDs for the lifetime of the game, so retries never double-count.
create table if not exists sek_private.action (
  game_id text not null references sek_private.game(id) on delete cascade,
  action_id text not null check (action_id ~ '^[A-Za-z0-9-]{16,80}$'),
  direction text not null check (direction in ('plus','minus')),
  primary key (game_id, action_id)
);
-- Only pseudonymous HMACs are used for rate limiting; no raw IPs or cookie tokens.
-- Expired entries are removed during presses and upon archive.
create table if not exists sek_private.rate_event (
  game_id text not null references sek_private.game(id) on delete cascade,
  action_id text not null,
  network_key text not null check (network_key ~ '^[0-9a-f]{64}$'),
  session_key text not null check (session_key ~ '^[0-9a-f]{64}$'),
  at_ms bigint not null,
  primary key (game_id, action_id)
);
create index if not exists sek_rate_by_network on sek_private.rate_event (game_id, network_key, at_ms);
create index if not exists sek_rate_by_session on sek_private.rate_event (game_id, session_key, at_ms);
create index if not exists sek_rate_by_time on sek_private.rate_event (game_id, at_ms);

alter table sek_private.game enable row level security;
alter table sek_private.action enable row level security;
alter table sek_private.rate_event enable row level security;
revoke all on all tables in schema sek_private from public, anon, authenticated, service_role;

create or replace function sek_private.lock_game(p_game_id text, p_base_ms bigint)
returns sek_private.game language plpgsql
set search_path = ''
as $$
declare g sek_private.game;
begin
  if p_game_id is null or p_game_id !~ '^[A-Za-z0-9_-]{1,80}$'
      or p_base_ms is null or p_base_ms not between 1 and 9007199254740991 then
    raise exception 'invalid game configuration';
  end if;
  select * into g from sek_private.game where id = p_game_id for update;
  if not found then
    -- Concurrent first visitors can initialize only once. Never reset an existing game.
    insert into sek_private.game(id, base_ms) values (p_game_id, p_base_ms)
      on conflict (id) do nothing;
    select * into strict g from sek_private.game where id = p_game_id for update;
  end if;
  return g;
end;
$$;

create or replace function sek_private.expire(g sek_private.game, t bigint)
returns sek_private.game language plpgsql
set search_path = ''
as $$
declare deadline bigint := g.base_ms + (g.plus_count-g.minus_count)*1000;
begin
  if g.finished_at_ms is null and t >= deadline then
    update sek_private.game set finished_at_ms=deadline, version=version+1
      where id=g.id returning * into g;
    delete from sek_private.rate_event where game_id=g.id;
  end if;
  return g;
end;
$$;

create or replace function sek_private.snapshot(g sek_private.game, t bigint)
returns jsonb language sql immutable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'gameId', g.id,
    'serverNowMs', t,
    'baseMs', g.base_ms,
    'targetMs', g.base_ms + (g.plus_count-g.minus_count)*1000,
    'offsetSec', g.plus_count-g.minus_count,
    'plusCount', g.plus_count,
    'minusCount', g.minus_count,
    'version', g.version,
    'status', case when g.finished_at_ms is null then 'live' else 'finished' end,
    'finishedAtMs', g.finished_at_ms
  );
$$;

-- Every RPC runs in one transaction. Read actual clock AFTER the row-lock wait
-- (now()/transaction_timestamp() preceding a wait would be stale).
create or replace function public.sek_state(p_game_id text, p_base_ms bigint)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare g sek_private.game;
declare t bigint;
begin
  -- Ordinary polls are read-only and do not queue behind each other or votes.
  -- If initialization or expiration might be needed, lock and re-read. A
  -- concurrent last-second vote could have changed the deadline in the meantime.
  select * into g from sek_private.game where id=p_game_id;
  if found then
    t := pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp())*1000)::bigint;
    if g.finished_at_ms is not null or t < g.base_ms+(g.plus_count-g.minus_count)*1000 then
      return sek_private.snapshot(g,t);
    end if;
  end if;
  g := sek_private.lock_game(p_game_id, p_base_ms);
  t := pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp())*1000)::bigint;
  g := sek_private.expire(g,t);
  return sek_private.snapshot(g,t);
end;
$$;

create or replace function public.sek_press(
  p_game_id text, p_base_ms bigint, p_action_id text, p_direction text,
  p_network_key text, p_session_key text
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare g sek_private.game;
declare t bigint;
declare old_direction text;
declare result_code integer;
declare result_name text;
declare next_plus bigint;
declare next_minus bigint;
begin
  if p_action_id is null or p_action_id !~ '^[A-Za-z0-9-]{16,80}$'
     or p_direction is null or p_direction not in ('plus','minus')
     or p_network_key is null or p_network_key !~ '^[0-9a-f]{64}$'
     or p_session_key is null or p_session_key !~ '^[0-9a-f]{64}$' then
    return pg_catalog.jsonb_build_object('code',400,'result','invalid');
  end if;

  g := sek_private.lock_game(p_game_id,p_base_ms);
  t := pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp())*1000)::bigint;
  g := sek_private.expire(g,t);

  select a.direction into old_direction from sek_private.action a
    where a.game_id=g.id and a.action_id=p_action_id;
  if found then
    -- Even after archive, an accepted action ID stays idempotent.
    if old_direction=p_direction then result_code:=200; result_name:='duplicate';
    else result_code:=409; result_name:='conflict'; end if;
  elsif g.finished_at_ms is not null then
    result_code:=200; result_name:='finished';
  else
    delete from sek_private.rate_event e where e.game_id=g.id and e.at_ms<=t-1000;
    -- The game lock serializes the limits with each accepted vote. No in-memory
    -- counters, no race across concurrent functions or restarts.
    if (select count(*) from sek_private.rate_event e
        where e.game_id=g.id and e.network_key=p_network_key and e.at_ms>t-1000)>=30
      or (select count(*) from sek_private.rate_event e
        where e.game_id=g.id and e.session_key=p_session_key and e.at_ms>t-1000)>=3 then
      result_code:=429; result_name:='limited';
    else
      insert into sek_private.action(game_id,action_id,direction)
        values(g.id,p_action_id,p_direction);
      insert into sek_private.rate_event(game_id,action_id,network_key,session_key,at_ms)
        values(g.id,p_action_id,p_network_key,p_session_key,t);
      next_plus := g.plus_count + case when p_direction='plus' then 1 else 0 end;
      next_minus := g.minus_count + case when p_direction='minus' then 1 else 0 end;
      -- A minus vote crossing zero archives at the click; an elapsed original
      -- deadline was already archived above, so a late plus can never revive it.
      update sek_private.game
        set plus_count=next_plus, minus_count=next_minus, version=version+1,
            finished_at_ms=case when t >= g.base_ms+(next_plus-next_minus)*1000 then t else null end
        where id=g.id returning * into g;
      if g.finished_at_ms is not null then
        delete from sek_private.rate_event e where e.game_id=g.id;
      end if;
      result_code:=200; result_name:='accepted';
    end if;
  end if;

  return pg_catalog.jsonb_build_object('code',result_code,'result',result_name,'state',sek_private.snapshot(g,t));
end;
$$;

-- RLS does not protect RPCs: explicitly revoke default PUBLIC execution.
revoke all on all functions in schema sek_private from public, anon, authenticated, service_role;
revoke execute on function public.sek_state(text,bigint) from public, anon, authenticated;
revoke execute on function public.sek_press(text,bigint,text,text,text,text) from public, anon, authenticated;
grant execute on function public.sek_state(text,bigint) to service_role;
grant execute on function public.sek_press(text,bigint,text,text,text,text) to service_role;
commit;
