-- =====================================================================
-- quizlet-app: full Supabase schema for a NEW project
-- Run once in Supabase → SQL Editor. (Your current production DB already has all of this.)
--
-- Security model: the browser never writes to the DB. The server writes with the
-- service_role key (bypasses RLS) after checking the logged-in user. RLS is on for every
-- table; the only policies are read policies (own rows / published content).
-- =====================================================================

-- Shared trigger: keep updated_at current on UPDATE
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin new.updated_at = now(); return new; end $$;


-- ---------------------------------------------------------------------
-- 1. Flashcard progress: learned / unlearned per card (api/server.js /api/progress*)
-- ---------------------------------------------------------------------
create table if not exists public.user_progress (
  user_id     uuid not null references auth.users(id) on delete cascade,
  type        text not null check (type in ('tu-vung', 'ngu-phap')),
  level       text not null check (level in ('n1', 'n2', 'n3', 'n4', 'n5')),
  card_id     text not null,
  status      text not null check (status in ('learned', 'unlearned')),
  updated_at  timestamptz not null default now(),
  primary key (user_id, type, level, card_id)          -- upsert onConflict: user_id,type,level,card_id
);
create index if not exists user_progress_status_idx
  on public.user_progress (user_id, type, level, status);

alter table public.user_progress enable row level security;
create policy "Users read own progress" on public.user_progress
  for select to authenticated using ((select auth.uid()) = user_id);


-- ---------------------------------------------------------------------
-- 2. Study position per deck and mode (api/server.js /api/session)
-- ---------------------------------------------------------------------
create table if not exists public.user_session_state (
  user_id          uuid not null references auth.users(id) on delete cascade,
  type             text not null,
  level            text not null,
  mode             text not null check (mode in ('normal', 'unlearned', 'learned')),
  order_ids        jsonb   not null default '[]',      -- card order of the current round
  current_index    int     not null default 0,
  session_verdict  jsonb   not null default '{}',      -- { cardId: 'learned' | 'unlearned' }
  srs_on           boolean not null default false,
  updated_at       timestamptz not null default now(),
  primary key (user_id, type, level, mode)              -- upsert onConflict: user_id,type,level,mode
);

alter table public.user_session_state enable row level security;
create policy "Users read own session state" on public.user_session_state
  for select to authenticated using ((select auth.uid()) = user_id);


-- ---------------------------------------------------------------------
-- 3. Mock test history: one row per submit, written only from the server's own grading
--    (api/testHistory.js)
-- ---------------------------------------------------------------------
create table if not exists public.user_test_results (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  level        text not null,                 -- 'n2'
  slug         text not null,                 -- 'de-2024-12'
  mode         text not null check (mode in ('exam', 'practice')),
  score        int  not null,                 -- scaled score, e.g. 85
  max_score    int  not null,                 -- 120
  correct      int  not null,
  total        int  not null,
  passed       boolean not null,
  groups       jsonb not null default '[]',   -- per-section scores
  answers      jsonb not null default '{}',   -- {"q1":0,"g3":2,...}
  duration_sec int,
  created_at   timestamptz not null default now()
);
create index if not exists user_test_results_user_test_idx
  on public.user_test_results (user_id, level, slug, created_at desc);

alter table public.user_test_results enable row level security;
create policy "Users read own test results" on public.user_test_results
  for select to authenticated using ((select auth.uid()) = user_id);


-- ---------------------------------------------------------------------
-- 4. Posts (/bai-viet, api/posts.js). Written by the owner in SQL Editor / Table Editor.
-- ---------------------------------------------------------------------
create table if not exists public.posts (
  id            bigint generated always as identity primary key,
  slug          text not null unique check (slug ~ '^[a-z0-9-]+$'),
  title         text not null,
  title_en      text,
  excerpt       text,
  excerpt_en    text,
  body_html     text not null,
  body_html_en  text,
  cover_image   text,
  tags          text[] not null default '{}',
  published     boolean not null default false,
  published_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists posts_published_idx on public.posts (published, published_at desc);

create trigger posts_set_updated_at
  before update on public.posts
  for each row execute function public.set_updated_at();

alter table public.posts enable row level security;
create policy "Read published posts" on public.posts
  for select using (published = true);


-- ---------------------------------------------------------------------
-- 5. Post comments with optional GIF / image attachment (api/comments.js)
-- ---------------------------------------------------------------------
create table if not exists public.post_comments (
  id                 bigint generated always as identity primary key,
  post_id            bigint not null references public.posts(id) on delete cascade,
  user_id            uuid   not null references auth.users(id)   on delete cascade,
  parent_id          bigint references public.post_comments(id)  on delete cascade, -- one level of replies
  author_name        text   not null check (char_length(author_name) between 1 and 50),
  body               text   not null default '',
  is_hidden          boolean not null default false,               -- owner hides spam in Table Editor
  attachment_type    text check (attachment_type in ('gif', 'image')),
  attachment_url     text,
  attachment_path    text,                                         -- images only: path in Storage
  attachment_width   int,
  attachment_height  int,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint post_comments_attachment_chk
    check ((attachment_type is null) = (attachment_url is null)),
  constraint post_comments_body_chk
    check (char_length(body) <= 2000
           and (char_length(btrim(body)) > 0 or attachment_url is not null))
);
create index if not exists post_comments_post_idx on public.post_comments (post_id, created_at);
create index if not exists post_comments_user_idx on public.post_comments (user_id, created_at);

create trigger post_comments_set_updated_at
  before update on public.post_comments
  for each row execute function public.set_updated_at();

alter table public.post_comments enable row level security;
create policy "Read visible comments of published posts" on public.post_comments
  for select using (
    is_hidden = false
    and exists (select 1 from public.posts p where p.id = post_id and p.published)
  );


-- ---------------------------------------------------------------------
-- 6. Storage bucket for comment images: public read, uploads only via the server's
--    one-time signed URLs (no storage policies needed)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comment-images', 'comment-images', true, 5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;


-- ---------------------------------------------------------------------
-- 7. Daily study log: cards studied per day (daily goal ring + study calendar on the Dashboard).
--    `day` is the learner's local date. Written only by the server through add_study_log().
-- ---------------------------------------------------------------------
create table if not exists public.user_study_log (
  user_id  uuid not null references auth.users(id) on delete cascade,
  day      date not null,
  cards    int  not null default 0 check (cards >= 0),
  primary key (user_id, day)
);

alter table public.user_study_log enable row level security;
create policy "Users read own study log" on public.user_study_log
  for select using (auth.uid() = user_id);

-- Atomic add (n may be negative after an undo; never below 0)
create or replace function public.add_study_log(p_user uuid, p_day date, p_n int) returns void
language sql as $$
  insert into public.user_study_log (user_id, day, cards)
  values (p_user, p_day, greatest(0, p_n))
  on conflict (user_id, day) do update
    set cards = greatest(0, public.user_study_log.cards + p_n);
$$;
-- Only the server (service role) may call it: otherwise anyone could write to another user's log
revoke all on function public.add_study_log(uuid, date, int) from public, anon, authenticated;
grant execute on function public.add_study_log(uuid, date, int) to service_role;


-- ---------------------------------------------------------------------
-- 8. Storage bucket for profile photos (/ho-so): public read, written only by the server
--    (service role) after it checks the image; the browser sends a 256px square WebP/JPEG.
--    Profile fields live in auth user_metadata: display_name, target_level,
--    profile_avatar_url, profile_avatar_path (own keys: Google sign-in overwrites avatar_url/full_name).
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 204800, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;
