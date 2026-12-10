import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { managedCapabilityDenial } from "@t3tools/client-runtime/contract-labels";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthAccessReadScope,
  AuthAccessWriteScope,
  AuthStandardClientScopes,
  type AdvertisedEndpoint,
  type AuthPairingCredentialResult,
  type EnvironmentId,
} from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import { CheckIcon, CopyIcon, QrCodeIcon, RefreshCwIcon, SmartphoneIcon } from "lucide-react";
import { T, useGT, useMessages, Var } from "gt-react";
import { useState } from "react";

import { usePrimaryCloudLinkState } from "~/cloud/cloudLinkState";
import { m as resolveMessage } from "~/i18n/messages";
import { authEnvironment } from "~/state/auth";
import { desktopNetworkAccessStateAtom } from "~/state/desktopNetworkAccess";
import { usePrimaryEnvironment } from "~/state/environments";
import { useManagedPolicy } from "~/state/managedPolicy";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentScope, useEnvironmentSessionState } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { useNowSecond } from "../../hooks/useNowSecond";
import { formatExpiresInLabel } from "../../timestampFormat";
import { ManagedControl } from "../ManagedPolicy";
import { Button } from "../ui/button";
import { QRCodeSvg } from "../ui/qr-code";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { describeConnectDeviceClient } from "./ConnectionsSettings.logic";
import {
  buildSandboxMobilePairingLinks,
  collectSandboxMobileRoutes,
  type SandboxMobileRouteKind,
} from "./pairingUrls";
import { SettingsRow, SettingsSection } from "./settingsLayout";

const EMPTY_ENDPOINTS: ReadonlyArray<AdvertisedEndpoint> = [];

function routeKindLabel(kind: SandboxMobileRouteKind, gt: ReturnType<typeof useGT>): string {
  switch (kind) {
    case "lan":
      return gt`Wi-Fi / LAN`;
    case "tailscale":
      return gt`Tailscale`;
    case "relay":
      return gt`Relay`;
  }
}

export function PairMobileCard() {
  const gt = useGT();
  const m = useMessages();
  const desktopBridge = window.desktopBridge;
  const primaryEnvironment = usePrimaryEnvironment();
  const environmentId: EnvironmentId | null = primaryEnvironment?.environmentId ?? null;
  const canReadAccess = useEnvironmentScope(environmentId, AuthAccessReadScope);
  const canWriteAccess = useEnvironmentScope(environmentId, AuthAccessWriteScope);
  const sessionState = useEnvironmentSessionState(environmentId);
  const currentScopes = sessionState.data?.authenticated
    ? (sessionState.data.permissions ?? sessionState.data.scopes ?? [])
    : [];
  const pairingDenial = managedCapabilityDenial(
    useManagedPolicy(environmentId),
    "remoteClients",
    m,
  );

  const networkAccess = useEnvironmentQuery(
    desktopBridge && environmentId !== null ? desktopNetworkAccessStateAtom : null,
    m,
  );
  const cloudLink = usePrimaryCloudLinkState();
  const accessChanges = useEnvironmentQuery(
    canReadAccess && environmentId !== null
      ? authEnvironment.accessChanges({ environmentId, input: null })
      : null,
    m,
  );

  const createPairingCredential = useAtomCommand(authEnvironment.createPairingCredential, {
    reportFailure: false,
  });
  const approveConnectDevice = useAtomCommand(authEnvironment.approveConnectDevice, {
    reportFailure: false,
  });
  const revokePairingLink = useAtomCommand(authEnvironment.revokePairingLink, {
    reportFailure: false,
  });

  const [created, setCreated] = useState<AuthPairingCredentialResult | null>(null);
  const [qrTarget, setQrTarget] = useState<"web" | "app">("web");
  const [isCreating, setIsCreating] = useState(false);
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [approvedLinkId, setApprovedLinkId] = useState<string | null>(null);
  const nowMs = useNowSecond();

  const { copyToClipboard, isCopied } = useCopyToClipboard<{ readonly label: string }>({
    onError: (error, { label }) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not copy ${{ label }}`,
          description: error.message,
        }),
      );
    },
  });

  if (environmentId === null || !canWriteAccess) {
    return null;
  }

  const endpoints = networkAccess.data?.advertisedEndpoints ?? EMPTY_ENDPOINTS;
  const routes = collectSandboxMobileRoutes({
    endpoints,
    tunnelHostname: cloudLink.data?.tunnelHostname ?? null,
  });

  const delegatableScopes = AuthStandardClientScopes.filter((scope) =>
    currentScopes.includes(scope),
  );

  const activeSnapshotLinks =
    accessChanges.data?.type === "snapshot" ? accessChanges.data.payload.pairingLinks : null;
  const matchingActiveLink =
    created && activeSnapshotLinks
      ? (activeSnapshotLinks.find((link) => link.id === created.id) ?? null)
      : null;
  const pendingApproval = matchingActiveLink?.connectDeviceRequest ?? null;
  const expiresAtIso = created ? DateTime.formatIso(created.expiresAt) : null;
  const expiresAtMs = created ? DateTime.toEpochMillis(created.expiresAt) : 0;
  const isExpired = created !== null && expiresAtMs <= nowMs;
  const isPaired =
    created !== null &&
    !isExpired &&
    approvedLinkId === created.id &&
    activeSnapshotLinks !== null &&
    matchingActiveLink === null;

  const pairingLinks =
    created !== null
      ? buildSandboxMobilePairingLinks({
          environmentId,
          label: primaryEnvironment?.label ?? gt`Sandbox Desktop`,
          credential: created.credential,
          routes,
        })
      : null;

  const activeQrUrl =
    pairingLinks !== null
      ? qrTarget === "web"
        ? pairingLinks.fallbackUrl
        : pairingLinks.deepLink
      : null;

  const handleGenerate = async () => {
    if (delegatableScopes.length === 0 || pairingDenial !== undefined) return;
    setIsCreating(true);
    setApprovedLinkId(null);
    const result = await createPairingCredential({
      environmentId,
      input: {
        label: gt`Sandbox Mobile`,
        scopes: delegatableScopes,
        requireApproval: true,
      },
    });
    if (result._tag === "Success") {
      setCreated(result.value);
    } else if (!isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not create mobile pairing code`,
          description:
            error instanceof Error
              ? (thrownErrorMessage(error, resolveMessage) ?? error.message)
              : gt`An error occurred.`,
        }),
      );
    }
    setIsCreating(false);
  };

  const handleApprove = async () => {
    if (!created) return;
    setApprovalBusy(true);
    const result = await approveConnectDevice({
      environmentId,
      input: { pairingLinkId: created.id },
    });
    if (result._tag === "Success") {
      setApprovedLinkId(created.id);
    } else if (!isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not approve the device`,
          description:
            error instanceof Error
              ? (thrownErrorMessage(error, resolveMessage) ?? error.message)
              : gt`An error occurred.`,
        }),
      );
    }
    setApprovalBusy(false);
  };

  const handleDeny = async () => {
    if (!created) return;
    setApprovalBusy(true);
    const result = await revokePairingLink({
      environmentId,
      input: { id: created.id },
    });
    if (result._tag === "Success") {
      setCreated(null);
      setApprovedLinkId(null);
    } else if (!isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not deny the device`,
          description:
            error instanceof Error
              ? (thrownErrorMessage(error, resolveMessage) ?? error.message)
              : gt`An error occurred.`,
        }),
      );
    }
    setApprovalBusy(false);
  };

  return (
    <SettingsSection
      id="pair-sandbox-mobile"
      title={gt`Sandbox Mobile`}
      icon={<SmartphoneIcon aria-hidden className="size-4" />}
    >
      <SettingsRow
        title={gt`Pair Sandbox Mobile`}
        description={gt`Scan a one-time QR code to connect your phone over Wi-Fi, Tailscale, or relay with device-key approval.`}
        control={
          pairingDenial !== undefined ? (
            <ManagedControl reason={pairingDenial}>
              <Button size="sm" variant="default" disabled>
                <QrCodeIcon aria-hidden />
                <T>Pair mobile</T>
              </Button>
            </ManagedControl>
          ) : (
            <Button
              size="sm"
              variant={created && !isExpired ? "outline" : "default"}
              disabled={isCreating || delegatableScopes.length === 0}
              onClick={() => void handleGenerate()}
            >
              {created && !isExpired ? (
                <RefreshCwIcon aria-hidden className="size-3.5" />
              ) : (
                <QrCodeIcon aria-hidden className="size-3.5" />
              )}
              {isCreating
                ? gt`Generating…`
                : created && !isExpired
                  ? gt`Regenerate`
                  : gt`Pair mobile`}
            </Button>
          )
        }
      />

      {created && pairingLinks ? (
        <div className="border-t border-border/50 px-3 py-4 sm:px-4">
          {isPaired ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/25 px-3 py-2.5">
              <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                <CheckIcon aria-hidden className="size-4 text-success" />
                <T>Sandbox Mobile paired and connected.</T>
              </div>
              <Button size="xs" variant="outline" render={<Link to="/settings/access" />}>
                <T>Manage in Access</T>
              </Button>
            </div>
          ) : isExpired ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/25 px-3 py-2.5">
              <p className="text-xs text-muted-foreground">
                <T>This one-time pairing code has expired.</T>
              </p>
              <Button size="xs" variant="default" onClick={() => void handleGenerate()}>
                <T>Generate new code</T>
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 flex-1 space-y-3">
                {pendingApproval ? (
                  <div className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 p-3">
                    <p className="text-sm font-medium text-foreground">
                      <T>
                        Approve device ·{" "}
                        <span className="font-mono tabular-nums">
                          <Var>{pendingApproval.verificationCode}</Var>
                        </span>
                      </T>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      <T>
                        <Var>{describeConnectDeviceClient(pendingApproval, m)}</Var>. Approve only
                        if your phone shows this code.
                      </T>
                    </p>
                    <div className="flex items-center gap-2">
                      <Button
                        size="xs"
                        variant="default"
                        disabled={approvalBusy}
                        onClick={() => void handleApprove()}
                      >
                        {approvalBusy ? gt`Approving…` : gt`Approve`}
                      </Button>
                      <Button
                        size="xs"
                        variant="destructive-outline"
                        disabled={approvalBusy}
                        onClick={() => void handleDeny()}
                      >
                        <T>Deny</T>
                      </Button>
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
                  {routes.length > 0 ? (
                    <>
                      <span>
                        <T>Included routes:</T>
                      </span>
                      {routes.map((route) => (
                        <span
                          key={route.url}
                          className="rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 font-medium text-foreground/85"
                        >
                          {routeKindLabel(route.kind, gt)}
                        </span>
                      ))}
                    </>
                  ) : (
                    <span>
                      <T>
                        No remote route is active yet. Enable Network access, Tailscale, or T3
                        Connect in{" "}
                        <Link to="/settings/access" className="underline underline-offset-2">
                          Access settings
                        </Link>{" "}
                        so your phone can reach this machine.
                      </T>
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/30 px-2.5 py-1.5">
                  <SharedTooltipTrigger
                    render={
                      <code className="min-w-0 flex-1 truncate font-mono text-2xs text-muted-foreground">
                        {activeQrUrl ?? pairingLinks.fallbackUrl}
                      </code>
                    }
                    label={activeQrUrl ?? pairingLinks.fallbackUrl}
                  />
                  <Button
                    size="xs"
                    variant="ghost"
                    className="shrink-0"
                    onClick={() =>
                      copyToClipboard(activeQrUrl ?? pairingLinks.fallbackUrl, {
                        label: gt`pairing link`,
                      })
                    }
                  >
                    <CopyIcon aria-hidden className="size-3" />
                    {isCopied ? gt`Copied` : gt`Copy link`}
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      copyToClipboard(
                        qrTarget === "web" ? pairingLinks.deepLink : pairingLinks.fallbackUrl,
                        { label: qrTarget === "web" ? gt`app link` : gt`web URL` },
                      )
                    }
                  >
                    {qrTarget === "web" ? <T>Copy app link</T> : <T>Copy web URL</T>}
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => copyToClipboard(created.credential, { label: gt`pairing code` })}
                  >
                    <T>Copy code</T>
                  </Button>
                  {expiresAtIso ? (
                    <span className="text-2xs text-muted-foreground">
                      {formatExpiresInLabel(expiresAtIso, nowMs, m)}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="flex shrink-0 flex-col items-center gap-2 self-center sm:self-start">
                <div className="w-fit rounded-xl bg-white p-3">
                  <QRCodeSvg
                    value={activeQrUrl ?? pairingLinks.fallbackUrl}
                    size={176}
                    level="M"
                    marginSize={1}
                    title={gt`Sandbox Mobile pairing QR code`}
                  />
                </div>
                <div
                  role="group"
                  aria-label={gt`QR link mode`}
                  className="inline-flex rounded-md border border-border/70 bg-muted/40 p-0.5 text-2xs font-medium"
                >
                  <button
                    type="button"
                    aria-pressed={qrTarget === "web"}
                    onClick={() => setQrTarget("web")}
                    className={`rounded px-2 py-0.5 transition-colors ${
                      qrTarget === "web"
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <T>Camera / Web</T>
                  </button>
                  <button
                    type="button"
                    aria-pressed={qrTarget === "app"}
                    onClick={() => setQrTarget("app")}
                    className={`rounded px-2 py-0.5 transition-colors ${
                      qrTarget === "app"
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <T>App link</T>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </SettingsSection>
  );
}
