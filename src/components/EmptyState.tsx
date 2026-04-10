import mascot from "@/assets/octopus-mascot.png";

interface EmptyStateProps {
  title: string;
  description: string;
}

export default function EmptyState({ title, description }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <img
        src={mascot}
        alt="Mascote PostMulti"
        className="w-40 h-40 animate-float mb-6 opacity-80"
        loading="lazy"
        width={160}
        height={160}
      />
      <h3 className="text-xl font-bold text-foreground mb-2">{title}</h3>
      <p className="text-muted-foreground max-w-sm">{description}</p>
    </div>
  );
}
