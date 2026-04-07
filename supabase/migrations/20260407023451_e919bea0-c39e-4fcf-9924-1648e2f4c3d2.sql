CREATE TABLE public.user_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_key text NOT NULL UNIQUE DEFAULT 'default',
  zernio_profile_id text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read user_settings" ON public.user_settings
  FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "Allow public insert user_settings" ON public.user_settings
  FOR INSERT TO anon, authenticated WITH CHECK (true);

CREATE POLICY "Allow public update user_settings" ON public.user_settings
  FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);