import { create } from "zustand";

export type WorkspaceTabKind = "home" | "app" | "chat" | "page";

export interface WorkspaceTab {
  readonly id: string;
  readonly kind: WorkspaceTabKind;
  readonly title: string;
  readonly route: string;
  readonly workspaceMode: string;
  readonly extensionId?: string;
  readonly pinned?: boolean;
}

const HOME_TAB: WorkspaceTab = {
  id: "home",
  kind: "home",
  title: "Home",
  route: "/",
  workspaceMode: "code",
  pinned: true,
};

interface WorkspaceTabsState {
  readonly tabs: ReadonlyArray<WorkspaceTab>;
  readonly activeTabId: string;
}

export const useWorkspaceTabsStore = create<WorkspaceTabsState>(() => ({
  tabs: [HOME_TAB],
  activeTabId: HOME_TAB.id,
}));

export function upsertAndActivateWorkspaceTab(tab: WorkspaceTab): void {
  useWorkspaceTabsStore.setState((state) => {
    const existingIndex = state.tabs.findIndex((entry) => entry.id === tab.id);
    if (existingIndex === -1) {
      return {
        tabs: [...state.tabs, tab],
        activeTabId: tab.id,
      };
    }
    const existing = state.tabs[existingIndex]!;
    if (
      existing.title === tab.title &&
      existing.route === tab.route &&
      existing.workspaceMode === tab.workspaceMode &&
      existing.extensionId === tab.extensionId
    ) {
      return state.activeTabId === tab.id ? state : { ...state, activeTabId: tab.id };
    }
    const nextTabs = [...state.tabs];
    nextTabs[existingIndex] = { ...existing, ...tab };
    return {
      tabs: nextTabs,
      activeTabId: tab.id,
    };
  });
}

export function closeWorkspaceTab(tabId: string): WorkspaceTab | null {
  let fallbackTab: WorkspaceTab | null = null;
  useWorkspaceTabsStore.setState((state) => {
    const index = state.tabs.findIndex((entry) => entry.id === tabId);
    if (index === -1 || state.tabs[index]?.pinned) {
      return state;
    }
    const nextTabs = state.tabs.filter((entry) => entry.id !== tabId);
    if (state.activeTabId !== tabId) {
      return { ...state, tabs: nextTabs };
    }
    const nextActive = nextTabs[Math.min(index, nextTabs.length - 1)] ?? HOME_TAB;
    fallbackTab = nextActive;
    return {
      tabs: nextTabs,
      activeTabId: nextActive.id,
    };
  });
  return fallbackTab;
}
