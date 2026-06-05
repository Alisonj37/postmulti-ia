interface PlatformIconProps {
  platform: string;
  size?: number;
  className?: string;
}

const PLATFORM_CONFIG: Record<string, { bg: string; label: string; letter: string }> = {
  instagram:      { bg: "linear-gradient(135deg, #E1306C, #833AB4)", label: "Instagram",    letter: "IG" },
  facebook:       { bg: "linear-gradient(135deg, #1877F2, #0A58CA)", label: "Facebook",     letter: "FB" },
  tiktok:         { bg: "linear-gradient(135deg, #010101, #69C9D0)", label: "TikTok",       letter: "TK" },
  linkedin:       { bg: "linear-gradient(135deg, #0077B5, #00A0DC)", label: "LinkedIn",     letter: "LI" },
  youtube:        { bg: "linear-gradient(135deg, #FF0000, #CC0000)", label: "YouTube",      letter: "YT" },
  twitter:        { bg: "linear-gradient(135deg, #1DA1F2, #0d8bd9)", label: "X (Twitter)",  letter: "X"  },
  pinterest:      { bg: "linear-gradient(135deg, #E60023, #ad081b)", label: "Pinterest",    letter: "PI" },
  reddit:         { bg: "linear-gradient(135deg, #FF4500, #cc3700)", label: "Reddit",       letter: "RD" },
  bluesky:        { bg: "linear-gradient(135deg, #0085ff, #0066cc)", label: "Bluesky",      letter: "BS" },
  threads:        { bg: "linear-gradient(135deg, #1C1C1C, #444444)", label: "Threads",      letter: "TH" },
  telegram:       { bg: "linear-gradient(135deg, #26A5E4, #1a82b5)", label: "Telegram",     letter: "TG" },
  snapchat:       { bg: "linear-gradient(135deg, #FFFC00, #e6e300)", label: "Snapchat",     letter: "SC" },
  googlebusiness: { bg: "linear-gradient(135deg, #34A853, #0F9D58)", label: "Google",       letter: "GB" },
};

export default function PlatformIcon({ platform, size = 36, className = "" }: PlatformIconProps) {
  const key = platform.toLowerCase();
  const config = PLATFORM_CONFIG[key] ?? {
    bg: "var(--bg-hover)",
    label: platform,
    letter: platform.slice(0, 2).toUpperCase(),
  };

  return (
    <div
      role="img"
      aria-label={config.label}
      title={config.label}
      className={`inline-flex items-center justify-center font-bold text-white shrink-0 ${className}`}
      style={{
        width: size,
        height: size,
        background: config.bg,
        borderRadius: size >= 32 ? 10 : 8,
        fontSize: Math.max(10, Math.round(size * 0.36)),
        letterSpacing: "0.02em",
        boxShadow: "0 2px 8px rgba(0,0,0,0.25)",
      }}
    >
      {config.letter}
    </div>
  );
}
