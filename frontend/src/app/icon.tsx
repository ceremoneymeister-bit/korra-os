import { ImageResponse } from "next/og";

import { KORRA_ICON_URI } from "@/lib/korra-logo";

/** Dynamic favicon - the AgenticOS mark, which is its own tile. Renders at 32x32. */
export const size = { width: 32, height: 32 };
export const contentType = "image/png";
export const dynamic = "force-static";

export default function Icon() {
  return new ImageResponse(<img src={KORRA_ICON_URI} alt="" width={32} height={32} />, { ...size });
}
