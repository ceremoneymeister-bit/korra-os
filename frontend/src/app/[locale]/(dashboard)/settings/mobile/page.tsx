// KORRA OS: managed web distribution
import { redirect } from "next/navigation";
import { ROUTES } from "@/lib/constants";

export default async function MobileRedirect({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  redirect(`/${encodeURIComponent(locale)}${ROUTES.SETTINGS_ACCOUNT}`);
}
