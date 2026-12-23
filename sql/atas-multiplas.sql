-- Atas GT3: múltiplas escolhas em tipo, quem trouxe, contratante e responsável.
-- Só acrescenta colunas. As antigas continuam preenchidas (com a 1ª escolha) pelo gatilho,
-- então a versão publicada do sistema segue funcionando. Pode rodar mais de uma vez.
begin;

alter table public.ata_registros
  add column if not exists tipos            text[] not null default '{}'
    check (tipos <@ array['Informe','Caso','Decisão','Ação']),
  add column if not exists quem_trouxe_ids  uuid[] not null default '{}',
  add column if not exists contratante_ids  text[] not null default '{}',
  add column if not exists responsavel_ids  uuid[] not null default '{}';

-- Preenche as listas do que já existe (sem carimbar "editado" nem barrar atas validadas)
alter table public.ata_registros disable trigger ata_registros_trava;
update public.ata_registros set
  tipos           = array[tipo],
  quem_trouxe_ids = case when quem_trouxe_id is null then '{}' else array[quem_trouxe_id] end,
  contratante_ids = case when contratante_id is null then '{}' else array[contratante_id] end,
  responsavel_ids = case when responsavel_id is null then '{}' else array[responsavel_id] end
where tipos = '{}';
alter table public.ata_registros enable trigger ata_registros_trava;

-- Mantém as colunas antigas e as listas em acordo, venha a gravação de onde vier.
-- O nome garante que roda antes de ata_registros_trava (ordem alfabética).
create or replace function public.ata_registros_multi() returns trigger
language plpgsql set search_path = public as $$
begin
  -- ajustes automáticos de chave estrangeira (ex.: usuário removido) passam
  if pg_trigger_depth() > 1 then return new; end if;

  if tg_op = 'INSERT' then
    if new.tipos = '{}' then new.tipos := array[new.tipo]; end if;
    if new.quem_trouxe_ids = '{}' and new.quem_trouxe_id is not null then new.quem_trouxe_ids := array[new.quem_trouxe_id]; end if;
    if new.contratante_ids = '{}' and new.contratante_id is not null then new.contratante_ids := array[new.contratante_id]; end if;
    if new.responsavel_ids = '{}' and new.responsavel_id is not null then new.responsavel_ids := array[new.responsavel_id]; end if;
  else
    -- versão antiga do sistema: mudou só a coluna simples
    if new.tipos = old.tipos and new.tipo <> old.tipo then new.tipos := array[new.tipo]; end if;
    if new.quem_trouxe_ids = old.quem_trouxe_ids and new.quem_trouxe_id is distinct from old.quem_trouxe_id then
      new.quem_trouxe_ids := array_remove(array[new.quem_trouxe_id], null);
    end if;
    if new.contratante_ids = old.contratante_ids and new.contratante_id is distinct from old.contratante_id then
      new.contratante_ids := array_remove(array[new.contratante_id], null);
    end if;
    if new.responsavel_ids = old.responsavel_ids and new.responsavel_id is distinct from old.responsavel_id then
      new.responsavel_ids := array_remove(array[new.responsavel_id], null);
    end if;
    if new.tipos = old.tipos and new.quem_trouxe_ids = old.quem_trouxe_ids
       and new.contratante_ids = old.contratante_ids and new.responsavel_ids = old.responsavel_ids then
      return new;
    end if;
  end if;

  -- "Ação" tem prioridade na coluna antiga, para a situação continuar aparecendo
  new.tipo := case when 'Ação' = any(new.tipos) then 'Ação' else coalesce(new.tipos[1], 'Informe') end;
  new.quem_trouxe_id := new.quem_trouxe_ids[1];
  new.contratante_id := new.contratante_ids[1];
  new.responsavel_id := new.responsavel_ids[1];
  return new;
end $$;

create or replace trigger ata_registros_multi
  before insert or update on public.ata_registros
  for each row execute function public.ata_registros_multi();

-- Ata validada: qualquer um dos responsáveis pode marcar a ação como concluída
alter policy ata_registros_update on public.ata_registros
  using (
    public.ata_meu_papel() in ('admin','gestor')
    or (public.ata_meu_papel() = 'colaborador' and public.ata_status(ata_id) = 'Rascunho')
    or (auth.uid() = any(responsavel_ids) and public.ata_status(ata_id) = 'Validada')
  )
  with check (
    public.ata_meu_papel() in ('admin','gestor')
    or (public.ata_meu_papel() = 'colaborador' and public.ata_status(ata_id) = 'Rascunho')
    or (auth.uid() = any(responsavel_ids) and public.ata_status(ata_id) = 'Validada')
  );

commit;
