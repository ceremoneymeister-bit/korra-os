"use client";

import { AuthPanel } from "@/components/auth/auth-panel";
import { BrandIdentity } from "@/components/branding/brand-mark";
import { AuthServerSwitch } from "@/components/mobile/auth-server-switch";
import { NativeChrome } from "@/components/mobile/native-chrome";
import { useOnScreenKeyboard } from "@/hooks/use-on-screen-keyboard";
import { useShell } from "@/hooks/use-shell";

/**
 * Sign in, sign up, and the password and magic-link pages around them.
 *
 * A narrow form column, vertically centred, and beside it on wide screens a
 * quiet panel showing what the product joins up. The static mark does not
 * suggest that authentication is already loading. The form remains the only
 * primary task: the panel is decoration and hidden from assistive technology.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const shell = useShell();
  useOnScreenKeyboard();

  return (
    <div className="bg-card text-foreground grid h-[calc(var(--app-height,100dvh)-var(--shell-inset-top,0px))] lg:grid-cols-[minmax(26rem,1fr)_minmax(0,2fr)]">
      <main
        id="main"
        className="flex min-h-0 flex-col overflow-y-auto pb-[var(--safe-bottom)] max-md:pb-[max(var(--safe-bottom),var(--cookie-banner-height,0px))]"
      >
        {/* The desktop app's title bar on every width. Below `lg` it also names
            the product; beside the panel the mark sits over the form instead. */}
        <header
          data-auth-titlebar
          data-tauri-drag-region="deep"
          className="flex min-h-14 shrink-0 items-center justify-between gap-2 px-4 sm:px-10"
        >
          {/* Not a link: the root redirects straight back here, so a brand mark
              that navigates would be a no-op. */}
          <span className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight lg:hidden">
            <BrandIdentity size={20} />
          </span>
          <AuthServerSwitch />
        </header>
        <div className="flex flex-1 items-start justify-center px-6 pt-[clamp(1.25rem,8dvh,4rem)] pb-8 md:items-center md:px-10 md:pt-4 md:pb-14">
          <div className="w-full max-w-[22.5rem]">
            <span className="mb-6 hidden min-h-10 items-center gap-2 font-semibold lg:flex">
              <BrandIdentity size={28} wordmarkWidth={184} />
            </span>
            {children}
          </div>
        </div>
      </main>

      <AuthPanel />
      {shell?.platform === "ios" && <NativeChrome />}
    </div>
  );
}
