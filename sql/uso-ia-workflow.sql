-- Uso de IA na análise de PGR/PCMSO (Workflow Programas)
-- Rode no SQL Editor do Supabase, um PASSO de cada vez, na ordem.
-- Nenhum passo altera ou apaga análises existentes.

-- ═══ PASSO 1: BACKUP ═══
-- Cópia num schema que a API não expõe. Os dois números do SELECT devem ser iguais.
create schema if not exists backup;
revoke all on schema backup from anon, authenticated;

create table if not exists backup.workflow_programas_analises_antes_uso_ia
  as table public.workflow_programas_analises;
alter table backup.workflow_programas_analises_antes_uso_ia enable row level security;

select (select count(*) from public.workflow_programas_analises) as original,
       (select count(*) from backup.workflow_programas_analises_antes_uso_ia) as copia;

-- ═══ PASSO 2: TABELA, GRANT E RLS ═══
begin;

create table if not exists public.workflow_programas_uso_ia (
  ciclo               uuid primary key,  -- uma análise (reanálise da mesma empresa gera outro ciclo)
  analise_id          uuid not null references public.workflow_programas_analises(id) on delete cascade,
  origem              text not null check (origem in ('claude', 'manual', 'nao_identificado')),
  colado_em           timestamptz,
  itens_alterados     integer check (itens_alterados >= 0),  -- null = não se sabe
  finalizado_por      uuid references auth.users(id) on delete set null,
  finalizado_por_nome text,
  finalizado_em       timestamptz,
  data_final          date not null,
  contratante_ids     text[] not null default '{}',
  retroativo          boolean not null default false
);

create index if not exists idx_wpui_analise on public.workflow_programas_uso_ia (analise_id);
create index if not exists idx_wpui_data on public.workflow_programas_uso_ia (data_final);

alter table public.workflow_programas_uso_ia enable row level security;

revoke all on public.workflow_programas_uso_ia from anon, authenticated;
grant select on public.workflow_programas_uso_ia to authenticated;
grant all on public.workflow_programas_uso_ia to service_role;

-- Gravação só pelo servidor (service_role ignora RLS). Não há política de escrita.
drop policy if exists uso_ia_leitura_gestao on public.workflow_programas_uso_ia;
create policy uso_ia_leitura_gestao on public.workflow_programas_uso_ia
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.papel in ('admin', 'gestor')));

commit;

-- ═══ PASSO 3: PRÉVIA DO RETROATIVO (só leitura) ═══
-- Critério "claude": a análise tem dados.retornoClaude (retorno colado) ou alguma resposta
-- com a marca "claude". Sem isso: "nao_identificado". Nunca "manual".
-- Só entram as finalizadas; rascunhos são classificados quando forem finalizados.
select case when a.dados ? 'retornoClaude'
              or jsonb_path_exists(a.dados, '$.respostas.*.claude')
            then 'claude' else 'nao_identificado' end as origem,
       count(*) as analises
from public.workflow_programas_analises a
where a.finalizada
group by 1;

-- ═══ PASSO 4: GRAVA O RETROATIVO (só depois de conferir a prévia) ═══
-- Pode ser rodado de novo (ex.: logo após o deploy): não duplica nem sobrescreve.
insert into public.workflow_programas_uso_ia
  (ciclo, analise_id, origem, colado_em, data_final, contratante_ids, retroativo)
select
  a.id,
  a.id,
  case when a.dados ? 'retornoClaude' or jsonb_path_exists(a.dados, '$.respostas.*.claude')
       then 'claude' else 'nao_identificado' end,
  nullif(a.dados->'retornoClaude'->>'importadoEm', '')::timestamptz,
  coalesce(a.data_final, a.updated_at::date),
  case
    when jsonb_typeof(a.dados->'contratanteIds') = 'array'
      then array(select jsonb_array_elements_text(a.dados->'contratanteIds'))
    when a.dados->>'contratanteId' <> '' then array[a.dados->>'contratanteId']
    else '{}'::text[]
  end,
  true
from public.workflow_programas_analises a
where a.finalizada
  and not exists (select 1 from public.workflow_programas_uso_ia u where u.analise_id = a.id)
on conflict (ciclo) do nothing;

select origem, count(*) from public.workflow_programas_uso_ia group by 1;
