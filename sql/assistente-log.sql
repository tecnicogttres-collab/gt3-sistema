-- GT3 Sistema - Assistente GT3 (bot de regras): log das perguntas
-- Execute uma vez no SQL Editor do Supabase.
-- SÓ ADITIVO: cria uma tabela nova; não altera nem apaga nada que já existe.
-- Guarda a pergunta, a rota e as correções de digitação — nunca os dados da resposta.

CREATE TABLE IF NOT EXISTS public.assistente_log (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  pergunta     text NOT NULL CHECK (char_length(pergunta) <= 500),
  normalizada  text,
  rota         text,                                  -- null = não entendida; 'sem_acesso' = recusada por perfil; 'busca' = respondida por busca
  entendeu     boolean NOT NULL DEFAULT true,
  via_busca    boolean NOT NULL DEFAULT false,
  correcoes    jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS assistente_log_created_idx ON public.assistente_log (created_at DESC);

ALTER TABLE public.assistente_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "assistente_log_insert_proprio" ON public.assistente_log;
DROP POLICY IF EXISTS "assistente_log_select_admin" ON public.assistente_log;

-- cada um só grava o próprio registro
CREATE POLICY "assistente_log_insert_proprio" ON public.assistente_log
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

-- só o admin lê (página Assistente)
CREATE POLICY "assistente_log_select_admin" ON public.assistente_log
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND papel = 'admin'));

GRANT INSERT, SELECT ON public.assistente_log TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.assistente_log TO service_role;
