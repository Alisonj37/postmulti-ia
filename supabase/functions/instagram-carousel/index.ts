import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const IG_GRAPH = "https://graph.instagram.com/v21.0";

interface CarouselRequest {
  ig_user_id: string;
  access_token: string;
  image_urls: string[];
  caption?: string;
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
    const { ig_user_id, access_token, image_urls, caption } = body;

    if (!ig_user_id || !access_token) {
      return new Response(
        JSON.stringify({ error: "ig_user_id and access_token are required" }),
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
