# Only Gains

Only Gains is a static fitness accountability app for a small friend group. It tracks press ups and running, stores submissions, and syncs everyone onto one shared beta leaderboard through Supabase Auth.

## Private Test Warning

This build is suitable for a **private friend-group beta only**.

Why:
- authentication exists, but the beta leaderboard is intentionally simplified to one shared circle
- manual backfill is still trust-based
- your RLS policies must be set correctly for beta reads/writes

Do **not** treat this build as production-safe for public launch yet.

## Beta Leaderboard Setup

The app expects one fixed shared beta circle with this id:

```sql
c769af17-6d63-41aa-8293-a4fd74d586f8
```

The `circles` table must already contain a row with that id.

Example:

```sql
insert into public.circles (id, name, invite_code, created_by)
values (
  'c769af17-6d63-41aa-8293-a4fd74d586f8',
  'Only Gains Beta',
  'BETAOG01',
  'REPLACE_WITH_AN_EXISTING_AUTH_USER_ID'
)
on conflict (id) do nothing;
```

## Supabase Setup For Private Beta

The app expects these tables:

```sql
create extension if not exists pgcrypto;

create table profiles (
  id text primary key,
  name text not null,
  avatar text,
  accent_color text,
  created_at timestamptz default now()
);

create table circles (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  invite_code text unique not null,
  created_by text not null,
  created_at timestamptz default now()
);

create table circle_memberships (
  circle_id uuid not null references circles(id) on delete cascade,
  user_id text not null references profiles(id) on delete cascade,
  role text not null default 'member',
  joined_at timestamptz default now(),
  primary key (circle_id, user_id)
);

create table submissions (
  id text primary key,
  user_id text not null references profiles(id) on delete cascade,
  circle_id uuid not null references circles(id) on delete cascade,
  activity_type text not null,
  value numeric not null,
  unit text not null,
  source text not null,
  note text,
  created_at timestamptz not null,
  activity_date timestamptz not null,
  year int not null,
  month int not null
);
```

### Required Beta Permissions

RLS must allow authenticated users to:
- select the beta circle row in `circles`
- insert/select their own row in `circle_memberships` for `c769af17-6d63-41aa-8293-a4fd74d586f8`
- insert their own submissions for that beta circle
- read submissions for that beta circle
- delete only their own submissions

At a minimum, verify your policies support:

```sql
select *
from public.circles
where id = 'c769af17-6d63-41aa-8293-a4fd74d586f8';
```

```sql
delete from public.submissions
where circle_id = 'c769af17-6d63-41aa-8293-a4fd74d586f8'
  and user_id = auth.uid();
```

## What Is Safe For Private Testing

Reasonably acceptable for a small trusted friend group:
- deploying the static app publicly
- using the Supabase publishable key in the client
- using Supabase Auth with authenticated-only beta policies
- trusting friends not to abuse backfill

## What Must Be Fixed Before Public Launch

Before sharing beyond a small trusted group, you must add:
- real authentication
- row-level security policies
- server-verified user identity
- restrictions so users can only edit their own profile and submissions
- tighter circle membership checks
- safer invite flows
- auditability and abuse controls for manual backfill

## Using The Live Leaderboard

Inside Settings:
1. Save your profile.
2. Paste your Supabase project URL.
3. Paste your Supabase anon key.
4. Click `Test Supabase Connection`.
5. Create a circle or join one with an invite code.
6. Click `Sync Circle` if needed.

## Deployment

This app is a static site.

Upload this folder to Netlify:

`C:\Users\gauti\OneDrive\Documents\New project 2`
