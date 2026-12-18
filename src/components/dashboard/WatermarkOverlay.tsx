"use client";

import * as React from "react";

export interface WatermarkOverlayProps {
  text?: string | null;
  timestamp?: string | null;
  /**
   * "adaptive" adjusts text tint between light and dark studio backgrounds.
   * "light" forces subtle dark slate ink for white 2D technical blueprints even in dark mode.
   */
  tone?: "adaptive" | "light";
}

export function WatermarkOverlay({
  text,
  timestamp,
  tone = "adaptive",
}: WatermarkOverlayProps) {
  const rawId = React.useId();

  if (!text) return null;

  const patternId = `kriya-wm-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const secondaryLine = timestamp
    ? `${timestamp} · NDA DILINDUNGI`
    : "NDA DILINDUNGI";

  const colorClass =
    tone === "light"
      ? "text-slate-900/[0.13]"
      : "text-slate-900/[0.12] dark:text-slate-100/[0.14]";

  return (
    <div
      aria-label="Watermark identitas"
      data-watermark={text}
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden select-none"
    >
      <span className="sr-only">
        {text}
        {timestamp ? ` · ${timestamp}` : ""}
      </span>
      <svg
        aria-hidden="true"
        className={`h-full w-full fill-current ${colorClass}`}
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern
            id={patternId}
            patternUnits="userSpaceOnUse"
            width="380"
            height="136"
            patternTransform="rotate(-22)"
          >
            <text
              x="14"
              y="34"
              fontSize="10.5"
              fontWeight="600"
              letterSpacing="0.04em"
              fontFamily="var(--font-sans), ui-sans-serif, system-ui, sans-serif"
            >
              {text}
            </text>
            <text
              x="14"
              y="50"
              fontSize="9"
              fontWeight="500"
              letterSpacing="0.06em"
              opacity="0.78"
              fontFamily="var(--font-sans), ui-sans-serif, system-ui, sans-serif"
            >
              {secondaryLine}
            </text>

            <text
              x="204"
              y="102"
              fontSize="10.5"
              fontWeight="600"
              letterSpacing="0.04em"
              fontFamily="var(--font-sans), ui-sans-serif, system-ui, sans-serif"
            >
              {text}
            </text>
            <text
              x="204"
              y="118"
              fontSize="9"
              fontWeight="500"
              letterSpacing="0.06em"
              opacity="0.78"
              fontFamily="var(--font-sans), ui-sans-serif, system-ui, sans-serif"
            >
              {secondaryLine}
            </text>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${patternId})`} />
      </svg>
    </div>
  );
}
