export type ImageRecoveryIssueCode = "missing_featured" | "temporary_body_image" | "no_body_images";

export interface ImageRecoveryBodyImage {
  src: string;
  alt: string;
  temporary: boolean;
}

export interface ImageRecoveryIssue {
  code: ImageRecoveryIssueCode;
  level: "warn" | "block";
  message: string;
  imageUrl?: string;
}

export interface ImageRecoveryDiagnostic {
  featuredMediaId?: number;
  bodyImages: ImageRecoveryBodyImage[];
  issues: ImageRecoveryIssue[];
  canRecoverFeatured: boolean;
}

const TEMPORARY_IMAGE_HOSTS = [
  /(^|\.)replicate\.delivery$/i,
  /(^|\.)legacy_image\.ai$/i,
  /(^|\.)tempfile\.aiquickdraw\.com$/i,
  /(^|\.)aiquickdraw\.com$/i,
  /(^|\.)tmpfiles\.org$/i,
  /(^|\.)tmpfiles\.net$/i,
];

export function isTemporaryImageUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return TEMPORARY_IMAGE_HOSTS.some((pattern) => pattern.test(url.hostname));
  } catch {
    return false;
  }
}

function attr(tag: string, name: string): string {
  const match = tag.match(new RegExp("\\b" + name + "\\s*=\\s*([\"'])(.*?)\\1", "i"));
  return match?.[2]?.trim() || "";
}

export function extractBodyImages(html: string): ImageRecoveryBodyImage[] {
  const images: ImageRecoveryBodyImage[] = [];
  const tags = html.match(/<img\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const src = attr(tag, "src");
    if (!src) continue;
    images.push({ src, alt: attr(tag, "alt"), temporary: isTemporaryImageUrl(src) });
  }
  return images;
}

export function inspectPostImages(input: {
  contentHtml: string;
  featuredMediaId?: number;
}): ImageRecoveryDiagnostic {
  const bodyImages = extractBodyImages(input.contentHtml);
  const issues: ImageRecoveryIssue[] = [];
  if (!input.featuredMediaId) {
    issues.push({
      code: "missing_featured",
      level: "block",
      message: "O post não possui imagem destacada na Biblioteca de Mídia do WordPress.",
    });
  }
  for (const image of bodyImages.filter((item) => item.temporary)) {
    issues.push({
      code: "temporary_body_image",
      level: "warn",
      message: "Esta imagem usa uma URL temporária e pode expirar.",
      imageUrl: image.src,
    });
  }
  if (bodyImages.length === 0) {
    issues.push({
      code: "no_body_images",
      level: "warn",
      message: "O corpo do artigo não contém imagens editoriais.",
    });
  }
  return {
    featuredMediaId: input.featuredMediaId,
    bodyImages,
    issues,
    canRecoverFeatured: true,
  };
}

export function replaceImageUrlInHtml(html: string, oldUrl: string, newUrl: string): string {
  const escaped = oldUrl.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
  const imageSrc = new RegExp("(<img\\b[^>]*\\bsrc\\s*=\\s*[\"'])" + escaped + "([\"'])", "gi");
  return html.replace(imageSrc, "$1" + newUrl + "$2");
}
