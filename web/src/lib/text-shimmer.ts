import type { CSSProperties } from "react";

// Solid muted text with a gentle opacity pulse while work is in progress.
// The reduced-motion rule travels with the component so every consumer is
// covered. `!important` because the pulse is an inline style, which outranks
// a plain rule in a media query.
export const TEXT_SHIMMER_KEYFRAMES =
  "@keyframes beui-text-shimmer{0%,100%{opacity:1}50%{opacity:0.55}}" +
  "@media (prefers-reduced-motion: reduce){.beui-text-shimmer{animation:none !important}}";

export const TEXT_SHIMMER_CLASS_NAME = "beui-text-shimmer text-muted-foreground";

/** Solid foreground variant for text drawn in pieces. */
export const TEXT_SHIMMER_HIGHLIGHT_CLASS_NAME = "beui-text-shimmer text-foreground";

export function textShimmerStyle(duration: number): CSSProperties {
  return {
    animation: `beui-text-shimmer ${duration}s ease-in-out infinite`,
  };
}
