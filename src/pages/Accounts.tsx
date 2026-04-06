import { Check, Plus, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";

const accounts = [
  { name: "Instagram", icon: "📸", handle: "@multipost.ai", followers: "12.4K", connected: true, color: "from-pink-500 to-purple-500" },
  { name: "Facebook", icon: "📘", handle: "Multipost", followers: "8.2K", connected: true, color: "from-blue-600 to-blue-400" },
  { name: "TikTok", icon: "🎵", handle: "@multipost", followers: "25.1K", connected: true, color: "from-gray-700 to-gray-500" },
  { name: "LinkedIn", icon: "💼", handle: "Multipost Inc.", followers: "5.8K", connected: true, color: "from-blue-500 to-cyan-400" },
  { name: "YouTube", icon: "🎬", handle: "Multipost TV", followers: "3.2K", connected: true, color: "from-red-600 to-red-400" },
  { name: "X", icon: "✖", handle: "@multipost_ai", followers: "9.7K", connected: true, color: "from-gray-600 to-gray-400" },
  { name: "Pinterest", icon: "📌", handle: "multipost", followers: "2.1K", connected: false, color: "from-red-700 to-red-500" },
  { name: "Reddit", icon: "🤖", handle: "u/multipost", followers: "1.5K", connected: false, color: "from-orange-600 to-orange-400" },
  { name: "Discord", icon: "💬", handle: "Multipost Server", followers: "4.3K", connected: false, color: "from-indigo-600 to-indigo-400" },
  { name: "Threads", icon: "🧵", handle: "@multipost", followers: "6.9K", connected: false, color: "from-gray-500 to-gray-300" },
  { name: "Telegram", icon: "✈️", handle: "@multipost_bot", followers: "3.7K", connected: false, color: "from-sky-500 to-sky-300" },
];

export default function Accounts() {
  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Contas Conectadas</h1>
          <p className="text-muted-foreground text-sm">Gerencie suas redes sociais</p>
        </div>
        <Button className="bg-primary text-primary-foreground hover:bg-primary/90">
          <Plus className="w-4 h-4 mr-2" /> Conectar Conta
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {accounts.map((account) => (
          <div
            key={account.name}
            className="glass rounded-xl overflow-hidden hover:scale-[1.02] transition-all duration-300 group"
          >
            {/* Gradient header */}
            <div className={`h-16 bg-gradient-to-r ${account.color} opacity-80`} />

            <div className="p-4 -mt-6">
              <div className="w-12 h-12 rounded-xl bg-card border-2 border-border flex items-center justify-center text-2xl mb-3">
                {account.icon}
              </div>

              <div className="flex items-start justify-between">
                <div>
                  <h3 className="font-bold text-foreground">{account.name}</h3>
                  <p className="text-xs text-muted-foreground">{account.handle}</p>
                </div>
                {account.connected ? (
                  <span className="flex items-center gap-1 text-xs font-medium text-green-400 bg-green-500/10 px-2 py-1 rounded-full">
                    <Check className="w-3 h-3" /> Conectado
                  </span>
                ) : (
                  <Button size="sm" className="h-7 text-xs bg-primary text-primary-foreground hover:bg-primary/90">
                    Conectar
                  </Button>
                )}
              </div>

              <div className="flex items-center justify-between mt-4 pt-3 border-t border-border">
                <div>
                  <span className="text-sm font-bold text-foreground">{account.followers}</span>
                  <span className="text-xs text-muted-foreground ml-1">seguidores</span>
                </div>
                <button className="text-muted-foreground hover:text-primary transition-colors">
                  <ExternalLink className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
