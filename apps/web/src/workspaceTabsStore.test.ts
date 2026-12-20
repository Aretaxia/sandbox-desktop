import { beforeEach, describe, expect, it } from "vite-plus/test";

import { DEFAULT_SPACE_ID, setActiveSpaceId, useSpacesStore } from "./spacesStore";
import {
  WORKSPACE_TABS_STORAGE_KEY,
  activateWorkspaceTab,
  closeWorkspaceTab,
  openBrowserTab,
  setBrowserTabPreviewId,
  useWorkspaceTabsStore,
} from "./workspaceTabsStore";

describe("workspaceTabsStore browser tabs", () => {
  beforeEach(() => {
    globalThis.localStorage?.removeItem(WORKSPACE_TABS_STORAGE_KEY);
    setActiveSpaceId(DEFAULT_SPACE_ID);
    const home = {
      id: "home",
      kind: "home" as const,
      title: "Home",
      route: "/",
      workspaceMode: "code",
      pinned: true,
    };
    useWorkspaceTabsStore.setState({
      bySpaceId: {
        [DEFAULT_SPACE_ID]: { tabs: [home], activeTabId: "home" },
      },
      tabs: [home],
      activeTabId: "home",
    });
  });

  it("opens, activates, updates previewTabId, and closes a browser tab", () => {
    const tab = openBrowserTab({ url: "https://www.spotify.com/open" });
    expect(tab.kind).toBe("browser");
    expect(tab.title).toBe("spotify.com");
    expect(tab.url).toBe("https://www.spotify.com/open");
    expect(useWorkspaceTabsStore.getState().activeTabId).toBe(tab.id);

    setBrowserTabPreviewId(tab.id, "preview-tab-42");
    const updated = useWorkspaceTabsStore.getState().tabs.find((entry) => entry.id === tab.id);
    expect(updated?.previewTabId).toBe("preview-tab-42");

    activateWorkspaceTab("home");
    expect(useWorkspaceTabsStore.getState().activeTabId).toBe("home");

    activateWorkspaceTab(tab.id);
    expect(useWorkspaceTabsStore.getState().activeTabId).toBe(tab.id);

    const fallback = closeWorkspaceTab(tab.id);
    expect(fallback?.id).toBe("home");
    expect(useWorkspaceTabsStore.getState().tabs.some((entry) => entry.id === tab.id)).toBe(false);
  });

  it("isolates browser tabs per space bucket", () => {
    const spaceA = openBrowserTab({ url: "https://docs.google.com", title: "Google Docs" });
    const otherSpaceId = "space-work";
    useSpacesStore.setState((state) => ({
      ...state,
      spaces: [
        ...state.spaces.filter((s) => s.id !== otherSpaceId),
        {
          id: otherSpaceId,
          name: "Work",
          icon: "briefcase",
          accentColor: "blue",
          homeView: { kind: "default" },
          projectScope: { kind: "all" },
          appScope: { kind: "all" },
          threadScope: { kind: "by-space" },
          browserProfileId: null,
          pinnedItems: [],
        },
      ],
    }));
    setActiveSpaceId(otherSpaceId);

    const spaceB = openBrowserTab({ url: "https://excel.office.com", title: "Excel" });
    expect(useWorkspaceTabsStore.getState().tabs.some((t) => t.id === spaceB.id)).toBe(true);
    expect(useWorkspaceTabsStore.getState().tabs.some((t) => t.id === spaceA.id)).toBe(false);
  });
});
