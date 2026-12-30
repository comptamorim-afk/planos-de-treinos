-- Cole este arquivo inteiro em Supabase > SQL Editor > Run.
-- Pode rodar de novo a qualquer momento (ao atualizar o site, por exemplo): não apaga dados.
-- Cria as tabelas de exercícios, treinos, atletas e perfis, com regras de acesso:
--  * qualquer pessoa logada vê o que estiver marcado como público (pub = true);
--  * só o dono cria, altera e apaga os próprios dados;
--  * a lista de atletas (keepers) é sempre privada;
--  * o nome do autor vem do perfil e não pode ser trocado para se passar por outra pessoa;
--  * cada nome de usuário é único;
--  * cada registro tem tamanho máximo, para ninguém encher o banco de lixo.

create table if not exists public.drills  (id uuid primary key default gen_random_uuid(), owner uuid not null, owner_name text not null default '', data jsonb not null, pub boolean not null default true,  created_at timestamptz not null default now());
create table if not exists public.plans   (id uuid primary key default gen_random_uuid(), owner uuid not null, owner_name text not null default '', data jsonb not null, pub boolean not null default true,  created_at timestamptz not null default now());
create table if not exists public.keepers (id uuid primary key default gen_random_uuid(), owner uuid not null, owner_name text not null default '', data jsonb not null, pub boolean not null default false, created_at timestamptz not null default now());

-- ===== PERFIS: nome de usuário (fixo e único) e foto de cada pessoa =====
create table if not exists public.perfis (
  owner uuid primary key references auth.users(id) on delete cascade,
  nome text not null,
  avatar text,
  created_at timestamptz not null default now()
);
create unique index if not exists perfis_nome_uni on public.perfis (lower(nome));
alter table public.perfis drop constraint if exists gk_foto;
alter table public.perfis add constraint gk_foto check (avatar is null or (avatar ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$' and octet_length(avatar) < 60000));

-- Descobre o nome de usuário de uma conta. Contas antigas entram com usuario@goleiros.app (o nome é a parte antes do @);
-- contas com e-mail real usam o "username" informado no cadastro, ou um nome gerado se ele for inválido.
-- O e-mail real nunca vira nome público.
create or replace function public.gk_nome_de(uid uuid) returns text language plpgsql stable security definer set search_path = public as $$
declare
  v_mail text; v_meta text; v_local text;
begin
  select email, left(coalesce(raw_user_meta_data ->> 'username', ''), 40) into v_mail, v_meta from auth.users where id = uid;
  v_local := left(split_part(coalesce(v_mail, ''), '@', 1), 20);
  if lower(coalesce(v_mail, '')) like '%@goleiros.app' then
    -- mantém as maiúsculas/minúsculas que a pessoa digitou, quando bate com o e-mail interno
    if lower(v_meta) = lower(v_local) and v_meta ~ '^[A-Za-z0-9_]{1,20}$' then return v_meta; end if;
    return v_local;
  end if;
  if v_meta ~ '^[A-Za-z0-9_]{3,20}$' then return v_meta; end if;
  return 'treinador' || substr(md5(uid::text), 1, 5);
end $$;

create or replace function public.gk_perfil_stamp() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.nome := public.gk_nome_de(new.owner);
  else
    new.owner := old.owner;
    new.nome := old.nome;
  end if;
  return new;
end $$;
drop trigger if exists gk_perfil_stamp on public.perfis;
create trigger gk_perfil_stamp before insert or update on public.perfis for each row execute function public.gk_perfil_stamp();

alter table public.perfis enable row level security;
drop policy if exists "ver proprio" on public.perfis;
drop policy if exists "criar proprio" on public.perfis;
drop policy if exists "alterar proprio" on public.perfis;
create policy "ver proprio" on public.perfis for select to authenticated using (owner = auth.uid());
create policy "criar proprio" on public.perfis for insert to authenticated with check (owner = auth.uid());
create policy "alterar proprio" on public.perfis for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
revoke all on public.perfis from anon;

-- Toda conta nova ganha um perfil na hora do cadastro. Se o nome já estiver em uso, o cadastro é recusado.
create or replace function public.gk_novo_usuario() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfis (owner) values (new.id);
  return new;
end $$;
drop trigger if exists gk_novo_usuario on auth.users;
create trigger gk_novo_usuario after insert on auth.users for each row execute function public.gk_novo_usuario();

-- Contas que já existiam também ganham perfil.
insert into public.perfis (owner) select u.id from auth.users u where not exists (select 1 from public.perfis p where p.owner = u.id) on conflict do nothing;

-- Pergunta usada na tela de cadastro: este nome de usuário está livre?
create or replace function public.gk_nome_livre(n text) returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.perfis where lower(nome) = lower(n))
     and not exists (select 1 from auth.users where lower(email) = lower(n) || '@goleiros.app')
$$;
revoke all on function public.gk_nome_livre(text) from public;
grant execute on function public.gk_nome_livre(text) to anon, authenticated;

-- ===== TREINOS, EXERCÍCIOS E ATLETAS =====
-- Dono e nome do autor vêm sempre do servidor, nunca do navegador.
create or replace function public.gk_stamp() returns trigger language plpgsql security definer set search_path = public as $$
declare
  meta text := left(coalesce(auth.jwt() -> 'user_metadata' ->> 'username', ''), 20);
  mail text := left(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1), 20);
  perfil text;
begin
  if tg_op = 'INSERT' then
    new.owner := auth.uid();
    select nome into perfil from public.perfis where owner = auth.uid();
    new.owner_name := coalesce(perfil, case when mail = '' then meta when lower(meta) = lower(mail) then meta else mail end);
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
