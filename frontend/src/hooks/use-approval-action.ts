"use client";

import { useLocale, useTranslations } from "next-intl";
import { korraAction } from "@/lib/korra-approval";
import { useCallback } from "react";

import { serviceAction } from "@/lib/approval-view";
import { toolEntry, toolLabel } from "@/lib/tool-catalog";
import { titleWords } from "@/lib/tool-steps";

/** The action an approval would perform, as a translated display label. */
export function useActionPhrase(): (toolName: string) => string {
  const locale = useLocale();
  const t = useTranslations("pages.runs");
  const tTools = useTranslations("chat.tools");
  return useCallback(
    (toolName: string) => {
      const label = locale === "ru" ? korraAction(toolName) : undefined;
      if (label) return label;
      const { service, action } = serviceAction(toolName, toolEntry(toolName) !== null);
      return service === null
        ? toolLabel(toolName, tTools)
        : t("actionInService", { action, service: titleWords(service) });
    },
    [t, tTools, locale],
  );
}
