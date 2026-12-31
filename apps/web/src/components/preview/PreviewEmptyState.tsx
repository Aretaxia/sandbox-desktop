import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { MergedProjectDevServer } from "@t3tools/client-runtime/preview/dev-servers";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { parseUrl } from "@t3tools/shared/url";
import { T, useGT, useMessages } from "gt-react";
import { FolderCode, Globe, History, RadioTower } from "lucide-react";

import type { BrowserHistoryEntry } from "~/browserHistoryStore";
import { Empty, EmptyDescription, EmptyMedia, EmptyTitle } from "~/components/ui/empty";
import { toastManager } from "~/components/ui/toast";
import { DiscoveryList } from "../ui/discovery-list";

import { PreviewLocalServerCard, PreviewProjectServerCard } from "./PreviewLocalServerCard";
import { PreviewRecentUrlCard } from "./PreviewRecentUrlCard";
import { useProjectDevServers } from "./useProjectDevServers";

interface Props {
  threadRef: ScopedThreadRef;
  environmentId: EnvironmentId;
  configuredUrls?: ReadonlyArray<string> | undefined;
  recentEntries: ReadonlyArray<BrowserHistoryEntry>;
  onRemoveRecent: (url: string) => void;
  onOpenUrl: (url: string) => void;
  openDisabled: boolean;
}

export function PreviewEmptyState({
  threadRef,
  environmentId,
  configuredUrls,
  recentEntries,
  onRemoveRecent,
  onOpenUrl,
  openDisabled,
}: Props) {
  const gt = useGT();
  const messages = useMessages();
  const { projectServers, otherPorts, busyProjectId, startAndResolveUrl, stop } =
    useProjectDevServers({
      environmentId,
      configuredUrls,
    });
  const recents: BrowserHistoryEntry[] = [];
  for (const entry of recentEntries) {
    if (parseUrl(entry.url) !== null) recents.push(entry);
    if (recents.length === 8) break;
  }

  const handleOpenProjectServer = async (server: MergedProjectDevServer) => {
    if (server.status === "ready" && (server.requestedUrl || server.url)) {
      onOpenUrl(server.requestedUrl ?? server.url!);
      return;
    }
    try {
      const url = await startAndResolveUrl(server);
      onOpenUrl(url);
    } catch (error) {
      toastManager.add({
        type: "error",
        title: gt`Could not start dev server`,
        description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
      });
    }
  };

  const handleStopProjectServer = async (server: MergedProjectDevServer) => {
    try {
      await stop(server.projectId);
    } catch (error) {
      toastManager.add({
        type: "error",
        title: gt`Could not stop dev server`,
        description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
      });
    }
  };

  if (projectServers.length === 0 && otherPorts.length === 0 && recents.length === 0) {
    return (
      <Empty>
        <EmptyMedia variant="icon">
          <Globe className="size-4.5 text-muted-foreground" />
        </EmptyMedia>
        <EmptyTitle>
          <T>No preview yet</T>
        </EmptyTitle>
        <EmptyDescription>
          <T>
            Type a URL above, or run a dev script. Local servers this thread starts will show up
            here automatically.
          </T>
        </EmptyDescription>
      </Empty>
    );
  }

  return (
    <div className="scrollbar-gutter-both flex h-full min-h-0 overflow-y-auto px-5 py-8">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
        {projectServers.length > 0 ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <FolderCode className="size-4 shrink-0" />
              <h2 className="font-medium">
                <T>Project dev servers</T>
              </h2>
            </div>
            <DiscoveryList>
              {projectServers.map((server) => (
                <PreviewProjectServerCard
                  key={server.projectId}
                  server={server}
                  busy={busyProjectId === server.projectId || server.status === "starting"}
                  disabled={openDisabled}
                  onOpen={() => void handleOpenProjectServer(server)}
                  onStop={() => void handleStopProjectServer(server)}
                />
              ))}
            </DiscoveryList>
          </div>
        ) : null}
        {recents.length > 0 ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <History className="size-4 shrink-0" />
              <h2 className="font-medium">
                <T>Recently used</T>
              </h2>
            </div>
            <DiscoveryList>
              {recents.map((entry) => (
                <PreviewRecentUrlCard
                  key={entry.url}
                  threadRef={threadRef}
                  entry={entry}
                  disabled={openDisabled}
                  onOpen={() => onOpenUrl(entry.url)}
                  onRemove={() => onRemoveRecent(entry.url)}
                />
              ))}
            </DiscoveryList>
          </div>
        ) : null}
        {otherPorts.length > 0 ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <RadioTower className="size-4 shrink-0" />
              <h2 className="font-medium">
                <T>Local servers</T>
              </h2>
            </div>
            <DiscoveryList>
              {otherPorts.map((server) => (
                <PreviewLocalServerCard
                  key={`${server.host}:${server.port}`}
                  threadRef={threadRef}
                  server={server}
                  disabled={openDisabled}
                  onOpen={() => onOpenUrl(server.requestedUrl)}
                />
              ))}
            </DiscoveryList>
            <p className="px-1 text-xs text-muted-foreground">
              <T>Select a live local server to open it in this browser tab.</T>
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
