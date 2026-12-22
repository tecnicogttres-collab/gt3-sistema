-- Atas GT3: ajustes 2 (frequência, edição do colaborador e quem editou)
-- Só acrescenta colunas e muda regras de acesso/trava. Não apaga nem altera atas ou registros.
begin;

-- 1) tópico fixo "a cada N atas" (1 = em toda ata)
alter table public.ata_topicos_fixos
  add column if not exists a_cada int not null default 1 check (a_cada between 1 and 52);

-- 2) quem alterou o registro por último
alter table public.ata_registros
  add column if not exists editado_por uuid references public.profiles(id) on delete set null,
  add column if not exists editado_em  timestamptz;

-- 3) colaborador edita qualquer registro de ata em Rascunho (excluir continua só o próprio)
alter policy ata_registros_update on public.ata_registros
  using (
    public.ata_meu_papel() in ('admin','gestor')
    or (public.ata_meu_papel() = 'colaborador' and public.ata_status(ata_id) = 'Rascunho')
    or (responsavel_id = auth.uid() and public.ata_status(ata_id) = 'Validada')
  )
  with check (
    public.ata_meu_papel() in ('admin','gestor')
    or (public.ata_meu_papel() = 'colaborador' and public.ata_status(ata_id) = 'Rascunho')
    or (responsavel_id = auth.uid() and public.ata_status(ata_id) = 'Validada')
  );

-- 4) "Nova a partir desta" mantém o autor original da ação copiada (só gestor/admin copiam)
create or replace function public.ata_autor_de(p_registro uuid) returns uuid
language sql stable security definer set search_path = public as
$$ select autor_id from public.ata_registros where id = p_registro $$;

alter policy ata_registros_insert on public.ata_registros with check (
  (public.ata_meu_papel() in ('admin','gestor')
    and (autor_id = auth.uid() or (origem_id is not null and autor_id = public.ata_autor_de(origem_id))))
  or (public.ata_meu_papel() = 'colaborador' and autor_id = auth.uid() and public.ata_status(ata_id) = 'Rascunho')
);

-- 5) trava da ata validada + autor não muda + carimbo de quem editou
create or replace function public.ata_registros_trava() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() > 1 then return coalesce(new, old); end if;

  if tg_op = 'UPDATE' then
    new.autor_id := old.autor_id;
    new.editado_por := old.editado_por;
    new.editado_em := old.editado_em;
    if public.ata_status(old.ata_id) = 'Validada'
       and (to_jsonb(new) - 'concluida') <> (to_jsonb(old) - 'concluida') then
      raise exception 'Ata validada: só é possível marcar a ação como concluída';
    end if;
    if new.ata_id <> old.ata_id and public.ata_status(new.ata_id) = 'Validada' then
      raise exception 'Ata validada não aceita registros novos';
    end if;
    -- marcar/desmarcar "concluída" não conta como edição do texto
    if (to_jsonb(new) - 'concluida') <> (to_jsonb(old) - 'concluida') then
      new.editado_por := auth.uid();
      new.editado_em := now();
    end if;
    return new;
  end if;

  if public.ata_status(coalesce(new.ata_id, old.ata_id)) = 'Validada' then
    raise exception 'Ata validada não aceita incluir nem excluir registros';
  end if;
  if tg_op = 'INSERT' then
    new.editado_por := null;
    new.editado_em := null;
  end if;
  return coalesce(new, old);
end $$;

commit;
