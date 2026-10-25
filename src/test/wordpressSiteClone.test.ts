import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  buildWordPressWxrXml,
  exportFullWordPressSiteClone,
  restoreFullWordPressSiteClone,
} from "../../cf-shared/wordpressSiteClone";
import type { WordPressSite } from "../../cf-shared/wordpress";

const mockSourceSite: WordPressSite = {
  id: "site-origem-1",
  label: "Portal Aprovado AdSense",
  baseUrl: "https://portalorigem.com.br",
  username: "admin",
  appPassword: "abcd efgh ijkl mnop",
};

const mockTargetSite: WordPressSite = {
  id: "site-destino-1",
  label: "Hospedagem Compartilhada Nova",
  baseUrl: "https://novahospedagem.com.br",
  username: "admin",
  appPassword: "zyxw vuts rqpo nmlk",
};

describe("WordPress Full Site Clone & Shared-Hosting Restore (with AdSense)", () => {
  it("keeps wordpress-connector/postmulti-connector.php and public/postmulti-connector.php identical at v1.6.0", () => {
    const root = process.cwd();
    const connectorA = fs.readFileSync(path.join(root, "wordpress-connector/postmulti-connector.php"), "utf8");
    const connectorB = fs.readFileSync(path.join(root, "public/postmulti-connector.php"), "utf8");
    expect(connectorA).toBe(connectorB);
    expect(connectorA).toContain("Version: 1.6.0");
    expect(connectorA).toContain("'/site-clone'");
    expect(connectorA).toContain("POSTMULTI_ADS_TXT_OPTION");
    expect(connectorA).toContain("POSTMULTI_HEAD_CODE_OPTION");
  });

  it("exports full WordPress site clone including posts, pages, plugins, theme files, SEO and Google AdSense codes", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (url.includes("/wp-json/postmulti/v1/site-clone")) {
        return new Response(
          JSON.stringify({
            connector_version: "1.6.0",
            site_meta: {
              blogname: "Portal Finanças Pro",
              blogdescription: "Notícias e análises",
              timezone_string: "America/Sao_Paulo",
              wplang: "pt_BR",
              permalink_structure: "/%postname%/",
              show_on_front: "posts",
            },
            active_theme: {
              name: "GeneratePress Child",
              version: "3.4.0",
              stylesheet: "generatepress-child",
              template: "generatepress",
              theme_mods: { nav_menu_locations: { primary: 2 } },
              files: {
                "functions.php": "<?php\n// Funções do tema\n",
                "header.php": '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-9876543210987654" crossorigin="anonymous"></script>',
                "style.css": "/* Theme Name: GeneratePress Child */",
              },
            },
            adsense_and_scripts: {
              ads_txt: "google.com, pub-9876543210987654, DIRECT, f08c47fec0942fa0",
              head_code: '<meta name="google-adsense-account" content="ca-pub-9876543210987654">',
              footer_code: "<!-- Analytics footer -->",
              publisher_ids: ["ca-pub-9876543210987654"],
              script_options: {
                ihaf_insert_header: '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-9876543210987654"></script>',
              },
              sidebars_widgets: { "sidebar-1": ["custom_html-2"] },
              widget_instances: {
                widget_custom_html: {
                  2: { title: "Anúncio", content: '<ins class="adsbygoogle" data-ad-client="ca-pub-9876543210987654"></ins>' },
                },
              },
            },
            seo_options: {
              robots_txt: "User-agent: *\nAllow: /\n",
              llms_txt: "# Portal Finanças Pro\n",
              rank_math: {
                titles: { homepage_title: "Portal Finanças Pro" },
                general: {},
                sitemap: {},
              },
              yoast: {},
            },
            plugins: [
              {
                plugin: "seo-by-rank-math/rank-math.php",
                slug: "seo-by-rank-math",
                name: "Rank Math SEO",
                version: "1.0.220",
                status: "active",
                description: "SEO plugin",
              },
              {
                plugin: "google-site-kit/google-site-kit.php",
                slug: "google-site-kit",
                name: "Site Kit by Google",
                version: "1.120.0",
                status: "active",
                description: "Google Site Kit",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (url.includes("/wp-json/wp/v2/categories")) {
        return new Response(JSON.stringify([{ id: 10, name: "Economia", slug: "economia", count: 5, parent: 0 }]), { status: 200 });
      }
      if (url.includes("/wp-json/wp/v2/tags")) {
        return new Response(JSON.stringify([{ id: 20, name: "Investimentos", slug: "investimentos", count: 3 }]), { status: 200 });
      }
      if (url.includes("/wp-json/wp/v2/menus")) {
        return new Response(JSON.stringify([{ id: 2, name: "Menu Principal", slug: "menu-principal", locations: ["primary"] }]), { status: 200 });
      }
      if (url.includes("/wp-json/wp/v2/menu-items")) {
        return new Response(JSON.stringify([{ id: 30, title: { rendered: "Início" }, url: "https://portalorigem.com.br/", menus: 2, menu_order: 1, parent: 0 }]), { status: 200 });
      }
      if (url.includes("/wp-json/wp/v2/menu-locations") || url.includes("/wp-json/wp/v2/sidebars")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes("/wp-json/wp/v2/posts")) {
        return new Response(
          JSON.stringify([
            {
              id: 101,
              slug: "como-investir-em-2026",
              status: "publish",
              date_gmt: "2026-03-10T12:00:00",
              title: { raw: "Como Investir em 2026" },
              content: { raw: "<p>Guia completo de investimentos.</p>" },
              excerpt: { raw: "Resumo do guia." },
              categories: [10],
              tags: [20],
              meta: {
                rank_math_title: "Como Investir em 2026 - Guia",
                rank_math_description: "Aprenda a investir com segurança.",
                rank_math_focus_keyword: "investir em 2026",
              },
            },
          ]),
          { status: 200 }
        );
      }
      if (url.includes("/wp-json/wp/v2/pages")) {
        return new Response(
          JSON.stringify([
            {
              id: 201,
              slug: "politica-de-privacidade",
              status: "publish",
              date_gmt: "2026-01-01T10:00:00",
              title: { raw: "Política de Privacidade" },
              content: { raw: "<p>Política de privacidade compatível com Google AdSense.</p>" },
              excerpt: { raw: "" },
              meta: {},
            },
          ]),
          { status: 200 }
        );
      }

      return new Response("<html><head></head><body></body></html>", { status: 200 });
    };

    const bundle = await exportFullWordPressSiteClone(mockSourceSite, mockFetch);

    expect(bundle.schemaVersion).toBe("postmulti-wp-clone/v1");
    expect(bundle.sourceSite.blogname).toBe("Portal Finanças Pro");
    expect(bundle.posts).toHaveLength(1);
    expect(bundle.posts[0].meta.rank_math_focus_keyword).toBe("investir em 2026");
    expect(bundle.pages).toHaveLength(1);
    expect(bundle.pages[0].slug).toBe("politica-de-privacidade");
    expect(bundle.plugins).toHaveLength(2);
    expect(Object.keys(bundle.activeTheme.files)).toEqual(["functions.php", "header.php", "style.css"]);
    expect(bundle.adsenseAndScripts.summary.detectedPublisherIds).toContain("ca-pub-9876543210987654");
    expect(bundle.adsenseAndScripts.summary.hasAdsTxt).toBe(true);

    // WXR XML generation check
    const xml = buildWordPressWxrXml(bundle);
    expect(xml).toContain("<wp:wxr_version>1.2</wp:wxr_version>");
    expect(xml).toContain("como-investir-em-2026");
    expect(xml).toContain("politica-de-privacidade");
    expect(xml).toContain("rank_math_focus_keyword");

    // Restore onto target shared-hosting site
    const restoreFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method || "GET").toUpperCase();

      if (url.includes("/wp-json/postmulti/v1/site-clone") && method === "POST") {
        return new Response(
          JSON.stringify({
            site_meta_restored: true,
            adsense_restored: true,
            seo_options_restored: true,
            widgets_restored: true,
            theme_mods_restored: true,
            theme_files_saved: 3,
            theme_files_skipped: [],
          }),
          { status: 200 }
        );
      }
      if (url.includes("/wp-json/wp/v2/plugins")) {
        if (method === "GET") return new Response(JSON.stringify([]), { status: 200 });
        return new Response(
          JSON.stringify({ plugin: "seo-by-rank-math/rank-math.php", status: "active", name: "Rank Math SEO", version: "1.0.220" }),
          { status: 201 }
        );
      }
      if (url.includes("/wp-json/wp/v2/categories")) {
        if (method === "GET") return new Response(JSON.stringify([]), { status: 200 });
        return new Response(JSON.stringify({ id: 55, name: "Economia", slug: "economia", count: 0, parent: 0 }), { status: 201 });
      }
      if (url.includes("/wp-json/wp/v2/tags")) {
        if (method === "GET") return new Response(JSON.stringify([]), { status: 200 });
        return new Response(JSON.stringify({ id: 66, name: "Investimentos", slug: "investimentos", count: 0 }), { status: 201 });
      }
      if (url.includes("/wp-json/wp/v2/pages")) {
        if (method === "GET") return new Response(JSON.stringify([]), { status: 200 });
        return new Response(JSON.stringify({ id: 301, link: "https://novahospedagem.com.br/politica-de-privacidade", status: "publish" }), { status: 201 });
      }
      if (url.includes("/wp-json/wp/v2/posts")) {
        if (method === "GET") return new Response(JSON.stringify([]), { status: 200 });
        return new Response(JSON.stringify({ id: 401, link: "https://novahospedagem.com.br/como-investir-em-2026", status: "publish" }), { status: 201 });
      }
      if (url.includes("/wp-json/wp/v2/menus")) {
        if (method === "GET") return new Response(JSON.stringify([]), { status: 200 });
        return new Response(JSON.stringify({ id: 9, name: "Menu Principal", slug: "menu-principal", locations: ["primary"] }), { status: 201 });
      }
      if (url.includes("/wp-json/wp/v2/menu-items")) {
        return new Response(JSON.stringify({ id: 99, title: { rendered: "Início" }, url: "https://novahospedagem.com.br/", menus: 9, menu_order: 1, parent: 0 }), { status: 201 });
      }

      return new Response(JSON.stringify({}), { status: 200 });
    };

    const restoreReport = await restoreFullWordPressSiteClone(
      mockTargetSite,
      bundle,
      { restoreThemeFiles: true, restorePlugins: true, restoreAdsenseAndScripts: true },
      restoreFetch
    );

    expect(restoreReport.ok).toBe(true);
    expect(restoreReport.adsenseRestored).toBe(true);
    expect(restoreReport.adsTxtRestored).toBe(true);
    expect(restoreReport.counts.pluginsInstalledOrActivated).toBe(2);
    expect(restoreReport.counts.themeFilesSaved).toBe(3);
    expect(restoreReport.counts.pagesRestored).toBe(1);
    expect(restoreReport.counts.postsRestored).toBe(1);
    expect(restoreReport.counts.menusRestored).toBe(1);
  });
});
