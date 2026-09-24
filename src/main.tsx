import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import "./styles/design-system.css";
import { CHAVE_DO_IDIOMA, carregarIdioma, resolverIdioma } from "@/lib/i18n";

// O dicionário do idioma de quem chega é baixado ANTES da primeira tela: sem
// isto, quem usa inglês veria o aplicativo em português por um instante. O
// português já vem no pacote, então para ele isto não espera nada.
function idiomaInicial() {
  let guardado: string | null = null;
  try { guardado = localStorage.getItem(CHAVE_DO_IDIOMA); } catch { /* bloqueado: segue o navegador */ }
  return resolverIdioma(guardado, navigator.languages ?? [navigator.language]);
}

void carregarIdioma(idiomaInicial()).finally(() => {
  createRoot(document.getElementById("root")!).render(<App />);
});
