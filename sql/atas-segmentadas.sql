-- ============================================================================
-- Atas GT3 segmentadas: categorias, tópicos fixos e registros
-- Só cria coisas novas. Não altera, converte nem apaga nenhuma ata existente.
-- Sem DROP, DELETE, TRUNCATE nem UPDATE de dados. Pode rodar mais de uma vez.
-- ============================================================================

begin;

create table if not exists public.ata_categorias (
  id        uuid primary key default gen_random_uuid(),
  nome      text not null check (btrim(nome) <> ''),
  ordem     int  not null default 0,
  ativo     boolean not null default true,
  criado_em timestamptz not null default now()
);
create unique index if not exists ata_categorias_nome_uq on public.ata_categorias (lower(btrim(nome)));

create table if not exists public.ata_topicos_fixos (
  id           uuid primary key default gen_random_uuid(),
  nome         text not null check (btrim(nome) <> ''),
  categoria_id uuid not null references public.ata_categorias(id),
  ordem        int  not null default 0,
  ativo        boolean not null default true,
  criado_em    timestamptz not null default now()
);
create unique index if not exists ata_topicos_fixos_nome_uq on public.ata_topicos_fixos (lower(btrim(nome)));

create table if not exists public.ata_registros (
  id              uuid primary key default gen_random_uuid(),
  ata_id          uuid not null references public.atas(id) on delete cascade,
  categoria_id    uuid not null references public.ata_categorias(id),
  topico_fixo_id  uuid references public.ata_topicos_fixos(id),
  nome_fixo       text,
  autor_id        uuid default auth.uid() references public.profiles(id) on delete set null,
  quem_trouxe_id  uuid references public.profiles(id) on delete set null,
  tipo            text not null default 'Informe' check (tipo in ('Informe','Caso','Decisão','Ação')),
  contratante_id  text references public.contratantes(id) on delete set null,
  texto           text not null check (btrim(texto) <> ''),
  sem_novidade    boolean not null default false,
  responsavel_id  uuid references public.profiles(id) on delete set null,
  prazo           date,
  destino         text check (destino in ('Resolvemos','Influenciamos','Convivemos')),
  concluida       boolean not null default false,
  -- ação levada para outra ata por "Nova a partir desta" (evita contar em dobro)
  origem_id       uuid references public.ata_registros(id) on delete set null,
  criado_em       timestamptz not null default now()
);
create index if not exists ata_registros_ata_idx         on public.ata_registros (ata_id);
create index if not exists ata_registros_categoria_idx   on public.ata_registros (categoria_id);
create index if not exists ata_registros_contratante_idx on public.ata_registros (contratante_id);
create index if not exists ata_registros_origem_idx      on public.ata_registros (origem_id);
create unique index if not exists ata_registros_sem_novidade_uq
  on public.ata_registros (ata_id, topico_fixo_id) where sem_novidade;

-- ── Funções de apoio ─────────────────────────────────────────────────────────
create or replace function public.ata_meu_papel() returns text
language sql stable security definer set search_path = public as
$$ select papel from public.profiles where id = auth.uid() $$;

create or replace function public.ata_status(p_ata uuid) returns text
language sql stable security definer set search_path = public as
$$ select status from public.atas where id = p_ata $$;

-- Ata Validada: não entra, não sai e não muda registro; só marcar ação concluída.
-- Vale inclusive para a chave de serviço (que ignora o RLS).
create or replace function public.ata_registros_trava() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- ajustes automáticos de chave estrangeira (ex.: usuário removido) passam
  if pg_trigger_depth() > 1 then return coalesce(new, old); end if;

  if tg_op = 'UPDATE' then
    if public.ata_status(old.ata_id) = 'Validada'
       and (to_jsonb(new) - 'concluida') <> (to_jsonb(old) - 'concluida') then
      raise exception 'Ata validada: só é possível marcar a ação como concluída';
    end if;
    if new.ata_id <> old.ata_id and public.ata_status(new.ata_id) = 'Validada' then
      raise exception 'Ata validada não aceita registros novos';
    end if;
    return new;
  end if;

  if public.ata_status(coalesce(new.ata_id, old.ata_id)) = 'Validada' then
    raise exception 'Ata validada não aceita incluir nem excluir registros';
  end if;
  return coalesce(new, old);
end $$;

create or replace trigger ata_registros_trava
  before insert or update or delete on public.ata_registros
  for each row execute function public.ata_registros_trava();

-- ── GRANTs ───────────────────────────────────────────────────────────────────
revoke all on public.ata_categorias, public.ata_topicos_fixos, public.ata_registros from anon, authenticated;
grant select, insert, update         on public.ata_categorias    to authenticated;
grant select, insert, update         on public.ata_topicos_fixos to authenticated;
grant select, insert, update, delete on public.ata_registros     to authenticated;
grant all on public.ata_categorias, public.ata_topicos_fixos, public.ata_registros to service_role;

-- ── RLS ──────────────────────────────────────────────────────────────────────
alter table public.ata_categorias    enable row level security;
alter table public.ata_topicos_fixos enable row level security;
alter table public.ata_registros     enable row level security;

-- categorias e tópicos fixos: todos leem; gestor/admin cadastram (sem DELETE: só desativa)
do $p$ begin
if not exists (select 1 from pg_policies where schemaname='public' and tablename='ata_categorias' and policyname='ata_categorias_select') then
create policy ata_categorias_select on public.ata_categorias for select to authenticated using (true);
end if;
end $p$;
do $p$ begin
if not exists (select 1 from pg_policies where schemaname='public' and tablename='ata_categorias' and policyname='ata_categorias_insert') then
create policy ata_categorias_insert on public.ata_categorias for insert to authenticated
  with check (public.ata_meu_papel() in ('admin','gestor'));
end if;
end $p$;
do $p$ begin
if not exists (select 1 from pg_policies where schemaname='public' and tablename='ata_categorias' and policyname='ata_categorias_update') then
create policy ata_categorias_update on public.ata_categorias for update to authenticated
  using (public.ata_meu_papel() in ('admin','gestor'))
  with check (public.ata_meu_papel() in ('admin','gestor'));
end if;
end $p$;

do $p$ begin
if not exists (select 1 from pg_policies where schemaname='public' and tablename='ata_topicos_fixos' and policyname='ata_topicos_fixos_select') then
create policy ata_topicos_fixos_select on public.ata_topicos_fixos for select to authenticated using (true);
end if;
end $p$;
do $p$ begin
if not exists (select 1 from pg_policies where schemaname='public' and tablename='ata_topicos_fixos' and policyname='ata_topicos_fixos_insert') then
create policy ata_topicos_fixos_insert on public.ata_topicos_fixos for insert to authenticated
  with check (public.ata_meu_papel() in ('admin','gestor'));
end if;
end $p$;
do $p$ begin
if not exists (select 1 from pg_policies where schemaname='public' and tablename='ata_topicos_fixos' and policyname='ata_topicos_fixos_update') then
create policy ata_topicos_fixos_update on public.ata_topicos_fixos for update to authenticated
  using (public.ata_meu_papel() in ('admin','gestor'))
  with check (public.ata_meu_papel() in ('admin','gestor'));
end if;
end $p$;

-- registros
do $p$ begin
if not exists (select 1 from pg_policies where schemaname='public' and tablename='ata_registros' and policyname='ata_registros_select') then
create policy ata_registros_select on public.ata_registros for select to authenticated using (
  public.ata_meu_papel() in ('admin','gestor')
  or public.ata_status(ata_id) = 'Validada'
  or (public.ata_meu_papel() = 'colaborador' and public.ata_status(ata_id) = 'Rascunho')
);
end if;
end $p$;

do $p$ begin
if not exists (select 1 from pg_policies where schemaname='public' and tablename='ata_registros' and policyname='ata_registros_insert') then
create policy ata_registros_insert on public.ata_registros for insert to authenticated with check (
  autor_id = auth.uid() and (
    public.ata_meu_papel() in ('admin','gestor')
    or (public.ata_meu_papel() = 'colaborador' and public.ata_status(ata_id) = 'Rascunho')
  )
);
end if;
end $p$;

do $p$ begin
if not exists (select 1 from pg_policies where schemaname='public' and tablename='ata_registros' and policyname='ata_registros_update') then
create policy ata_registros_update on public.ata_registros for update to authenticated
  using (
    public.ata_meu_papel() in ('admin','gestor')
    or (public.ata_meu_papel() = 'colaborador' and autor_id = auth.uid() and public.ata_status(ata_id) = 'Rascunho')
    or (responsavel_id = auth.uid() and public.ata_status(ata_id) = 'Validada')  -- só "concluída" (trava acima)
  )
  with check (
    public.ata_meu_papel() in ('admin','gestor')
    or (public.ata_meu_papel() = 'colaborador' and autor_id = auth.uid() and public.ata_status(ata_id) = 'Rascunho')
    or (responsavel_id = auth.uid() and public.ata_status(ata_id) = 'Validada')
  );
end if;
end $p$;

do $p$ begin
if not exists (select 1 from pg_policies where schemaname='public' and tablename='ata_registros' and policyname='ata_registros_delete') then
create policy ata_registros_delete on public.ata_registros for delete to authenticated using (
  public.ata_meu_papel() in ('admin','gestor')
  or (public.ata_meu_papel() = 'colaborador' and autor_id = auth.uid() and public.ata_status(ata_id) = 'Rascunho')
);
end if;
end $p$;

-- ── Carga inicial ────────────────────────────────────────────────────────────
insert into public.ata_categorias (nome, ordem) values
  ('Reconhecimento',1), ('Rotina do Portal',2), ('Contratantes',3), ('Pessoas',4),
  ('Procedimento',5), ('Sistema Insoft',6), ('Sistema GT3',7), ('Legislação',8),
  ('Novidades',9), ('Departamento Pessoal',10)
on conflict do nothing;

insert into public.ata_topicos_fixos (nome, categoria_id, ordem)
select v.nome, c.id, v.ordem
from (values
  ('Revisão do dia anterior','Rotina do Portal',1),
  ('Itens parados no dashboard','Rotina do Portal',2),
  ('Reconhecimentos','Reconhecimento',3),
  ('Chamados Insoft em aberto','Sistema Insoft',4),
  ('Novidades','Novidades',5),
  ('Departamento Pessoal','Departamento Pessoal',6)
) as v(nome, categoria, ordem)
join public.ata_categorias c on c.nome = v.categoria
on conflict do nothing;

commit;
