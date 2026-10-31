import { describe, expect, it } from "vitest";
import {
  UNIVERSAL_SKILL_PROVIDERS,
  ZERO_API_CREDIT_TOOLS_SET,
  buildOneClickInstallBashScript,
  buildPostMultiEcosystemMap,
  buildUniversalPostMultiSkillMarkdown,
} from "../../cf-shared/universalSkillPack";

describe("Universal Zero-Credit Skill Engine (PostMulti IA)", () => {
  it("defines all target AI providers (Universal, Claude Code, Claude Cowork/Work, OpenAI Codex/ChatGPT, Google Gemini, Hermes)", () => {
    expect(UNIVERSAL_SKILL_PROVIDERS.length).toBeGreaterThanOrEqual(6);
    const ids = UNIVERSAL_SKILL_PROVIDERS.map((p) => p.id);
    expect(ids).toContain("universal");
    expect(ids).toContain("claude-code");
    expect(ids).toContain("claude-cowork");
    expect(ids).toContain("openai-codex");
    expect(ids).toContain("google-gemini");
    expect(ids).toContain("hermes-agent");
  });

  it("generates complete SKILL.md, CLAUDE.md, AGENTS.md, and GEMINI.md with Zero-API-Credit rules, 28 Motion Styles, Video-Use IA, and 10 Personas", () => {
    for (const provider of UNIVERSAL_SKILL_PROVIDERS) {
      const md = buildUniversalPostMultiSkillMarkdown(
        "https://postmulti.example.com",
        [
          {
            name: "create_zero_credit_motion_video",
            description: "Cria vídeo sem gastar créditos",
            inputSchema: { type: "object" },
          },
          {
            name: "ingest_host_provider_media",
            description: "Hospeda mídia do provedor",
            inputSchema: { type: "object" },
          },
          {
            name: "video_use_edit",
            description: "Edita vídeo com browser-use/video-use",
            inputSchema: { type: "object" },
          },
        ],
        "pmia_token_123",
        provider.id,
      );

      expect(md).toContain("name: postmulti-ia");
      expect(md).toContain("MODO ZERO CRÉDITOS DE API");
      expect(md).toContain("create_zero_credit_motion_video");
      expect(md).toContain("ingest_host_provider_media");
      expect(md).toContain("video_use_edit");
      expect(md).toContain("/kinetic-type");
      expect(md).toContain("/neon-glow");
      expect(md).toContain("cinema-teal-orange");
      expect(md).toContain("Persona Especialista LinkedIn B2B");
      expect(md).toContain("pmia_token_123");
    }
  });

  it("builds the ecosystem map and 1-click installer script for Claude Code, Codex, Gemini CLI, and Hermes", () => {
    const map = buildPostMultiEcosystemMap("https://postmulti.example.com", [
      {
        name: "create_zero_credit_motion_video",
        description: "Vídeo zero crédito",
        inputSchema: { type: "object" },
      },
    ]);
    expect(map.motionStyleCommands.length).toBe(28);
    expect(map.videoUseColorGrades.length).toBe(6);
    expect(map.specialistPersonas.length).toBeGreaterThanOrEqual(8);
    expect(ZERO_API_CREDIT_TOOLS_SET.has("create_zero_credit_motion_video")).toBe(true);
    expect(ZERO_API_CREDIT_TOOLS_SET.has("ingest_host_provider_media")).toBe(true);

    const script = buildOneClickInstallBashScript("https://postmulti.example.com", "my_token_xyz");
    expect(script).toContain(".claude/skills/postmulti-ia/SKILL.md");
    expect(script).toContain(".codex/skills/postmulti-ia/SKILL.md");
    expect(script).toContain(".gemini/skills/postmulti-ia/SKILL.md");
    expect(script).toContain(".hermes/skills/postmulti-ia/SKILL.md");
  });
});
