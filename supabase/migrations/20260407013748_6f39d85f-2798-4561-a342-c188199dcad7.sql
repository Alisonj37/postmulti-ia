CREATE TABLE public.automations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  type text NOT NULL,
  config jsonb DEFAULT '{}'::jsonb,
  is_active boolean DEFAULT false,
  runs integer DEFAULT 0,
  last_run timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE public.automations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read automations"
  ON public.automations FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Allow public insert automations"
  ON public.automations FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

CREATE POLICY "Allow public update automations"
  ON public.automations FOR UPDATE
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

INSERT INTO public.automations (name, description, type, is_active, runs, last_run) VALUES
  ('Auto-repost Instagram → X', 'Replica posts do Instagram automaticamente no X', 'repost', true, 142, now() - interval '2 hours'),
  ('Relatório Semanal', 'Envia relatório de métricas por email toda segunda', 'report', true, 24, now() - interval '2 days'),
  ('Resposta Automática DM', 'Responde DMs com IA no Instagram e Facebook', 'auto-reply', false, 89, now() - interval '5 days'),
  ('Gerador de Hashtags', 'Sugere hashtags baseado no conteúdo do post', 'hashtags', true, 312, now() - interval '1 hour'),
  ('Backup de Posts', 'Exporta todos os posts publicados para Google Drive', 'backup', false, 8, now() - interval '30 days');