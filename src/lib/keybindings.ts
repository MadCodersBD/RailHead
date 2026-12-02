import type { ViewId } from "@/types/ipc";

export const VIEW_SHORTCUTS: Record<string, ViewId> = {
  "1": "history",
  "2": "changes",
  "3": "actions",
  "4": "releases",
  "5": "merge",
};

export interface PaletteAction {
  id: string;
  label: string;
  category: "Navigation" | "Repository" | "Git" | "Branch" | "Actions" | "Releases" | "Workbench";
  shortcut?: string;
  keywords?: string;
  run: () => void | Promise<unknown>;
}
