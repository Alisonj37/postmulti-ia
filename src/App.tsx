import { lazy, Suspense, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Toaster } from "sonner";
import { Loader2 } from "lucide-react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import { ContaProvider } from "@/contexts/ContaContext";
import { IdiomaProvider } from "@/contexts/IdiomaContext";
import ProtectedRoute from "@/components/ProtectedRoute";
import AppLayout from "@/components/AppLayout";
import ErroNaTela from "@/components/ErroNaTela";

// Every page is loaded on demand — with 20+ pages sharing one bundle, the
// initial load was shipping ~1.5MB of JS the visitor's current route never
// touches. Auth stays eager since it's the very first thing a fresh visitor
// needs.
import Auth from "@/pages/Auth";
import Landing from "@/pages/Landing";
const RedefinirSenha = lazy(() => import("@/pages/RedefinirSenha"));
const DashboardHub = lazy(() => import("@/pages/DashboardHub"));
const Compose = lazy(() => import("@/pages/Compose"));
const WeekPlanner = lazy(() => import("@/pages/WeekPlanner"));
const Accounts = lazy(() => import("@/pages/Accounts"));
const Automations = lazy(() => import("@/pages/Automations"));
const CommentAutomations = lazy(() => import("@/pages/CommentAutomations"));
const Status = lazy(() => import("@/pages/Status"));
const Profiles = lazy(() => import("@/pages/Profiles"));
const Settings = lazy(() => import("@/pages/Settings"));
const VideoStudio = lazy(() => import("@/pages/VideoStudio"));
const VideoEditorHub = lazy(() => import("@/pages/VideoEditorHub"));
const MetaBusiness = lazy(() => import("@/pages/MetaBusiness"));
const YouTubeDirect = lazy(() => import("@/pages/YouTubeDirect"));
const TikTokDirect = lazy(() => import("@/pages/TikTokDirect"));
const LinkedInDirect = lazy(() => import("@/pages/LinkedInDirect"));
const DirectCompose = lazy(() => import("@/pages/DirectCompose"));
const ScrapingHub = lazy(() => import("@/pages/ScrapingHub"));
const ViralIntelligence = lazy(() => import("@/pages/ViralIntelligence"));
const ContentStudio = lazy(() => import("@/pages/ContentStudio"));
const MaxAgent = lazy(() => import("@/pages/MaxAgent"));
const DesignTools = lazy(() => import("@/pages/DesignTools"));
const Criativos = lazy(() => import("@/pages/Criativos"));
const MediaLibrary = lazy(() => import("@/pages/MediaLibrary"));
const Plans = lazy(() => import("@/pages/Plans"));
// O painel do dono. Fica junto das outras páginas protegidas, mas a própria
// página manda embora quem não é dono — e a rota do servidor recusa de novo.
const Clientes = lazy(() => import("@/pages/Clientes"));
const MeuMcp = lazy(() => import("@/pages/MeuMcp"));
const NotFound = lazy(() => import("@/pages/NotFound"));
// Páginas públicas: ficam FORA do ProtectedRoute porque um revisor da Meta ou
// do Google precisa abri-las sem ter conta — atrás do login, a revisão reprova.
const About = lazy(() => import("@/pages/legal/About"));
const Privacy = lazy(() => import("@/pages/legal/Privacy"));
const Terms = lazy(() => import("@/pages/legal/Terms"));
const Cookies = lazy(() => import("@/pages/legal/Cookies"));
const DataDeletion = lazy(() => import("@/pages/legal/DataDeletion"));
const Contact = lazy(() => import("@/pages/legal/Contact"));
const Faq = lazy(() => import("@/pages/legal/Faq"));

const queryClient = new QueryClient();

function PageFallback() {
  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
    </div>
  );
}

// A tela de erro some quando a pessoa vai para outra página: o erro era daquela
// tela, e as outras continuam funcionando.
function ErroPorRota({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <ErroNaTela chaveDeReinicio={pathname}>{children}</ErroNaTela>;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      {/* O idioma envolve TUDO, inclusive a autenticação: a tela de entrada é
          justamente onde alguém de fora do Brasil chega primeiro, e ela
          precisa poder ser lida (e trocada) antes de existir uma conta. */}
      <IdiomaProvider>
      <AuthProvider>
        <ContaProvider>
        <TooltipProvider>
          <Toaster
            position="bottom-right"
            richColors
            toastOptions={{
              style: {
                background: "var(--bg-elevated)",
                border: "1px solid var(--border-subtle)",
                color: "var(--text-primary)",
                fontFamily: "var(--font-body)",
                borderRadius: "var(--radius-md)",
              },
            }}
          />
          <BrowserRouter>
            <ErroPorRota>
            <Suspense fallback={<PageFallback />}>
              <Routes>
                {/* Entrada pública: é o que um visitante vê antes de qualquer login. */}
                <Route path="/" element={<Landing />} />
                <Route path="/login" element={<Auth />} />
                <Route path="/redefinir-senha" element={<RedefinirSenha />} />
                <Route path="/sobre" element={<About />} />
                <Route path="/privacidade" element={<Privacy />} />
                <Route path="/termos" element={<Terms />} />
                <Route path="/cookies" element={<Cookies />} />
                <Route path="/exclusao-de-dados" element={<DataDeletion />} />
                <Route path="/contato" element={<Contact />} />
                <Route path="/faq" element={<Faq />} />
                <Route element={<ProtectedRoute />}>
                <Route element={<AppLayout />}>
                  <Route path="/dashboard" element={<DashboardHub />} />
                  <Route path="/compose" element={<Compose />} />
                  <Route path="/agenda" element={<WeekPlanner />} />
                  <Route path="/max" element={<MaxAgent />} />
                  <Route path="/analytics" element={<Navigate to="/dashboard?tab=analytics" replace />} />
                  <Route path="/accounts" element={<Accounts />} />
                  <Route path="/video-studio" element={<VideoStudio />} />
                  <Route path="/editor-video" element={<VideoEditorHub />} />
                  {/* Compatibilidade: links antigos continuam válidos, mas agora
                      levam ao modo correspondente dentro dos dois hubs. */}
                  <Route path="/create-video" element={<Navigate to="/video-studio?mode=ai" replace />} />
                  <Route path="/talking-objects" element={<Navigate to="/video-studio?mode=talking" replace />} />
                  <Route path="/hyperframes" element={<Navigate to="/video-studio?mode=automatic" replace />} />
                  <Route path="/remix" element={<Navigate to="/editor-video?mode=remix" replace />} />
                  <Route path="/publicar-direto" element={<DirectCompose />} />
                  <Route path="/meta-business" element={<MetaBusiness />} />
                  <Route path="/youtube-direto" element={<YouTubeDirect />} />
                  <Route path="/tiktok-direto" element={<TikTokDirect />} />
                  <Route path="/linkedin-direto" element={<LinkedInDirect />} />
                  <Route path="/scraping" element={<ScrapingHub />} />
                  <Route path="/inteligencia-viral" element={<ViralIntelligence />} />
                  <Route path="/estudio" element={<ContentStudio />} />
                  <Route path="/automations" element={<Automations />} />
                  <Route path="/comment-automations" element={<CommentAutomations />} />
                  <Route path="/status" element={<Status />} />
                  <Route path="/perfis" element={<Profiles />} />
                  <Route path="/design-tools" element={<Navigate to="/criativos" replace />} />
                  <Route path="/criativos" element={<Criativos />} />
                  <Route path="/biblioteca" element={<MediaLibrary />} />
                  <Route path="/settings" element={<Settings />} />
                  <Route path="/planos" element={<Plans />} />
                  <Route path="/clientes" element={<Clientes />} />
                  <Route path="/meu-mcp" element={<MeuMcp />} />
                </Route>
                </Route>
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
            </ErroPorRota>
          </BrowserRouter>
        </TooltipProvider>
        </ContaProvider>
      </AuthProvider>
      </IdiomaProvider>
    </QueryClientProvider>
  );
}
