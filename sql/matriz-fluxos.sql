-- GT3 Sistema - Matriz de Fluxos (guia de decisao para o avaliador)
-- Rodar UMA vez no SQL Editor do Supabase. Depois, no sistema, entrar como admin em
-- Matriz de Fluxos > Importar dados iniciais.
-- Hierarquia: Area > Grupo (opcional) > Fluxo > Passos (arvore binaria).

CREATE TABLE IF NOT EXISTS public.fluxo_areas (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome       text NOT NULL,
  ordem      int  NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fluxo_grupos (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  area_id    uuid NOT NULL REFERENCES public.fluxo_areas(id) ON DELETE CASCADE,
  nome       text NOT NULL,
  ordem      int  NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fluxos (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  area_id               uuid NOT NULL REFERENCES public.fluxo_areas(id) ON DELETE CASCADE,
  grupo_id              uuid REFERENCES public.fluxo_grupos(id) ON DELETE SET NULL,
  titulo                text NOT NULL,
  descricao             text NOT NULL DEFAULT '',
  documentos_aplicaveis text[] NOT NULL DEFAULT '{}',   -- vazio = vale para todos
  ordem                 int  NOT NULL DEFAULT 0,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  updated_by            uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.fluxo_passos (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fluxo_id  uuid NOT NULL REFERENCES public.fluxos(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES public.fluxo_passos(id) ON DELETE CASCADE,
  ramo      text NOT NULL DEFAULT 'raiz' CHECK (ramo IN ('raiz','sim','nao','prox')),
  tipo      text NOT NULL CHECK (tipo IN ('pergunta','acao')),
  tom       text NOT NULL DEFAULT 'neutro' CHECK (tom IN ('neutro','prazo','liberar','reprovar','encaminhar')),
  texto     text NOT NULL DEFAULT '',
  detalhe   text NOT NULL DEFAULT ''
);

-- um unico passo raiz por fluxo e um unico filho por (pai, ramo)
CREATE UNIQUE INDEX IF NOT EXISTS fluxo_passos_raiz_uk ON public.fluxo_passos (fluxo_id) WHERE parent_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS fluxo_passos_ramo_uk ON public.fluxo_passos (parent_id, ramo) WHERE parent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS fluxos_area_idx  ON public.fluxos (area_id, grupo_id, ordem);
CREATE INDEX IF NOT EXISTS fluxo_grupos_area_idx ON public.fluxo_grupos (area_id, ordem);

-- Quem pode editar: um so lugar para mudar a regra.
CREATE OR REPLACE FUNCTION public.matriz_fluxos_pode_editar()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND papel IN ('admin','gestor'));
$$;
REVOKE ALL ON FUNCTION public.matriz_fluxos_pode_editar() FROM public;
GRANT EXECUTE ON FUNCTION public.matriz_fluxos_pode_editar() TO authenticated, service_role;

-- RLS + GRANTs + tempo real
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['fluxo_areas','fluxo_grupos','fluxos','fluxo_passos']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_leitura', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)', t || '_leitura', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_escrita', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.matriz_fluxos_pode_editar()) WITH CHECK (public.matriz_fluxos_pode_editar())', t || '_escrita', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', t);
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
                   WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

-- Troca todos os passos de um fluxo de uma vez (transacao unica: nunca fica pela metade).
CREATE OR REPLACE FUNCTION public.matriz_fluxos_salvar_passos(p_fluxo uuid, p_passos jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  DELETE FROM public.fluxo_passos WHERE fluxo_id = p_fluxo;
  INSERT INTO public.fluxo_passos (id, fluxo_id, parent_id, ramo, tipo, tom, texto, detalhe)
  SELECT id, p_fluxo, parent_id, ramo, tipo, tom, texto, detalhe
  FROM jsonb_to_recordset(p_passos) AS x(id uuid, parent_id uuid, ramo text, tipo text, tom text, texto text, detalhe text);
END $$;
REVOKE ALL ON FUNCTION public.matriz_fluxos_salvar_passos(uuid, jsonb) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.matriz_fluxos_salvar_passos(uuid, jsonb) TO service_role;
