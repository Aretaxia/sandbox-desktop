import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { ScopedProjectRef } from "@t3tools/contracts";

import { openCommandPalette } from "../commandPaletteBus";
import { setWorkspaceMode } from "../extensions/extensionRuntime";
import { useProjects } from "../state/entities";
import { useConnectedEnvironmentIds, usePrimaryEnvironmentId } from "../state/environments";
import { useVisibleThreadShells } from "../state/entities";
import { sortScopedProjectsForSidebar } from "../components/Sidebar.logic";
import { useNewThreadHandler } from "./useHandleNewThread";
import { useScratchProject } from "./useScratchProject";

export function useStartGeneralChat() {
  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const connected = useConnectedEnvironmentIds();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const handleNewThread = useNewThreadHandler();
  const { scratchEnvironmentId, openScratchProject } = useScratchProject();

  return async (options?: {
    readonly prompt?: string;
    readonly preferredProjectRef?: ScopedProjectRef | null;
  }): Promise<boolean> => {
    setWorkspaceMode("code");
    const trimmedPrompt = options?.prompt?.trim();
    const threadOptions = trimmedPrompt ? { prompt: trimmedPrompt } : undefined;

    if (options?.preferredProjectRef) {
      const opened = await handleNewThread(options.preferredProjectRef, threadOptions);
      if (opened !== null) return true;
    }

    const scratchEnvId = scratchEnvironmentId(primaryEnvironmentId);
    if (scratchEnvId !== null) {
      const scratchProject = await openScratchProject(scratchEnvId);
      if (scratchProject !== null) {
        const opened = await handleNewThread(
          scopeProjectRef(scratchProject.environmentId, scratchProject.id),
          threadOptions,
        );
        if (opened !== null) return true;
      }
    }

    const activeProjects = projects.filter((project) => project.archivedAt == null);
    const sortedProjects = sortScopedProjectsForSidebar(activeProjects, threads, "updated_at");
    const fallbackProject =
      sortedProjects.find((project) => connected.includes(project.environmentId)) ??
      sortedProjects[0] ??
      null;
    if (fallbackProject !== null) {
      const opened = await handleNewThread(
        scopeProjectRef(fallbackProject.environmentId, fallbackProject.id),
        threadOptions,
      );
      if (opened !== null) return true;
    }

    openCommandPalette({ open: "add-project" });
    return false;
  };
}
