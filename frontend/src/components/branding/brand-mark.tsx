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

  return (
    // The same data URI is used by the favicon and the installed web app.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={KORRA_ICON_URI}
      alt=""
      aria-hidden
      title={appName}
      width={size}
      height={size}
      className={cn("shrink-0", className)}
      style={{ width: size, height: size }}
      data-testid="brand-glyph"
    />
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
