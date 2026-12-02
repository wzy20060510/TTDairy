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

-- ============ 0.2.0：头像、配色、朋友 ============

-- 个人资料多两项：头像（avatars 桶里的路径）、配色
alter table public.profiles add column if not exists avatar text;
alter table public.profiles add column if not exists palette text;

-- 别人只能看到：用户名、昵称、头像（生日永远只有自己能看）
-- 按用户名精确查找（加好友用），查不到就是空
create or replace function public.find_person(name text)
returns table (user_id uuid, username text, nickname text, avatar text)
language sql
stable
security definer
set search_path = public
as $$
  select p.user_id, p.username, p.nickname, p.avatar
  from public.profiles p
  where p.username = lower(trim(name));
$$;

-- 按 id 批量取名字和头像（显示好友、评论、点赞、评价的人）
create or replace function public.people(ids uuid[])
returns table (user_id uuid, username text, nickname text, avatar text)
language sql
stable
security definer
set search_path = public
as $$
  select p.user_id, p.username, p.nickname, p.avatar
  from public.profiles p
  where p.user_id = any (ids)
  limit 500;
$$;

-- 好友关系：A→B 一行表示 A 想加 B；两边各有一行才算好友
-- 申请 = 插一行；同意 = 对方插回一行；拒绝 / 撤回 / 删好友 = 删掉相关的行
create table if not exists public.friend_links (
  from_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  to_id       uuid not null references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (from_id, to_id),
  constraint friend_links_not_self check (from_id <> to_id)
);
create index if not exists friend_links_to_idx on public.friend_links (to_id);

alter table public.friend_links enable row level security;
drop policy if exists "see own links" on public.friend_links;
create policy "see own links" on public.friend_links
  for select to authenticated
  using (from_id = (select auth.uid()) or to_id = (select auth.uid()));
drop policy if exists "send request" on public.friend_links;
create policy "send request" on public.friend_links
  for insert to authenticated
  with check (from_id = (select auth.uid()));
drop policy if exists "remove link" on public.friend_links;
create policy "remove link" on public.friend_links
  for delete to authenticated
  using (from_id = (select auth.uid()) or to_id = (select auth.uid()));
grant select, insert, delete on public.friend_links to authenticated;
revoke all on public.friend_links from anon;

-- 我和 other 是不是好友（只能查自己的）
create or replace function public.is_friend(other uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.friend_links where from_id = auth.uid() and to_id = other)
     and exists (select 1 from public.friend_links where from_id = other and to_id = auth.uid());
$$;

-- 存储桶里的文件夹名是用户 id，不是 id 的一律当作不是好友
create or replace function public.is_friend_folder(folder text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return public.is_friend(folder::uuid);
exception when others then
  return false;
end;
$$;

-- 好友的作息：只读、只有好友（和自己）能读。
-- 不改 sleeps 表的权限，免得旧版本 App 同步时把好友的作息拉进自己的记录里
create or replace function public.friend_sleeps(friend uuid, from_ms bigint, to_ms bigint)
returns table (user_id uuid, start_at bigint, end_at bigint)
language sql
stable
security definer
set search_path = public
as $$
  select s.user_id, s.start_at, s.end_at
  from public.sleeps s
  where s.user_id = friend
    and (friend = auth.uid() or public.is_friend(friend))
    and not s.deleted
    and s.end_at is not null
    and s.end_at >= from_ms
    and s.start_at < to_ms
  order by s.start_at
  limit 3000;
$$;

-- 所有好友在一段时间里的作息（好友列表显示“昨晚睡了多久”）
create or replace function public.friends_sleeps(from_ms bigint, to_ms bigint)
returns table (user_id uuid, start_at bigint, end_at bigint)
language sql
stable
security definer
set search_path = public
as $$
  select s.user_id, s.start_at, s.end_at
  from public.sleeps s
  where public.is_friend(s.user_id)
    and not s.deleted
    and s.end_at is not null
    and s.end_at >= from_ms
    and s.start_at < to_ms
  order by s.start_at
  limit 3000;
$$;

-- 写入时间统一用服务器时间
create or replace function public.ttd_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- 睡眠评价：每人每晚一次，可以改选或取消；能看到主页的人都能看到
-- choice：1 睡得很香，继续坚持；2 睡得太少，早点休息；3 睡得太多，起来干活
create table if not exists public.sleep_ratings (
  target_id   uuid not null references auth.users (id) on delete cascade,
  day         text not null,              -- 被评价那一觉醒来的日期 YYYY-MM-DD
  rater_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  choice      smallint not null,
  updated_at  timestamptz not null default now(),
  primary key (target_id, day, rater_id),
  constraint sleep_ratings_not_self check (target_id <> rater_id),
  constraint sleep_ratings_choice check (choice between 1 and 3),
  constraint sleep_ratings_day check (day ~ '^\d{4}-\d{2}-\d{2}$')
);
create index if not exists sleep_ratings_rater_idx on public.sleep_ratings (rater_id);
drop trigger if exists ttd_touch on public.sleep_ratings;
create trigger ttd_touch before insert or update on public.sleep_ratings
  for each row execute function public.ttd_touch();

alter table public.sleep_ratings enable row level security;
drop policy if exists "read ratings" on public.sleep_ratings;
create policy "read ratings" on public.sleep_ratings
  for select to authenticated
  using (target_id = (select auth.uid()) or rater_id = (select auth.uid()) or public.is_friend(target_id));
drop policy if exists "rate friends" on public.sleep_ratings;
create policy "rate friends" on public.sleep_ratings
  for insert to authenticated
  with check (rater_id = (select auth.uid()) and public.is_friend(target_id));
drop policy if exists "change my rating" on public.sleep_ratings;
create policy "change my rating" on public.sleep_ratings
  for update to authenticated
  using (rater_id = (select auth.uid()))
  with check (rater_id = (select auth.uid()) and public.is_friend(target_id));
drop policy if exists "remove my rating" on public.sleep_ratings;
create policy "remove my rating" on public.sleep_ratings
  for delete to authenticated
  using (rater_id = (select auth.uid()));
grant select, insert, update, delete on public.sleep_ratings to authenticated;
revoke all on public.sleep_ratings from anon;

-- 时刻（像朋友圈）：只有发帖人的好友和自己能看到
create table if not exists public.posts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  body        text not null default '',
  images      jsonb not null default '[]'::jsonb,   -- moments 桶里的路径
  from_note   boolean not null default false,       -- 从感想转发的
  created_at  timestamptz not null default now(),
  constraint posts_body_length check (char_length(body) <= 5000)
);
create index if not exists posts_time_idx on public.posts (created_at desc);
create index if not exists posts_user_idx on public.posts (user_id, created_at desc);

alter table public.posts enable row level security;
drop policy if exists "read posts" on public.posts;
create policy "read posts" on public.posts
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_friend(user_id));
drop policy if exists "write my posts" on public.posts;
create policy "write my posts" on public.posts
  for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists "delete my posts" on public.posts;
create policy "delete my posts" on public.posts
  for delete to authenticated
  using (user_id = (select auth.uid()));
grant select, insert, delete on public.posts to authenticated;
revoke all on public.posts from anon;

create or replace function public.can_see_post(pid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.posts p
    where p.id = pid and (p.user_id = auth.uid() or public.is_friend(p.user_id))
  );
$$;

create or replace function public.owns_post(pid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.posts p where p.id = pid and p.user_id = auth.uid());
$$;

create table if not exists public.post_likes (
  post_id     uuid not null references public.posts (id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.post_likes enable row level security;
drop policy if exists "read likes" on public.post_likes;
create policy "read likes" on public.post_likes
  for select to authenticated
  using (public.can_see_post(post_id));
drop policy if exists "like" on public.post_likes;
create policy "like" on public.post_likes
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.can_see_post(post_id));
drop policy if exists "unlike" on public.post_likes;
create policy "unlike" on public.post_likes
  for delete to authenticated
  using (user_id = (select auth.uid()));
grant select, insert, delete on public.post_likes to authenticated;
revoke all on public.post_likes from anon;

create table if not exists public.post_comments (
  id          uuid primary key default gen_random_uuid(),
  post_id     uuid not null references public.posts (id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  reply_to    uuid references auth.users (id) on delete set null,   -- 回复了谁
  body        text not null,
  created_at  timestamptz not null default now(),
  constraint post_comments_body_length check (char_length(body) between 1 and 1000)
);
create index if not exists post_comments_post_idx on public.post_comments (post_id, created_at);
alter table public.post_comments enable row level security;
drop policy if exists "read comments" on public.post_comments;
create policy "read comments" on public.post_comments
  for select to authenticated
  using (public.can_see_post(post_id));
drop policy if exists "comment" on public.post_comments;
create policy "comment" on public.post_comments
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.can_see_post(post_id));
drop policy if exists "delete comment" on public.post_comments;
create policy "delete comment" on public.post_comments
  for delete to authenticated
  using (user_id = (select auth.uid()) or public.owns_post(post_id));
grant select, insert, delete on public.post_comments to authenticated;
revoke all on public.post_comments from anon;

-- 消息：别人给我点赞、评论、回复我、评价我的睡眠（按权限过滤，只是把几张表拼在一起）
create or replace function public.inbox(since timestamptz)
returns table (kind text, actor uuid, post_id uuid, day text, choice smallint, body text, at timestamptz)
language sql
stable
set search_path = public
as $$
  select * from (
    select 'like'::text, l.user_id, l.post_id, null::text, null::smallint, null::text, l.created_at
    from public.post_likes l join public.posts p on p.id = l.post_id
    where p.user_id = auth.uid() and l.user_id <> auth.uid() and l.created_at > since
    union all
    select case when c.reply_to = auth.uid() then 'reply' else 'comment' end, c.user_id, c.post_id, null::text, null::smallint, c.body, c.created_at
    from public.post_comments c join public.posts p on p.id = c.post_id
    where (p.user_id = auth.uid() or c.reply_to = auth.uid()) and c.user_id <> auth.uid() and c.created_at > since
    union all
    select 'rating'::text, r.rater_id, null::uuid, r.day, r.choice, null::text, r.updated_at
    from public.sleep_ratings r
    where r.target_id = auth.uid() and r.updated_at > since
  ) x
  order by 7 desc
  limit 100;
$$;

-- 这些函数只给登录的人用
do $$
declare
  f text;
begin
  foreach f in array array[
    'find_person(text)', 'people(uuid[])', 'is_friend(uuid)', 'is_friend_folder(text)',
    'friend_sleeps(uuid, bigint, bigint)', 'friends_sleeps(bigint, bigint)',
    'can_see_post(uuid)', 'owns_post(uuid)', 'inbox(timestamptz)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;

-- 头像：公开桶（知道地址就能看），只能改自己文件夹
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do update set public = true;

drop policy if exists "ttd own avatars" on storage.objects;
create policy "ttd own avatars" on storage.objects
  for all to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 时刻的图片：私有桶，自己能改，好友能看
insert into storage.buckets (id, name, public)
values ('moments', 'moments', false)
on conflict (id) do nothing;

drop policy if exists "ttd own moments" on storage.objects;
create policy "ttd own moments" on storage.objects
  for all to authenticated
  using (bucket_id = 'moments' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'moments' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "ttd friends moments" on storage.objects;
create policy "ttd friends moments" on storage.objects
  for select to authenticated
  using (bucket_id = 'moments' and public.is_friend_folder((storage.foldername(name))[1]));

-- ============ 0.3.0：专注、碎碎念 ============
-- 两张表都只有自己能读写（不给好友看），规则和上面四张表一样
create table if not exists public.focuses (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  start_at    bigint not null,
  end_at      bigint,
  created_at  bigint not null,
  updated_at  bigint not null,
  deleted     boolean not null default false,
  synced_at   timestamptz not null default now()
);

-- source：insomnia 失眠碎碎念 / distract 分心碎碎念；task_id：转成待办后对应的待办
create table if not exists public.mutters (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  text        text not null default '',
  urgent      boolean not null default false,
  important   boolean not null default false,
  source      text not null default 'distract',
  done        boolean not null default false,
  done_at     bigint,
  task_id     uuid,
  created_at  bigint not null,
  updated_at  bigint not null,
  deleted     boolean not null default false,
  synced_at   timestamptz not null default now()
);

do $$
declare
  t text;
begin
  foreach t in array array['focuses', 'mutters'] loop
    execute format('create index if not exists %I on public.%I (user_id, synced_at, id)', t || '_sync_idx', t);

    execute format('drop trigger if exists ttd_guard on public.%I', t);
    execute format('create trigger ttd_guard before insert or update on public.%I for each row execute function public.ttd_guard()', t);

    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);

    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end;
$$;
