-- Cole este arquivo inteiro em Supabase > SQL Editor > Run.
-- Cria as tabelas de exercícios, treinos e goleiros, com regras de acesso:
--  * qualquer pessoa logada vê o que estiver marcado como público (pub = true);
--  * só o dono cria, altera e apaga os próprios dados;
--  * a lista de atletas (keepers) é sempre privada.

create table if not exists public.drills  (id uuid primary key default gen_random_uuid(), owner uuid not null, owner_name text not null default '', data jsonb not null, pub boolean not null default true,  created_at timestamptz not null default now());
create table if not exists public.plans   (id uuid primary key default gen_random_uuid(), owner uuid not null, owner_name text not null default '', data jsonb not null, pub boolean not null default true,  created_at timestamptz not null default now());
create table if not exists public.keepers (id uuid primary key default gen_random_uuid(), owner uuid not null, owner_name text not null default '', data jsonb not null, pub boolean not null default false, created_at timestamptz not null default now());

-- Dono e nome do autor vêm sempre do login, nunca do navegador.
create or replace function public.gk_stamp() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.owner := auth.uid();
    new.owner_name := coalesce(auth.jwt() -> 'user_metadata' ->> 'username', '');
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
    execute format('create policy "alterar" on public.%I for update to authenticated using (owner = auth.uid())', t);
    execute format('create policy "apagar" on public.%I for delete to authenticated using (owner = auth.uid())', t);
  end loop;
end $$;
