-- Cole este arquivo inteiro em Supabase > SQL Editor > Run.
-- Pode rodar de novo a qualquer momento (ao atualizar o site, por exemplo): não apaga dados.
-- Cria as tabelas de exercícios, treinos e atletas, com regras de acesso:
--  * qualquer pessoa logada vê o que estiver marcado como público (pub = true);
--  * só o dono cria, altera e apaga os próprios dados;
--  * a lista de atletas (keepers) é sempre privada;
--  * o nome do autor vem do login e não pode ser trocado para se passar por outra pessoa;
--  * cada registro tem tamanho máximo, para ninguém encher o banco de lixo.

create table if not exists public.drills  (id uuid primary key default gen_random_uuid(), owner uuid not null, owner_name text not null default '', data jsonb not null, pub boolean not null default true,  created_at timestamptz not null default now());
create table if not exists public.plans   (id uuid primary key default gen_random_uuid(), owner uuid not null, owner_name text not null default '', data jsonb not null, pub boolean not null default true,  created_at timestamptz not null default now());
create table if not exists public.keepers (id uuid primary key default gen_random_uuid(), owner uuid not null, owner_name text not null default '', data jsonb not null, pub boolean not null default false, created_at timestamptz not null default now());

-- Dono e nome do autor vêm sempre do login, nunca do navegador.
-- O usuário é a parte antes do @ do e-mail do login (que o navegador não consegue forjar);
-- o "username" gravado no perfil só é usado para manter maiúsculas/minúsculas quando bate com ele.
create or replace function public.gk_stamp() returns trigger language plpgsql security definer set search_path = public as $$
declare
  meta text := left(coalesce(auth.jwt() -> 'user_metadata' ->> 'username', ''), 20);
  mail text := left(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1), 20);
begin
  if tg_op = 'INSERT' then
    new.owner := auth.uid();
    new.owner_name := case when mail = '' then meta when lower(meta) = lower(mail) then meta else mail end;
  else
    new.owner := old.owner;
    new.owner_name := old.owner_name;
  end if;
  if tg_table_name = 'keepers' then new.pub := false; end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['drills','plans','keepers'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop trigger if exists gk_stamp on public.%I', t);
    execute format('create trigger gk_stamp before insert or update on public.%I for each row execute function public.gk_stamp()', t);
    execute format('drop policy if exists "ver" on public.%I', t);
    execute format('drop policy if exists "criar" on public.%I', t);
    execute format('drop policy if exists "alterar" on public.%I', t);
    execute format('drop policy if exists "apagar" on public.%I', t);
    execute format('create policy "ver" on public.%I for select to authenticated using (pub or owner = auth.uid())', t);
    execute format('create policy "criar" on public.%I for insert to authenticated with check (true)', t);
    execute format('create policy "alterar" on public.%I for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid())', t);
    execute format('create policy "apagar" on public.%I for delete to authenticated using (owner = auth.uid())', t);
    -- tamanho máximo de cada registro (cerca de 100 KB)
    execute format('alter table public.%I drop constraint if exists gk_tamanho', t);
    execute format('alter table public.%I add constraint gk_tamanho check (octet_length(data::text) < 100000)', t);
    -- índices para as listas "meus dados" e "públicos mais recentes"
    execute format('create index if not exists %I on public.%I (owner)', t || '_owner_idx', t);
    execute format('create index if not exists %I on public.%I (pub, created_at desc)', t || '_pub_idx', t);
  end loop;
end $$;
