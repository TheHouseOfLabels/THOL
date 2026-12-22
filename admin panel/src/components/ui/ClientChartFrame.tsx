"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

export function ClientChartFrame({
  height = 260,
  children,
}: {
  height?: number;
  children: React.ReactNode;
}) {
  const isClient = useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  );

  if (!isClient) {
    return (
      <div
        style={{ height }}
        className="w-full animate-pulse rounded-lg bg-subtle"
        aria-hidden="true"
      />
    );
  }

  return (
    <div style={{ height }} className="w-full min-w-0">
      {children}
    </div>
  );
}

