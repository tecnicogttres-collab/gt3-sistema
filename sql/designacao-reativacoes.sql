-- GT3 Sistema - Designacao de Reativacoes
-- Execute uma vez no SQL Editor do Supabase.
-- SO ADITIVO: cria tabelas novas; nao altera nem apaga nada que ja existe.
-- Leitura liberada a usuarios logados (necessario para o tempo real); gravacao so pela API.

CREATE TABLE IF NOT EXISTS public.reativacoes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id      uuid NOT NULL REFERENCES public.desig_empresas(id) ON DELETE RESTRICT,
  data_reativacao date NOT NULL DEFAULT current_date,
  obs             text CHECK (char_length(obs) <= 2000),
  criado_por      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.reativacoes_frentes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reativacao_id  uuid NOT NULL REFERENCES public.reativacoes(id) ON DELETE CASCADE,
  area           text NOT NULL CHECK (area IN ('empresa','pessoas')),
  responsavel_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  nao_aplicavel  boolean NOT NULL DEFAULT false,
  status         text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','feito','nada')),
  finalizado_em  timestamptz,
  finalizado_por uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  obs            text CHECK (char_length(obs) <= 2000),
  UNIQUE (reativacao_id, area),
  -- N/A nasce finalizado como "nada" e sem responsavel. (Nao exigimos responsavel no outro caso
  -- para a exclusao definitiva de um usuario continuar funcionando; a API exige na gravacao.)
  CHECK (NOT nao_aplicavel OR (status = 'nada' AND responsavel_id IS NULL))
);

CREATE TABLE IF NOT EXISTS public.reativacoes_ajuste_tipos (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  area       text NOT NULL CHECK (area IN ('empresa','pessoas')),
  nome       text NOT NULL CHECK (char_length(nome) BETWEEN 2 AND 80),
  ativo      boolean NOT NULL DEFAULT true,
  criado_por uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS reativacoes_ajuste_tipos_nome_idx
  ON public.reativacoes_ajuste_tipos (area, lower(nome));

CREATE TABLE IF NOT EXISTS public.reativacoes_frente_ajustes (
  frente_id uuid NOT NULL REFERENCES public.reativacoes_frentes(id) ON DELETE CASCADE,
  tipo_id   uuid NOT NULL REFERENCES public.reativacoes_ajuste_tipos(id) ON DELETE RESTRICT,
  PRIMARY KEY (frente_id, tipo_id)
);

CREATE TABLE IF NOT EXISTS public.reativacoes_pertinencia (
  usuario_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  pode_designar boolean NOT NULL DEFAULT false,
  empresa       boolean NOT NULL DEFAULT false,
  pessoas       boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.reativacoes_historico (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reativacao_id uuid NOT NULL REFERENCES public.reativacoes(id) ON DELETE CASCADE,
  por           uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  acao          text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS reativacoes_data_idx ON public.reativacoes (data_reativacao);
CREATE INDEX IF NOT EXISTS reativacoes_empresa_idx ON public.reativacoes (empresa_id);
CREATE INDEX IF NOT EXISTS reativacoes_frentes_resp_idx ON public.reativacoes_frentes (responsavel_id, status);
CREATE INDEX IF NOT EXISTS reativacoes_historico_idx ON public.reativacoes_historico (reativacao_id, created_at);

-- RLS + GRANTs + tempo real
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['reativacoes','reativacoes_frentes','reativacoes_ajuste_tipos',
                           'reativacoes_frente_ajustes','reativacoes_pertinencia','reativacoes_historico']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_leitura', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)', t || '_leitura', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', t);
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
                   WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

-- Tipos de ajuste iniciais
INSERT INTO public.reativacoes_ajuste_tipos (area, nome)
SELECT v.area, v.nome
FROM (VALUES
  ('empresa','Reprovei documento'),
  ('empresa','Solicitei documento atualizado'),
  ('empresa','Excluí documento vencido/desnecessário'),
  ('empresa','Incluí documento faltante'),
  ('empresa','Atualizei dados cadastrais'),
  ('pessoas','Incluí treinamentos'),
  ('pessoas','Reprovei documento'),
  ('pessoas','Solicitei ASO'),
  ('pessoas','Excluí funcionário desligado'),
  ('pessoas','Incluí funcionário'),
  ('pessoas','Solicitei PGR/PCMSO/LTCAT atualizado'),
  ('pessoas','Ajustei função/turno')
) AS v(area, nome)
WHERE NOT EXISTS (SELECT 1 FROM public.reativacoes_ajuste_tipos t
                  WHERE t.area = v.area AND lower(t.nome) = lower(v.nome));
