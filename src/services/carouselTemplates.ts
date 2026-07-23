// Re-exports the shared carousel template system — kept in cf-shared/ so the
// exact same slide HTML is used by the browser (CarouselBuilder.tsx) and the
// server (the generate_carousel MCP tool), rather than maintained twice.
export * from "../../cf-shared/carouselTemplates";
