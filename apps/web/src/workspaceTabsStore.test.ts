import { beforeEach, describe, expect, it } from "vite-plus/test";

import { DEFAULT_SPACE_ID, setActiveSpaceId, useSpacesStore } from "./spacesStore";
import {
  WORKSPACE_TABS_STORAGE_KEY,
  activateWorkspaceTab,
  closeSplitBrowser,
  closeWorkspaceTab,
  openBrowserTab,
  pinPreviewUrlAcrossThreads,
  registerSplitBrowserHost,
  setBrowserTabPreviewId,
  setSplitBrowserFocused,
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
      splitBrowserTabId: null,
      splitBrowserFocused: false,
      splitBrowserHostCount: 0,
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
          pinnedWebApps: [],
        },
      ],
    }));
    setActiveSpaceId(otherSpaceId);

    const spaceB = openBrowserTab({ url: "https://excel.office.com", title: "Excel" });
    expect(useWorkspaceTabsStore.getState().tabs.some((t) => t.id === spaceB.id)).toBe(true);
    expect(useWorkspaceTabsStore.getState().tabs.some((t) => t.id === spaceA.id)).toBe(false);
  });

  it("pins a preview URL across threads and tracks thread right-panel host registration", () => {
    const tab = pinPreviewUrlAcrossThreads({
      url: "http://localhost:5173",
      title: "My App",
    });
    expect(tab.kind).toBe("browser");
    expect(useWorkspaceTabsStore.getState().activeTabId).toBe("home");
    expect(useWorkspaceTabsStore.getState().splitBrowserTabId).toBe(tab.id);
    expect(useWorkspaceTabsStore.getState().splitBrowserFocused).toBe(true);

    const unregister = registerSplitBrowserHost();
    expect(useWorkspaceTabsStore.getState().splitBrowserHostCount).toBe(1);

    setSplitBrowserFocused(false);
    expect(useWorkspaceTabsStore.getState().splitBrowserFocused).toBe(false);

    unregister();
    expect(useWorkspaceTabsStore.getState().splitBrowserHostCount).toBe(0);

    closeSplitBrowser();
    expect(useWorkspaceTabsStore.getState().splitBrowserTabId).toBeNull();
    expect(useWorkspaceTabsStore.getState().splitBrowserFocused).toBe(false);
  });
});
