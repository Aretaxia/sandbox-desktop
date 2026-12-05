import { useSyncExternalStore } from 'react';

export type SandboxWorkspaceMode = 'code' | 'design';

let currentMode: SandboxWorkspaceMode = 'code';
const listeners = new Set<() => void>();

export function getDesignWorkspaceMode(): SandboxWorkspaceMode {
  return currentMode;
}

export function setDesignWorkspaceMode(next: SandboxWorkspaceMode): void {
  if (currentMode === next) return;
  currentMode = next;
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useDesignWorkspaceMode(): SandboxWorkspaceMode {
  return useSyncExternalStore(subscribe, getDesignWorkspaceMode, getDesignWorkspaceMode);
}
