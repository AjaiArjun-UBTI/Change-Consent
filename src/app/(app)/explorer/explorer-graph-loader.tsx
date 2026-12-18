"use client";

import dynamic from "next/dynamic";
import type { GraphData } from "./build-graph";

const ExplorerGraph = dynamic(() => import("./explorer-graph"), {
  ssr: false,
  loading: () => <div role="status" className="h-[520px] animate-pulse rounded-[14px] bg-muted" />,
});

export function ExplorerGraphLoader({ data, q }: { data: GraphData; q: string }) {
  return <ExplorerGraph data={data} q={q} />;
}
