create table public.vocab_book_aliases (
  alias text not null check (
    char_length(alias) between 1 and 32
    and alias ~ '^[가-힣A-Za-z][가-힣A-Za-z0-9 ]*$'
  ),
  alias_key text generated always as (lower(replace(alias, ' ', ''))) stored primary key,
  category_key text not null references public.vocab_categories(key) on update cascade on delete cascade
);
alter table public.vocab_book_aliases enable row level security;
revoke all on public.vocab_book_aliases from public, anon, authenticated;
grant select, insert (alias, category_key), delete on public.vocab_book_aliases to authenticated;

create policy admins_read_book_aliases on public.vocab_book_aliases for select to authenticated
  using (exists (select 1 from public.admins where id = (select auth.uid())));
create policy admins_add_book_aliases on public.vocab_book_aliases for insert to authenticated
  with check (exists (select 1 from public.admins where id = (select auth.uid())));
create policy admins_remove_book_aliases on public.vocab_book_aliases for delete to authenticated
  using (exists (select 1 from public.admins where id = (select auth.uid())));

create index vocab_book_aliases_category_key_idx on public.vocab_book_aliases (category_key);
