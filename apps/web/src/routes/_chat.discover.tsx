import { createFileRoute } from "@tanstack/react-router";
import { Suspense, lazy } from "react";

const LazyDiscoverPage = lazy(() =>
  import("../components/discover/DiscoverPage").then((mod) => ({ default: mod.DiscoverPage })),
);

function DiscoverRouteView() {
  return (
    <Suspense fallback={null}>
      <LazyDiscoverPage />
    </Suspense>
  );
}

export const Route = createFileRoute("/_chat/discover")({
  component: DiscoverRouteView,
});
