
CREATE TABLE public.user_api_keys (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_key TEXT NOT NULL DEFAULT 'default',
  api_key_name TEXT NOT NULL,
  api_key_value TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  UNIQUE(user_key, api_key_name)
);

ALTER TABLE public.user_api_keys ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read user_api_keys" ON public.user_api_keys
  FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "Allow public insert user_api_keys" ON public.user_api_keys
  FOR INSERT TO anon, authenticated WITH CHECK (true);

CREATE POLICY "Allow public update user_api_keys" ON public.user_api_keys
  FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Allow public delete user_api_keys" ON public.user_api_keys
  FOR DELETE TO anon, authenticated USING (true);
