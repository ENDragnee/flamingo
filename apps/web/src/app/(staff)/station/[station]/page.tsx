import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PlaceholderScreen } from "@/features/staff-shell";

const STATIONS = { bar: "Bar queue", kitchen: "Kitchen queue" } as const;
type Station = keyof typeof STATIONS;

function isStation(value: string): value is Station {
  return Object.hasOwn(STATIONS, value);
}

export function generateStaticParams() {
  return Object.keys(STATIONS).map((station) => ({ station }));
}

export async function generateMetadata({
  params,
}: PageProps<"/station/[station]">): Promise<Metadata> {
  const { station } = await params;
  return { title: isStation(station) ? STATIONS[station] : "Station" };
}

/** Placeholder until FEATURE-0305 (task 5.6) adds the bar and kitchen queues. */
export default function StationPage({ params }: PageProps<"/station/[station]">) {
  return (
    <Suspense fallback={null}>
      <Station params={params} />
    </Suspense>
  );
}

async function Station({ params }: Pick<PageProps<"/station/[station]">, "params">) {
  const { station } = await params;
  if (!isStation(station)) notFound();
  return (
    <PlaceholderScreen path={`/station/${station}`} task="Built in FEATURE-0305 (task 5.6)." />
  );
}
