import { create } from "zustand";

import { isElectron } from "../env";
import {
  createPopoutContainer,
  makeNodesWithThisDocument,
  mirrorDocumentStyles,
  stylesLoaded,
  trackWindowButtons,
} from "../threadPopoutStore";

export interface AppPopout {
  readonly extensionId: string;
  readonly name: string;
  readonly title: string;
  readonly window: Window;
  readonly content: HTMLElement;
  readonly popups: HTMLElement;
  readonly stopMirroringStyles: () => void;
}

export const useAppPopoutStore = create<{
  readonly popouts: ReadonlyArray<AppPopout>;
}>(() => ({ popouts: [] }));

export const appPopoutsSupported = isElectron;

let openedAppPopouts = 0;
const openingExtensionIds = new Set<string>();
const cancelPendingOpens = new Set<() => void>();

function findAppPopout(extensionId: string): AppPopout | undefined {
  return useAppPopoutStore.getState().popouts.find((entry) => entry.extensionId === extensionId);
}

/** Updates an open pop-out window's OS title without mutating props in React render/effects. */
export function setAppPopoutTitle(extensionId: string, title: string): void {
  const popout = findAppPopout(extensionId);
  if (popout && !popout.window.closed && popout.window.document.title !== title) {
    popout.window.document.title = title;
  }
}

/** Raises an already-open app window and returns true when one exists. */
export function revealAppPopout(extensionId: string): boolean {
  const popout = findAppPopout(extensionId);
  if (popout && !popout.window.closed) {
    void window.desktopBridge?.revealThreadPopout(popout.name);
    return true;
  }
  return false;
}

/** Closes one popped-out app window. */
export function closeAppPopout(extensionId: string): void {
  const popout = findAppPopout(extensionId);
  if (!popout) return;
  useAppPopoutStore.setState((state) => ({
    popouts: state.popouts.filter((entry) => entry !== popout),
  }));
  popout.stopMirroringStyles();
  if (!popout.window.closed) popout.window.close();
}

/** Closes every popped-out app window (e.g. when the host unmounts). */
export function closeAllAppPopouts(): void {
  for (const cancel of cancelPendingOpens) cancel();
  for (const popout of useAppPopoutStore.getState().popouts) {
    closeAppPopout(popout.extensionId);
  }
}

/** Opens an installed Sandbox mini-app inside its own lightweight native Electron window. */
export async function openAppPopout(extensionId: string, title?: string): Promise<boolean> {
  if (revealAppPopout(extensionId)) return true;
  if (openingExtensionIds.has(extensionId)) return true;
  openingExtensionIds.add(extensionId);

  let cancelled = false;
  let pending: { readonly window: Window; readonly stopMirroringStyles: () => void } | null = null;
  const cancel = () => {
    cancelled = true;
    pending?.window.close();
  };
  cancelPendingOpens.add(cancel);

  try {
    openedAppPopouts += 1;
    const name = `t3-app-popout:${openedAppPopouts}`;
    await window.desktopBridge?.allowThreadPopout(name);
    if (cancelled) return true;

    const child = window.open("about:blank", name, "popup");
    if (child === null) return false;

    const resolvedTitle = title?.trim() || extensionId;
    child.document.title = resolvedTitle;
    makeNodesWithThisDocument(child.document);
    const stopMirroringDocument = mirrorDocumentStyles(child.document);
    const stopTrackingWindowButtons = trackWindowButtons(child.document, name);
    const stopMirroringStyles = () => {
      stopMirroringDocument();
      stopTrackingWindowButtons();
    };
    pending = { window: child, stopMirroringStyles };

    const closed = new Promise<"closed">((resolve) => {
      child.addEventListener("pagehide", () => resolve("closed"), { once: true });
    });
    const ready = await Promise.race([stylesLoaded(child.document), closed]);
    if (ready === "closed" || cancelled || child.closed) return true;

    const popout: AppPopout = {
      extensionId,
      name,
      title: resolvedTitle,
      window: child,
      content: createPopoutContainer(child.document),
      popups: createPopoutContainer(child.document),
      stopMirroringStyles,
    };
    child.addEventListener("pagehide", () => closeAppPopout(extensionId));
    useAppPopoutStore.setState((state) => ({
      popouts: [...state.popouts.filter((entry) => entry.extensionId !== extensionId), popout],
    }));
    pending = null;
    return true;
  } finally {
    pending?.stopMirroringStyles();
    pending?.window.close();
    openingExtensionIds.delete(extensionId);
    cancelPendingOpens.delete(cancel);
  }
}
