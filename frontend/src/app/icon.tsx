import { ImageResponse } from "next/og";

import { KORRA_ICON_URI } from "@/lib/korra-logo";

/** Browser tab icon, at 32 × 32. */
export const size = { width: 32, height: 32 };
export const contentType = "image/png";
export const dynamic = "force-static";

export default function Icon() {
  return new ImageResponse(<img src={KORRA_ICON_URI} alt="" width={32} height={32} />, { ...size });
}
