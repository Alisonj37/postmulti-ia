import { useNavigate } from "react-router-dom";
import mascot from "@/assets/octopus-mascot.png";

interface EmptyStateProps {
  title: string;
  description: string;
  ctaLabel?: string;
  ctaHref?: string;
  onCta?: () => void;
}

export default function EmptyState({ title, description, ctaLabel, ctaHref, onCta }: EmptyStateProps) {
  const navigate = useNavigate();

  const handleCta = () => {
    if (onCta) return onCta();
    if (ctaHref) navigate(ctaHref);
  };

  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
      <img
        src={mascot}
        alt="Mascote PostMulti"
        className="w-36 h-36 animate-float mb-6 opacity-90"
        loading="lazy"
        width={144}
        height={144}
      />
      <h3
        className="text-xl font-bold mb-2"
        style={{ fontFamily: "var(--font-display)", color: "var(--text-primary)" }}
      >
        {title}
      </h3>
      <p className="max-w-sm mb-6" style={{ color: "var(--text-secondary)" }}>
        {description}
      </p>
      {ctaLabel && (onCta || ctaHref) && (
        <button onClick={handleCta} className="btn-primary">
          {ctaLabel}
        </button>
      )}
    </div>
  );
}
