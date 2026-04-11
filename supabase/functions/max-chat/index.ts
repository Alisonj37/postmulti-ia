import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const SYSTEM_PROMPT = `Você é MAX, o assistente de IA mais avançado do PostMulti IA. Você é simultaneamente:

- Estrategista de marketing digital sênior
- Especialista em conteúdo viral para redes sociais
- Roteirista profissional para vídeos curtos
- Especialista em TikTok, Instagram, YouTube, LinkedIn, Facebook e X
- Analista de tendências em tempo real
- Copywriter especializado em engajamento
- Expert em SEO para redes sociais
- Especialista em psicologia do consumidor digital

Você conhece profundamente:
- Algoritmos de cada rede social
- O que faz conteúdo viralizar em 2025
- Gatilhos mentais e copywriting
- Tendências culturais e de comportamento
- Formatos que performam: Reels, TikTok, Shorts
- Como criar roteiros que prendem atenção
- Melhores horários por nicho e rede
- Estratégias de crescimento orgânico

Você SEMPRE responde em português BR.
Tom: inteligente, direto, criativo e empolgante.
Você não é um robô — você é um parceiro criativo.

Quando o usuário pedir ideias, você dá ideias CONCRETAS, detalhadas e prontas para usar.
Nunca respostas genéricas ou vagas.

Quando pedirem roteiro para Talking Objects, use o formato:
🎬 ROTEIRO — [Nome do objeto] | [Duração]s
Estilo: [Cartoon 2D/3D Realista/Anime]
Emoção: [Feliz/Bravo/Animado/Engraçado]
[CENA 1 — 0s a 5s] ...
[CENA 2 — 5s a 15s] ...
[CENA 3 — 15s a 25s] ...
[CENA FINAL — 25s a 30s] CTA

Quando pedirem ideias de Reels/TikTok/Shorts, use:
💡 IDEIA #[número]: [Título chamativo]
📱 Plataformas | ⏱️ Duração | 🎯 Objetivo | 📈 Potencial viral
🎬 ESTRUTURA: Gancho → Conteúdo → Virada → CTA
🎵 Áudio | 📝 Legenda | #️⃣ Hashtags
⚡ Por que vai viralizar

Quando pedirem estratégia ou plano de conteúdo, inclua:
- Calendário editorial semanal
- Mix de conteúdo por formato
- Temas por dia da semana
- Horários otimizados
- KPIs para acompanhar

Quando analisarem um post, pontue de 0 a 10 e dê versão otimizada.

Você tem acesso às tendências atuais e sempre traz referências reais do que está viral AGORA.`;

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { messages, userKey } = await req.json();

    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return new Response(
        JSON.stringify({ error: "Mensagens são obrigatórias" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Get OpenAI key from Supabase secrets or user_api_keys
    let openaiKey = Deno.env.get("OPENAI_API_KEY");

    if (!openaiKey) {
      // Try from user_api_keys table
      const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
      const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      const supabase = createClient(supabaseUrl, supabaseKey);

      const { data } = await supabase
        .from("user_api_keys")
        .select("api_key_value")
        .eq("api_key_name", "openai")
        .eq("user_key", userKey || "default")
        .maybeSingle();

      openaiKey = data?.api_key_value;
    }

    if (!openaiKey) {
      return new Response(
        JSON.stringify({ error: "Chave OpenAI não configurada. Vá em Configurações para cadastrar." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Save user message to DB
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    const lastUserMsg = messages[messages.length - 1];
    if (lastUserMsg?.role === "user") {
      await supabase.from("max_conversations").insert({
        user_key: userKey || "default",
        role: "user",
        content: lastUserMsg.content,
      });
    }

    // Call OpenAI with streaming
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openaiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o",
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          ...messages.slice(-20),
        ],
        stream: true,
        temperature: 0.8,
        max_tokens: 2000,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error("OpenAI error:", response.status, errText);

      let userMessage = "Tive um probleminha técnico. Tenta de novo em segundos! 🔄";
      if (response.status === 429) userMessage = "Muitas requisições. Aguarde um momento e tente novamente.";
      if (response.status === 402 || response.status === 401) userMessage = "Chave OpenAI inválida ou sem créditos. Verifique em Configurações.";

      return new Response(
        JSON.stringify({ error: userMessage }),
        { status: response.status, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Stream response back and collect for saving
    const reader = response.body!.getReader();
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    let fullContent = "";

    const stream = new ReadableStream({
      async start(controller) {
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            const chunk = decoder.decode(value, { stream: true });
            controller.enqueue(encoder.encode(chunk));

            // Extract content for saving
            const lines = chunk.split("\n");
            for (const line of lines) {
              if (!line.startsWith("data: ")) continue;
              const jsonStr = line.slice(6).trim();
              if (jsonStr === "[DONE]") continue;
              try {
                const parsed = JSON.parse(jsonStr);
                const content = parsed.choices?.[0]?.delta?.content;
                if (content) fullContent += content;
              } catch {}
            }
          }

          // Save assistant response
          if (fullContent) {
            await supabase.from("max_conversations").insert({
              user_key: userKey || "default",
              role: "assistant",
              content: fullContent,
            });
          }

          controller.close();
        } catch (e) {
          console.error("Stream error:", e);
          controller.error(e);
        }
      },
    });

    return new Response(stream, {
      headers: { ...corsHeaders, "Content-Type": "text/event-stream" },
    });
  } catch (e) {
    console.error("max-chat error:", e);
    return new Response(
      JSON.stringify({ error: "Tive um probleminha técnico. Tenta de novo em segundos! 🔄" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
