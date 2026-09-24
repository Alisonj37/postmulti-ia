import "@testing-library/jest-dom";

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});

// Como o main.tsx no navegador: o inglês é baixado antes de qualquer tela.
import { carregarIdioma } from "@/lib/i18n";
await carregarIdioma("en");
