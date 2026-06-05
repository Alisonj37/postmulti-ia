import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import AppLayout from "@/components/AppLayout";
import Dashboard from "@/pages/Dashboard";
import Compose from "@/pages/Compose";
import Analytics from "@/pages/Analytics";
import Accounts from "@/pages/Accounts";
import Automations from "@/pages/Automations";
import Settings from "@/pages/Settings";
import TalkingObjects from "@/pages/TalkingObjects";
import CreateFullVideo from "@/pages/CreateFullVideo";
import ImportSubtitleVideo from "@/pages/ImportSubtitleVideo";
import MaxAgent from "@/pages/MaxAgent";
import DesignTools from "@/pages/DesignTools";
import Plans from "@/pages/Plans";
import NotFound from "@/pages/NotFound";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/compose" element={<Compose />} />
            <Route path="/max" element={<MaxAgent />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/accounts" element={<Accounts />} />
            <Route path="/talking-objects" element={<TalkingObjects />} />
            <Route path="/create-video" element={<CreateFullVideo />} />
            <Route path="/import-subtitle" element={<ImportSubtitleVideo />} />
            <Route path="/automations" element={<Automations />} />
            <Route path="/design-tools" element={<DesignTools />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/planos" element={<Plans />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
