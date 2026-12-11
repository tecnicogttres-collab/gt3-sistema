-- GT3 Sistema - Designacao de Reativacoes: empresa alterou atividade?
-- Execute uma vez no SQL Editor do Supabase.
-- SO ADITIVO: cria uma coluna; nao altera nem apaga nada que ja existe.
-- NULL = reativacao criada antes do campo (fica fora do percentual).

ALTER TABLE public.reativacoes ADD COLUMN IF NOT EXISTS alterou_atividade boolean;

NOTIFY pgrst, 'reload schema';
