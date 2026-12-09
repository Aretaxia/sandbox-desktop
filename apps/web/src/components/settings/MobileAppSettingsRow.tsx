import { Link } from "@tanstack/react-router";
import { ExternalLinkIcon, QrCodeIcon } from "lucide-react";
import { T, useGT } from "gt-react";

import { Button } from "../ui/button";
import { DEFAULT_SANDBOX_MOBILE_WEB_URL } from "./pairingUrls";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

export function MobileAppSettingsRow() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  return (
    <SettingsRow
      {...searchableSetting("mobile-app")}
      title={gt`Sandbox Mobile`}
      description={gt`Pair and connect to this machine from Sandbox Mobile on your phone or tablet.`}
      control={
        <div className="flex items-center gap-2">
          <Button size="sm" variant="default" render={<Link to="/settings/connections" />}>
            <QrCodeIcon aria-hidden className="size-3.5" />
            <T>Pair mobile</T>
          </Button>
          <Button
            size="sm"
            variant="outline"
            render={
              <a href={DEFAULT_SANDBOX_MOBILE_WEB_URL} target="_blank" rel="noreferrer noopener" />
            }
          >
            <ExternalLinkIcon aria-hidden className="size-3.5" />
            <T>Open Sandbox</T>
          </Button>
        </div>
      }
    />
  );
}
