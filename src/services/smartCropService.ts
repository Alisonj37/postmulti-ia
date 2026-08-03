// Cliente de /api/reformat-image — recorte com IA (g_auto) da Cloudinary.

import { apiFetch } from "@/lib/apiClient";
import { SMART_CROP_FORMATS } from "../../cf-shared/smartCrop";

export { SMART_CROP_FORMATS };

export interface ReformattedImage {
  format: string;
  label: string;
  width: number;
  height: number;
  url: string;
}

export async function reformatImage(imageUrl: string, formats?: string[]): Promise<ReformattedImage[]> {
  const res = await apiFetch("/api/reformat-image", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ imageUrl, formats }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Não consegui reformatar a imagem (${res.status})`);
  return Array.isArray(data.images) ? (data.images as ReformattedImage[]) : [];
}
