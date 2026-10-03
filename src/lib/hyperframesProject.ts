export const STUDIO_STATE_FILE = "studio-state.json";
export const MAX_SOURCE_HTML_CHARS = 1_000_000;

export interface RestoredStudioProjectState {
  sourceEditing: boolean;
  sourceHtml: string;
  snapshot: Record<string, unknown> | null;
}

/**
 * Projects created by the visual Studio have a v1 state file. Projects created
 * through the API or MCP do not, so their HTML must open in source mode.
 * Invalid or unknown state is treated the same way to keep the saved HTML intact.
 */
export function restoreStudioProjectState(
  html: string,
  files: Record<string, string> | undefined,
): RestoredStudioProjectState {
  const raw = files?.[STUDIO_STATE_FILE];
  if (typeof raw !== "string") return { sourceEditing: true, sourceHtml: html, snapshot: null };

  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return { sourceEditing: true, sourceHtml: html, snapshot: null };
    }
    const snapshot = value as Record<string, unknown>;
    if (
      snapshot.version !== 1 ||
      (snapshot.sourceEditing !== undefined && typeof snapshot.sourceEditing !== "boolean")
    ) {
      return { sourceEditing: true, sourceHtml: html, snapshot: null };
    }
    return {
      sourceEditing: snapshot.sourceEditing === true,
      sourceHtml: html,
      snapshot,
    };
  } catch {
    return { sourceEditing: true, sourceHtml: html, snapshot: null };
  }
}

/** Update the Studio state without dropping files attached by API/MCP clients. */
export function mergeStudioProjectFiles(
  files: Record<string, string> | undefined,
  snapshot: Record<string, unknown>,
): Record<string, string> {
  return {
    ...(files || {}),
    [STUDIO_STATE_FILE]: JSON.stringify(snapshot),
  };
}
