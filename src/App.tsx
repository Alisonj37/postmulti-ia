import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import ProtectedRoute from "@/components/ProtectedRoute";
import AppLayout from "@/components/AppLayout";
import Auth from "@/pages/Auth";
import Dashboard from "@/pages/Dashboard";
import Compose from "@/pages/Compose";
import Analytics from "@/pages/Analytics";
import Accounts from "@/pages/Accounts";
import Automations from "@/pages/Automations";
import Settings from "@/pages/Settings";
import TalkingObjects from "@/pages/TalkingObjects";
import CreateFullVideo from "@/pages/CreateFullVideo";
import ImportSubtitleVideo from "@/pages/ImportSubtitleVideo";
import RemixVideo from "@/pages/RemixVideo";
import MetaBusiness from "@/pages/MetaBusiness";
import YouTubeDirect from "@/pages/YouTubeDirect";
import LinkedInDirect from "@/pages/LinkedInDirect";
import DirectCompose from "@/pages/DirectCompose";
import ScrapingHub from "@/pages/ScrapingHub";
import MaxAgent from "@/pages/MaxAgent";
import DesignTools from "@/pages/DesignTools";
import Plans from "@/pages/Plans";
import NotFound from "@/pages/NotFound";

const queryClient = new QueryClient();

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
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
            <Routes>
              <Route path="/login" element={<Auth />} />
              <Route element={<ProtectedRoute />}>
              <Route element={<AppLayout />}>
                <Route path="/" element={<Dashboard />} />
                <Route path="/compose" element={<Compose />} />
                <Route path="/max" element={<MaxAgent />} />
                <Route path="/analytics" element={<Analytics />} />
                <Route path="/accounts" element={<Accounts />} />
                <Route path="/talking-objects" element={<TalkingObjects />} />
                <Route path="/create-video" element={<CreateFullVideo />} />
                <Route path="/import-subtitle" element={<ImportSubtitleVideo />} />
                <Route path="/remix" element={<RemixVideo />} />
                <Route path="/publicar-direto" element={<DirectCompose />} />
                <Route path="/meta-business" element={<MetaBusiness />} />
                <Route path="/youtube-direto" element={<YouTubeDirect />} />
                <Route path="/linkedin-direto" element={<LinkedInDirect />} />
                <Route path="/scraping" element={<ScrapingHub />} />
                <Route path="/automations" element={<Automations />} />
                <Route path="/design-tools" element={<DesignTools />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/planos" element={<Plans />} />
              </Route>
              </Route>
              <Route path="*" element={<NotFound />} />
            </Routes>
          </BrowserRouter>
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
