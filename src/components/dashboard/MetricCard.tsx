import { LucideIcon } from "lucide-react";
import SparklineChart from "./SparklineChart";

interface MetricCardProps {
  icon: LucideIcon;
  label: string;
  value: string;
  change: number;
  color: string; // hex color
  sparkData: number[];
}

export default function MetricCard({ icon: Icon, label, value, change, color, sparkData }: MetricCardProps) {
  const isPositive = change >= 0;

  return (
    <div
      className="glass rounded-xl p-5 transition-all duration-300 hover:scale-[1.02] relative overflow-hidden"
      style={{ boxShadow: `0 0 24px ${color}15, 0 0 48px ${color}08` }}
    >
      <div className="flex items-start justify-between mb-3">
        <div
          className="w-10 h-10 rounded-lg flex items-center justify-center"
          style={{ backgroundColor: color + "18", color }}
        >
          <Icon className="w-5 h-5" />
        </div>
        <span
          className={`text-xs font-semibold px-2 py-1 rounded-full ${
            isPositive
              ? "bg-[hsl(145_63%_49%/0.12)] text-[hsl(145,63%,49%)]"
              : "bg-[hsl(0_84%_60%/0.12)] text-[hsl(0,84%,60%)]"
          }`}
        >
          {isPositive ? "+" : ""}{change}%
        </span>
      </div>
      <p className="text-[28px] font-bold text-foreground leading-tight animate-count-up">
        {value}
      </p>
      <p className="text-sm text-muted-foreground mt-1 mb-3">{label}</p>
      <div className="h-8">
        <SparklineChart data={sparkData} color={color} height={32} />
      </div>
    </div>
  );
}
