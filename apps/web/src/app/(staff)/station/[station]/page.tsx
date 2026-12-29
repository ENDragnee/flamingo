import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { OpenTabsSection } from "@/features/floor";
import { SoldOutSection } from "@/features/menu";
import { ScreenGuard } from "@/features/staff-shell";
import { StationTickets } from "@/features/stations";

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
 * A station's tickets: to prepare, ready for pickup and served (FEATURE-0305),
 * then the open tabs at the bar (FEATURE-0306, task 6.8) and the station's
 * sold-out list (FEATURE-0208, task 8.3).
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
    <ScreenGuard path={`/station/${station}`}>
      <StationTickets station={station} />
      {station === "bar" && <OpenTabsSection />}
      <SoldOutSection station={station} />
    </ScreenGuard>
  );
}
