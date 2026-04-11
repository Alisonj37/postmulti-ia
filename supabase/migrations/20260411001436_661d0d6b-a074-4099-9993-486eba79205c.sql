
CREATE TABLE public.max_conversations (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_key TEXT NOT NULL DEFAULT 'default',
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.max_conversations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read max_conversations"
ON public.max_conversations FOR SELECT
TO anon, authenticated
USING (true);

CREATE POLICY "Allow public insert max_conversations"
ON public.max_conversations FOR INSERT
TO anon, authenticated
WITH CHECK (true);

CREATE POLICY "Allow public delete max_conversations"
ON public.max_conversations FOR DELETE
TO anon, authenticated
USING (true);

CREATE INDEX idx_max_conversations_user_key ON public.max_conversations(user_key);
CREATE INDEX idx_max_conversations_created_at ON public.max_conversations(created_at);
