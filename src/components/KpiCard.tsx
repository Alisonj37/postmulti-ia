import { useEffect, useState } from "react";
import { LucideIcon } from "lucide-react";

interface KpiCardProps {
  icon: LucideIcon;
  label: string;
  value: number | string;
  suffix?: string;
  change: number;
  color?: "primary" | "secondary";
}

export default function KpiCard({ icon: Icon, label, value, suffix = "", change, color = "primary" }: KpiCardProps) {
  const [display, setDisplay] = useState<string>(typeof value === "string" ? value : "0");

  useEffect(() => {
    if (typeof value === "string") {
      setDisplay(value);
      return;
    }
    if (value === 0) {
      setDisplay("0");
      return;
    }
    let start = 0;
    const duration = 1000;
    const step = value / (duration / 16);
    const timer = setInterval(() => {
      start += step;
      if (start >= value) {
        setDisplay(value.toLocaleString());
        clearInterval(timer);
      } else {
        setDisplay(Math.floor(start).toLocaleString());
      }
    }, 16);
    return () => clearInterval(timer);
  }, [value]);

  const isPositive = change >= 0;
  const glowClass = color === "primary" ? "glow-primary" : "glow-secondary";
  const iconBg = color === "primary" ? "bg-primary/10 text-primary" : "bg-secondary/10 text-secondary";

  return (
    <div className={`glass rounded-xl p-5 ${glowClass} transition-all duration-300 hover:scale-[1.02]`}>
      <div className="flex items-start justify-between mb-3">
        <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${iconBg}`}>
          <Icon className="w-5 h-5" />
        </div>
        <span
          className={`text-xs font-semibold px-2 py-1 rounded-full ${
            isPositive ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"
          }`}
        >
          {isPositive ? "+" : ""}{change}%
        </span>
      </div>
      <p className="text-2xl font-bold text-foreground animate-count-up">
        {display}{suffix}
      </p>
      <p className="text-sm text-muted-foreground mt-1">{label}</p>
    </div>
  );
}
