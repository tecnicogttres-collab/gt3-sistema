-- Lembretes: quantos dias antes da data o lembrete passa a aparecer no Dashboard.
-- 0 = só no dia; N = N dias antes. NULL = lembretes antigos (comportamento anterior: 3 dias).
alter table public.lembretes add column if not exists dias_aviso integer;
alter table public.lembretes drop constraint if exists lembretes_dias_aviso_check;
alter table public.lembretes add constraint lembretes_dias_aviso_check check (dias_aviso is null or dias_aviso >= 0);
