import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import "./styles/design-system.css";
import { CHAVE_DO_IDIOMA, carregarIdioma, resolverIdioma } from "@/lib/i18n";
import { recarregarUmaVez } from "@/lib/versaoNova";

// O Vite avisa por este evento quando um arquivo de página (ou o CSS dele) não
// carrega — quase sempre porque saiu uma versão nova. Recarregar uma vez traz a
// lista de arquivos nova; se já recarregou há pouco, deixa o erro seguir para
// a tela de erro (ErroNaTela) em vez de entrar em loop.
window.addEventListener("vite:preloadError", (evento) => {
  if (recarregarUmaVez()) evento.preventDefault();
});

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
