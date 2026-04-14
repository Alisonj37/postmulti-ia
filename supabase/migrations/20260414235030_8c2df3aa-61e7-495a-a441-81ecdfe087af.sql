CREATE TABLE public.analytics_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cache_key text NOT NULL UNIQUE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  cached_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.analytics_cache ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read analytics_cache" ON public.analytics_cache FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Allow public insert analytics_cache" ON public.analytics_cache FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "Allow public update analytics_cache" ON public.analytics_cache FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Allow public delete analytics_cache" ON public.analytics_cache FOR DELETE TO anon, authenticated USING (true);