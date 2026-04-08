import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const IG_GRAPH = "https://graph.instagram.com/v21.0";
const ZERNIO_BASE = "https://zernio.com/api/v1";

interface CarouselRequest {
  account_id: string;
  image_urls: string[];
  caption?: string;
  // Legacy fields (still accepted for backwards compat)
  ig_user_id?: string;
  access_token?: string;
}

interface InstagramCredentials {
  access_token: string;
  ig_user_id: string;
}

async function getInstagramCredentialsFromZernio(accountId: string): Promise<InstagramCredentials> {
  const zernioApiKey = Deno.env.get("ZERNIO_API_KEY");
  if (!zernioApiKey) {
    throw new Error("ZERNIO_API_KEY não configurada no servidor. Entre em contato com o suporte.");
  }

  // Try fetching the specific account details from Zernio
  const res = await fetch(`${ZERNIO_BASE}/accounts/${accountId}`, {
    headers: { Authorization: `Bearer ${zernioApiKey}` },
  });

  if (!res.ok) {
    // Fallback: list all accounts and find by ID
    const listRes = await fetch(`${ZERNIO_BASE}/accounts`, {
      headers: { Authorization: `Bearer ${zernioApiKey}` },
    });
    if (!listRes.ok) {
      throw new Error(`Falha ao buscar contas conectadas (${listRes.status}). Verifique sua conexão.`);
    }
    const listData = await listRes.json();
    const accounts = listData.accounts || listData.data || (Array.isArray(listData) ? listData : []);
    const account = accounts.find((a: any) => a._id === accountId || a.id === accountId);
    if (!account) {
      throw new Error(
        `Conta do Instagram (${accountId}) não encontrada nas contas conectadas. Reconecte a conta na página Contas Conectadas.`
      );
    }
    return extractCredentials(account);
  }

  const account = await res.json();
  return extractCredentials(account);
}

function extractCredentials(account: any): InstagramCredentials {
  // Zernio stores tokens in various possible fields
  const access_token = account.access_token || account.accessToken || account.token || account.credentials?.access_token;
  const ig_user_id = account.instagram_user_id || account.ig_user_id || account.social_id || account.platformUserId || account._id;

  if (!access_token) {
    console.error("Account data keys:", Object.keys(account));
    throw new Error(
      "Token de acesso do Instagram não encontrado na conta conectada. Reconecte a conta na página Contas Conectadas."
    );
  }

  console.log("Instagram credentials resolved: ig_user_id=", ig_user_id?.slice(0, 8) + "...");
  return { access_token, ig_user_id };
}

async function createMediaItem(
  igUserId: string,
  accessToken: string,
  imageUrl: string
): Promise<string> {
  const res = await fetch(`${IG_GRAPH}/${igUserId}/media`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      image_url: imageUrl,
      is_carousel_item: true,
      access_token: accessToken,
    }),
  });
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(
      `Failed to create media item: ${data.error?.message || res.status}`
    );
  }
  return data.id;
}

async function createCarouselContainer(
  igUserId: string,
  accessToken: string,
  childrenIds: string[],
  caption?: string
): Promise<string> {
  const body: Record<string, unknown> = {
    media_type: "CAROUSEL",
    children: childrenIds.join(","),
    access_token: accessToken,
  };
  if (caption) body.caption = caption;

  const res = await fetch(`${IG_GRAPH}/${igUserId}/media`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(
      `Failed to create carousel container: ${data.error?.message || res.status}`
    );
  }
  return data.id;
}

async function publishCarousel(
  igUserId: string,
  accessToken: string,
  creationId: string
): Promise<string> {
  const res = await fetch(`${IG_GRAPH}/${igUserId}/media_publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      creation_id: creationId,
      access_token: accessToken,
    }),
  });
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(
      `Failed to publish carousel: ${data.error?.message || res.status}`
    );
  }
  return data.id;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body: CarouselRequest = await req.json();
    const { account_id, image_urls, caption } = body;

    // Resolve Instagram credentials: from Zernio account or legacy manual fields
    let ig_user_id: string;
    let access_token: string;

    if (account_id) {
      const creds = await getInstagramCredentialsFromZernio(account_id);
      ig_user_id = creds.ig_user_id;
      access_token = creds.access_token;
    } else if (body.ig_user_id && body.access_token) {
      // Legacy: manual tokens
      ig_user_id = body.ig_user_id;
      access_token = body.access_token;
    } else {
      return new Response(
        JSON.stringify({ error: "account_id is required (or legacy ig_user_id + access_token)" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!image_urls || image_urls.length < 2) {
      return new Response(
        JSON.stringify({ error: "Carousel requires at least 2 images" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (image_urls.length > 10) {
      return new Response(
        JSON.stringify({ error: "Carousel supports a maximum of 10 images" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Step 1: Create individual media items
    const childrenIds: string[] = [];
    for (let i = 0; i < image_urls.length; i++) {
      const id = await createMediaItem(ig_user_id, access_token, image_urls[i]);
      childrenIds.push(id);
    }

    // Step 2: Create carousel container
    const containerId = await createCarouselContainer(
      ig_user_id,
      access_token,
      childrenIds,
      caption
    );

    // Step 3: Publish
    const publishedId = await publishCarousel(ig_user_id, access_token, containerId);

    return new Response(
      JSON.stringify({
        success: true,
        published_id: publishedId,
        container_id: containerId,
        children_ids: childrenIds,
        steps_completed: 3,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (e) {
    console.error("instagram-carousel error:", e);
    const message = e instanceof Error ? e.message : "Unknown error";
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
