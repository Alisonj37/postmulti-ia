import { describe, expect, it } from "vitest";
import {
  MAX_SOURCE_HTML_CHARS,
  STUDIO_STATE_FILE,
  mergeStudioProjectFiles,
  restoreStudioProjectState,
} from "@/lib/hyperframesProject";

describe("HyperFrames project source editing", () => {
  it("opens API/MCP projects as source and keeps the original HTML", () => {
    const html = '<html><body><div id="root">external</div></body></html>';
    expect(restoreStudioProjectState(html, undefined)).toEqual({
      sourceEditing: true,
      sourceHtml: html,
      snapshot: null,
    });
  });

  it("falls back to saved HTML when Studio state is invalid or from a newer version", () => {
    const html = "<html>must survive</html>";
    for (const state of ["{broken", JSON.stringify({ version: 99 }), JSON.stringify({ version: 1, sourceEditing: "true" })]) {
      expect(restoreStudioProjectState(html, { [STUDIO_STATE_FILE]: state })).toEqual({
        sourceEditing: true,
        sourceHtml: html,
        snapshot: null,
      });
    }
  });

  it("restores legacy visual Studio state without changing its HTML", () => {
    const html = "<html>saved composition</html>";
    const snapshot = { version: 1, title: "Saved title" };
    expect(restoreStudioProjectState(html, { [STUDIO_STATE_FILE]: JSON.stringify(snapshot) })).toEqual({
      sourceEditing: false,
      sourceHtml: html,
      snapshot,
    });
  });

  it("restores source mode from the saved mode flag and uses project HTML as the source of truth", () => {
    const html = "<html>latest source</html>";
    const snapshot = { version: 1, sourceEditing: true };
    expect(restoreStudioProjectState(html, { [STUDIO_STATE_FILE]: JSON.stringify(snapshot) })).toEqual({
      sourceEditing: true,
      sourceHtml: html,
      snapshot,
    });
  });

  it("preserves auxiliary project files when updating the Studio snapshot", () => {
    const result = mergeStudioProjectFiles(
      { "assets/logo.svg": "<svg/>", "metadata.json": '{"source":"mcp"}' },
      { version: 1, sourceEditing: true },
    );
    expect(result["assets/logo.svg"]).toBe("<svg/>");
    expect(result["metadata.json"]).toBe('{"source":"mcp"}');
    expect(JSON.parse(result[STUDIO_STATE_FILE])).toEqual({ version: 1, sourceEditing: true });
  });

  it("defines a bounded source editor size", () => {
    expect(MAX_SOURCE_HTML_CHARS).toBe(1_000_000);
  });
});
