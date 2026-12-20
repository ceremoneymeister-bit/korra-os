import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SuppressInstallPrompt } from "./install-prompt";
import SettingsMobile from "@/app/[locale]/(dashboard)/settings/mobile/page";
import PairMobile from "@/app/[locale]/auth/pair/page";
import { redirect } from "next/navigation";

vi.mock("next/navigation", () => ({ redirect: vi.fn(), usePathname: () => "/dashboard" }));

it("suppresses the browser invitation without mounting a banner or leaving a listener", () => {
  const view = render(<SuppressInstallPrompt />);
  const offer = () => window.dispatchEvent(new Event("beforeinstallprompt", { cancelable: true }));
  expect(offer()).toBe(false);
  expect(view.container).toBeEmptyDOMElement();
  view.unmount();
  expect(offer()).toBe(true);
});

it.each(["ru", "en"])("returns old phone URLs to the %s console", async (locale) => {
  const params = Promise.resolve({ locale });
  await SettingsMobile({ params });
  expect(redirect).toHaveBeenLastCalledWith(`/${locale}/settings/account`);
  await PairMobile({ params });
  expect(redirect).toHaveBeenLastCalledWith(`/${locale}/login`);
});
