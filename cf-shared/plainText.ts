// Turns Markdown into the plain text social networks actually render.
//
// Language models format by habit — **bold**, ## headings, `code` — and none
// of the target platforms interpret any of it. Instagram, Facebook, LinkedIn
// and TikTok show the asterisks and hashes literally, so a post that looked
// well structured in the model's answer arrives full of punctuation noise.
//
// Asking the model not to use Markdown helps but is not reliable; models slip
// back into it, especially on longer posts. So the prompt asks AND the output
// is cleaned. This runs on whatever the model returns, from any provider.

/** Bullet kept for list items: platforms don't render "-" as a list, and a bare line loses the structure entirely. */
const BULLET = "•";

export function stripMarkdown(input: string): string {
  if (!input) return "";

  let text = input;

  // Fenced code blocks: drop the fence lines, keep what was inside.
  text = text.replace(/^[ \t]*```[^\n]*\n?/gm, "");
  // Inline code, before emphasis so backticked asterisks aren't mangled.
  text = text.replace(/`([^`\n]+)`/g, "$1");

  // Images before links — an image is a link with a leading "!".
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  // Links keep the label and the destination: on social the URL is the point.
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)[^)]*\)/g, (_m, label: string, url: string) =>
    label.trim() === url.trim() ? url : `${label} (${url})`
  );

  // Horizontal rules, on their own line.
  text = text.replace(/^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm, "");

  // Headings: "### Título" -> "Título".
  text = text.replace(/^[ \t]*#{1,6}[ \t]+/gm, "");

  // Blockquotes.
  text = text.replace(/^[ \t]*>[ \t]?/gm, "");

  // Unordered list markers -> a real bullet. Numbered lists are left alone,
  // "1." already reads as a list in plain text.
  text = text.replace(/^[ \t]*[-*+][ \t]+/gm, `${BULLET} `);

  // Emphasis. Bold first: otherwise the italic pass eats one asterisk of each
  // pair and leaves the other behind.
  text = text.replace(/\*\*\*([^*\n]+)\*\*\*/g, "$1");
  text = text.replace(/\*\*([^*\n]+)\*\*/g, "$1");
  text = text.replace(/\*([^*\n]+)\*/g, "$1");
  text = text.replace(/___([^_\n]+)___/g, "$1");
  text = text.replace(/__([^_\n]+)__/g, "$1");
  // Single underscores only when they wrap a word — snake_case identifiers
  // and file_names must survive.
  text = text.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,;:!?]|$)/g, "$1$2");
  // Strikethrough.
  text = text.replace(/~~([^~\n]+)~~/g, "$1");

  // Trailing spaces, then collapse the blank lines the removals left behind.
  text = text.replace(/[ \t]+$/gm, "");
  text = text.replace(/\n{3,}/g, "\n\n");

  return text.trim();
}

/**
 * True when the text carries markers the platforms won't render. Used to show
 * the "Limpar formatação" action only when it would actually change something.
 * Deliberately narrow: a lone "*" or "#" (a hashtag!) is not formatting.
 */
export function hasMarkdown(text: string): boolean {
  if (!text) return false;
  return (
    /\*\*[^*\n]+\*\*/.test(text) ||
    /__[^_\n]+__/.test(text) ||
    /~~[^~\n]+~~/.test(text) ||
    /^[ \t]*#{1,6}[ \t]+/m.test(text) ||
    /^[ \t]*[-*+][ \t]+/m.test(text) ||
    /^[ \t]*>[ \t]?/m.test(text) ||
    /\[[^\]]+\]\([^)\s]+\)/.test(text) ||
    /`[^`\n]+`/.test(text)
  );
}

/** Prompt clause telling the model to skip Markdown in the first place. */
export const PLAIN_TEXT_RULE =
  "Escreva em TEXTO PURO, do jeito que a pessoa vai ver na rede social. " +
  "Não use Markdown: nada de ** para negrito, # para títulos, crase para código, " +
  "[texto](link) ou --- separando seções — essas redes não interpretam nada disso e " +
  "mostram os símbolos literalmente. Para listas, use apenas o caractere • no início da linha. " +
  "Para dar ênfase, use as próprias palavras, MAIÚSCULAS com moderação ou emojis.";
