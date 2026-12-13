import { useAppStore } from "@/stores/appStore";
import { en } from "./en";
import { vi } from "./vi";

export type Language = "vi" | "en";

const dictionaries = { vi, en } as const;

export function useT() {
  const language = useAppStore((state) => state.language);
  return dictionaries[language];
}
