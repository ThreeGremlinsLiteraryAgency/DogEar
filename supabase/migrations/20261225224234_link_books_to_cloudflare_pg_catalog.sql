create table if not exists public.book_pg_links (
  legacy_book_id bigint primary key references public.books(id) on delete restrict,
  pg_number bigint not null check (pg_number > 0),
  d1_work_key text not null check (d1_work_key ~ '^(OL[0-9]+W|PG-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'),
  match_basis text not null check (match_basis in ('work_title_author','existing_source_work_key','native_submission')),
  linked_at timestamptz not null default now()
);
create index if not exists book_pg_links_pg_number_idx on public.book_pg_links(pg_number);
alter table public.book_pg_links enable row level security;
revoke all on table public.book_pg_links from public, anon, authenticated;
grant select on table public.book_pg_links to authenticated, anon;
grant select, insert, update, delete on table public.book_pg_links to service_role;
create policy "Read links for visible books" on public.book_pg_links
  for select to authenticated, anon
  using (exists (select 1 from public.books b where b.id = legacy_book_id));
comment on table public.book_pg_links is 'Verified bridge from legacy Supabase book IDs to stable Cloudflare D1 work identities. Existing user activity stays linked through legacy_book_id. Never use as a separate metadata catalog.';
