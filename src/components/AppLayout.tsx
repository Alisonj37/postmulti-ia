import { NavLink, Outlet } from "react-router-dom";
import {
  LayoutDashboard,
  PenSquare,
  BarChart3,
  Users,
  Zap,
  Settings,
  ChevronLeft,
  Menu,
  Video,
  Film,
  Subtitles,
  Bot,
  Palette,
} from "lucide-react";
import { useState } from "react";
import MaxFloatingChat from "@/components/MaxFloatingChat";

const navItems = [
  { to: "/", icon: LayoutDashboard, label: "Dashboard" },
  { to: "/compose", icon: PenSquare, label: "Criar Post" },
  { to: "/max", icon: Bot, label: "MAX — Agente IA" },
  { to: "/analytics", icon: BarChart3, label: "Analytics" },
  { to: "/accounts", icon: Users, label: "Contas" },
  { to: "/talking-objects", icon: Video, label: "Talking Objects" },
  { to: "/create-video", icon: Film, label: "Vídeo com IA" },
  { to: "/import-subtitle", icon: Subtitles, label: "Legendar Vídeo" },
  { to: "/automations", icon: Zap, label: "Automações" },
  { to: "/design-tools", icon: Palette, label: "Design Tools" },
  { to: "/settings", icon: Settings, label: "Configurações" },
];

export default function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Sidebar */}
      <aside
        className={`${
          collapsed ? "w-16" : "w-60"
        } flex flex-col border-r border-border bg-sidebar transition-all duration-300 shrink-0`}
      >
        {/* Logo */}
        <div className="flex items-center gap-2 px-4 h-16 border-b border-border">
          <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center shrink-0">
            <Zap className="w-4 h-4 text-primary-foreground" />
          </div>
          {!collapsed && (
            <span className="text-lg font-bold tracking-tight text-gradient-primary">
              PostMulti IA
            </span>
          )}
        </div>

        {/* Nav */}
        <nav className="flex-1 py-4 space-y-1 px-2">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-200 ${
                  isActive
                    ? "bg-primary/10 text-primary glow-primary"
                    : "text-muted-foreground hover:text-foreground hover:bg-accent"
                }`
              }
            >
              <item.icon className="w-5 h-5 shrink-0" />
              {!collapsed && <span>{item.label}</span>}
            </NavLink>
          ))}
        </nav>

        {/* Collapse toggle */}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="flex items-center justify-center h-12 border-t border-border text-muted-foreground hover:text-foreground transition-colors"
        >
          {collapsed ? <Menu className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </aside>

      {/* Main */}
      <main className="flex-1 overflow-y-auto">
        <Outlet />
      </main>

      <MaxFloatingChat />
    </div>
  );
}
