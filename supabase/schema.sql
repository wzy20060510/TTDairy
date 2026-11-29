-- TTDairy 云端数据库
-- 用法：Supabase 控制台 → SQL Editor → New query，把整个文件粘进去，点 Run。
-- 可以重复运行，不会删数据。

-- ============ 写入保护 ============
-- 1. 比服务器上旧的版本（updated_at 更小）写不进来，避免旧设备把新内容盖掉
-- 2. 每次写入都记下服务器时间 synced_at，客户端按它增量拉取，不受手机时钟影响
create or replace function public.ttd_guard()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' then
    if new.updated_at < old.updated_at then
      return null;
    end if;
    new.user_id := old.user_id;
  end if;
  new.synced_at := clock_timestamp();
  return new;
end;
$$;

-- ============ 表 ============
create table if not exists public.events (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null default '',
  place       text not null default '',
  note        text not null default '',
  date        text not null,              -- 第一次发生的日期 YYYY-MM-DD
  start_time  text not null,              -- HH:mm
  end_time    text not null,
  repeat      text not null default 'none',
  until       text,
  exdates     jsonb not null default '[]'::jsonb,
  remind      integer,
  created_at  bigint not null,
  updated_at  bigint not null,
  deleted     boolean not null default false,
  synced_at   timestamptz not null default now()
);

create table if not exists public.tasks (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null default '',
  due         text,
  done        boolean not null default false,
  done_at     bigint,
  remind_at   text,
  created_at  bigint not null,
  updated_at  bigint not null,
  deleted     boolean not null default false,
  synced_at   timestamptz not null default now()
);

create table if not exists public.sleeps (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  start_at    bigint not null,
  end_at      bigint,
  created_at  bigint not null,
  updated_at  bigint not null,
  deleted     boolean not null default false,
  synced_at   timestamptz not null default now()
);

create table if not exists public.notes (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null default '',
  body        text not null default '',
  tags        jsonb not null default '[]'::jsonb,
  images      jsonb not null default '[]'::jsonb,
  date        bigint not null,
  created_at  bigint not null,
  updated_at  bigint not null,
  deleted     boolean not null default false,
  synced_at   timestamptz not null default now()
);

-- ============ 索引、触发器、权限（四张表一样） ============
do $$
declare
  t text;
begin
  foreach t in array array['events', 'tasks', 'sleeps', 'notes'] loop
    execute format('create index if not exists %I on public.%I (user_id, synced_at, id)', t || '_sync_idx', t);

    execute format('drop trigger if exists ttd_guard on public.%I', t);
    execute format('create trigger ttd_guard before insert or update on public.%I for each row execute function public.ttd_guard()', t);

    -- 只能读写自己的数据
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);

    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end;
$$;

-- ============ 图片 ============
-- 私有存储桶，路径是 用户id/图片id，只能访问自己文件夹
insert into storage.buckets (id, name, public)
values ('images', 'images', false)
on conflict (id) do nothing;

drop policy if exists "ttd own images" on storage.objects;
create policy "ttd own images" on storage.objects
  for all to authenticated
  using (bucket_id = 'images' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'images' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ============ 个人资料（0.1.2 新增） ============
-- 用户名全站唯一（以后加好友靠它搜），只能小写字母、数字、下划线，3–20 位；昵称随意；生日只有自己能看
create table if not exists public.profiles (
  user_id     uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  username    text unique,
  nickname    text not null default '',
  birthday    text,                       -- YYYY-MM-DD
  updated_at  timestamptz not null default now(),
  constraint profiles_username_format check (username is null or username ~ '^[a-z0-9_]{3,20}$'),
  constraint profiles_nickname_length check (char_length(nickname) <= 20)
);

alter table public.profiles enable row level security;
drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.profiles to authenticated;
revoke all on public.profiles from anon;

-- 检查用户名是否可用：只返回能不能用，看不到别人的任何资料
create or replace function public.username_available(name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (
    select 1 from public.profiles
    where username = lower(name) and user_id <> auth.uid()
  );
$$;
revoke all on function public.username_available(text) from public, anon;
grant execute on function public.username_available(text) to authenticated;
