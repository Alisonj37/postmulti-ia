// Publishes directly to LinkedIn (personal profile or Company Page) via the
// current Posts API (/rest/posts), using a client's own access token — no
// Zernio involved. Text + a single image are supported; LinkedIn's API has
// no native scheduling (publish-now only), and standard (non-partner) apps
// don't get refresh tokens, so the 60-day access token must be periodically
// regenerated and re-pasted by the client.

const LINKEDIN_VERSION = "202601"; // LinkedIn-Version header (YYYYMM) — bump periodically
const API = "https://api.linkedin.com";

export interface LinkedInPublishParams {
  accessToken: string;
  authorUrn: string; // "urn:li:person:XXXX" or "urn:li:organization:XXXX"
  message: string;
  mediaUrl?: string;
  mediaType?: "image"; // video is not supported by this integration yet
}

function baseHeaders(accessToken: string): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json",
    "LinkedIn-Version": LINKEDIN_VERSION,
    "X-Restli-Protocol-Version": "2.0.0",
  };
}

async function registerImageUpload(accessToken: string, authorUrn: string): Promise<{ uploadUrl: string; image: string }> {
  const res = await fetch(`${API}/rest/images?action=initializeUpload`, {
    method: "POST",
    headers: baseHeaders(accessToken),
    body: JSON.stringify({ initializeUploadRequest: { owner: authorUrn } }),
  });
  const data = (await res.json().catch(() => ({}))) as { value?: { uploadUrl?: string; image?: string }; message?: string };
  if (!res.ok || !data.value?.uploadUrl || !data.value.image) {
    throw new Error(data.message || `Erro ao registrar upload de imagem no LinkedIn: ${res.status}`);
  }
  return { uploadUrl: data.value.uploadUrl, image: data.value.image };
}

async function uploadImageBytes(uploadUrl: string, accessToken: string, imageUrl: string): Promise<void> {
  let imgRes: Response;
  try {
    imgRes = await fetch(imageUrl);
  } catch (e) {
    throw new Error(`Não foi possível baixar a imagem de origem: ${e instanceof Error ? e.message : "erro"}`);
  }
  if (!imgRes.ok) throw new Error(`Não foi possível baixar a imagem de origem: ${imgRes.status}`);
  const buf = await imgRes.arrayBuffer();
  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: buf,
  });
  if (!putRes.ok) throw new Error(`Erro ao enviar imagem ao LinkedIn: ${putRes.status}`);
}

export async function publishToLinkedIn(params: LinkedInPublishParams): Promise<{ id: string }> {
  const { accessToken, authorUrn, message, mediaUrl, mediaType } = params;
  if (!message?.trim() && !mediaUrl) throw new Error("Escreva um texto ou anexe uma imagem para publicar.");

  const body: Record<string, unknown> = {
    author: authorUrn,
    commentary: message || "",
    visibility: "PUBLIC",
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false,
  };

  if (mediaUrl && mediaType === "image") {
    const { uploadUrl, image } = await registerImageUpload(accessToken, authorUrn);
    await uploadImageBytes(uploadUrl, accessToken, mediaUrl);
    body.content = { media: { id: image } };
  }

  const res = await fetch(`${API}/rest/posts`, {
    method: "POST",
    headers: baseHeaders(accessToken),
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as { message?: string };
    throw new Error(errData.message || `Erro ao publicar no LinkedIn: ${res.status} (verifique se o token não expirou — tokens do LinkedIn duram 60 dias)`);
  }

  const postId = res.headers.get("x-restli-id") || res.headers.get("x-linkedin-id") || "";
  return { id: postId };
}
