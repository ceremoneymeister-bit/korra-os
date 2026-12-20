"use client";

import { useBranding } from "@/components/branding/branding-provider";
import { APP_NAME } from "@/lib/constants";
import {
  KORRA_ICON_URI,
  KORRA_PATHS,
  KORRA_WORDMARK_HEIGHT,
  KORRA_WORDMARK_WIDTH,
  OS_PATHS,
} from "@/lib/korra-logo";
import { cn } from "@/lib/utils";

/**
 * The deployment's mark: an uploaded image, or the built-in glyph.
 *
 * One component for both, because every place that draws the mark has to answer
 * the same question and would otherwise answer it differently - which is how the
 * sign-in header and the sidebar end up disagreeing about whether this
 * installation has a logo.
 *
 * `alt` is empty on purpose. The mark always sits beside the name in text, so
 * describing it again is a screen reader saying the product twice; the wrapper
 * that has no visible name passes its own label instead.
 */
export function BrandMark({ className, size = 24 }: { className?: string; size?: number }) {
  const { appName, logoUrl } = useBranding();

  if (logoUrl) {
    return (
      // An operator's upload, served through this app's proxy from bytes the API
      // holds. `next/image` would need the route in `remotePatterns` and would
      // re-encode a wordmark it has no size to optimise for.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logoUrl}
        alt=""
        width={size}
        height={size}
        // `object-contain`: an operator's wordmark is rarely square, and cropping
        // somebody's logo to a circle is not a decision this component gets to make.
        className={cn("shrink-0 rounded-md object-contain", className)}
        style={{ width: size, height: size }}
        data-testid="brand-logo"
      />
    );
  }

  // The AgenticOS character, drawn twice - for a light and a dark surface - and
  // shown by the console's theme. Data URIs from `brand/`, the same drawings the
  // favicon and the docs read.
  const glyph = (src: string, tone: "light" | "dark") => (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={tone}
      src={src}
      alt=""
      aria-hidden
      title={appName}
      width={size}
      height={size}
      className={cn("shrink-0", tone === "light" ? "brand-on-light" : "brand-on-dark", className)}
      style={{ width: size, height: size }}
      data-testid={tone === "light" ? "brand-glyph" : "brand-glyph-dark"}
    />
  );
  return (
    <>
      {glyph(KORRA_ICON_URI, "light")}
      {glyph(KORRA_ICON_URI, "dark")}
    </>
  );
}

/**
 * The full AgenticOS logo - the character as the name's first letter - for the
 * built-in identity where there is room for it. A deployment with its own name or
 * logo keeps its mark beside its name instead.
 */
export function BrandWordmark({ height = 20, className }: { height?: number; className?: string }) {
  const width = Math.round((height * KORRA_WORDMARK_WIDTH) / KORRA_WORDMARK_HEIGHT);
  return (
    <svg
      role="img"
      aria-label={APP_NAME}
      data-testid="brand-wordmark"
      viewBox={`0 0 ${KORRA_WORDMARK_WIDTH} ${KORRA_WORDMARK_HEIGHT}`}
      width={width}
      height={height}
      className={cn("text-foreground block shrink-0 fill-current", className)}
    >
      {KORRA_PATHS.map((path) => (
        <path key={path} d={path} />
      ))}
      <g className="fill-brand">
        {OS_PATHS.map((path) => (
          <path key={path} d={path} />
        ))}
      </g>
    </svg>
  );
}

/** Use the full wordmark in headers and respect an operator's custom identity. */
export function BrandIdentity({
  size = 24,
  wordmarkWidth = 136,
}: {
  size?: number;
  wordmarkWidth?: number;
}) {
  const { appName, logoUrl } = useBranding();

  if (logoUrl || appName !== APP_NAME) {
    return (
      <>
        <BrandMark size={size} />
        {appName}
      </>
    );
  }

  return (
    <svg
      role="img"
      aria-label={appName}
      viewBox={`0 0 ${KORRA_WORDMARK_WIDTH} ${KORRA_WORDMARK_HEIGHT}`}
      width={wordmarkWidth}
      height={(wordmarkWidth * KORRA_WORDMARK_HEIGHT) / KORRA_WORDMARK_WIDTH}
      className="text-foreground block h-auto max-w-full fill-current"
    >
      {KORRA_PATHS.map((path) => (
        <path key={path} d={path} />
      ))}
      <g className="fill-brand">
        {OS_PATHS.map((path) => (
          <path key={path} d={path} />
        ))}
      </g>
    </svg>
  );
}
