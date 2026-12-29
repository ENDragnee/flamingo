import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SoldOutSection } from "@/features/menu";
import { PlaceholderScreen } from "@/features/staff-shell";
import { TicketQueue } from "@/features/stations";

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

/**
 * The tickets to prepare, with the late highlight (FEATURE-0305, task 5.5),
 * and the sold-out list (FEATURE-0208, task 8.3). Marking tickets ready and
 * "Ready for pickup" come with task 5.6.
 */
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
    <PlaceholderScreen path={`/station/${station}`} task="Built in FEATURE-0305 (task 5.6).">
      <TicketQueue station={station} />
      <SoldOutSection station={station} />
    </PlaceholderScreen>
  );
}
