import { Navigate, Outlet } from "react-router-dom";
import { useAuthContext } from "@/contexts/AuthContext";
import { Loader2 } from "lucide-react";

export default function ProtectedRoute() {
  const { loading, authed } = useAuthContext();

  if (loading) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center gap-3"
        style={{ background: "var(--bg-base)" }}
      >
        <Loader2 className="w-8 h-8 animate-spin" style={{ color: "var(--accent-primary)" }} />
        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>Carregando...</p>
      </div>
    );
  }

  if (!authed) return <Navigate to="/login" replace />;

  return <Outlet />;
}
