"use client";

import type { Dashboard } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { Money } from "@waldo/ui/components/money";
import { cn } from "@waldo/ui/lib/utils";
import { useMemo, type ReactNode } from "react";
import { MoneyReceivedCard } from "@/shared/money-received";
import { venueClock } from "@/shared/venue-clock";
import { useDashboard } from "../hooks/use-overview";
import { dayText, revenueParts } from "../view-models/overview";
import { Card, Figure } from "./card";
import { NeedsYou, type NeedsYouLinks } from "./needs-you.client";

interface OverviewProps extends NeedsYouLinks {
  staffId: string;
  /** The venue's, which the day's times are in. */
  timeZone: string;
}

/**
 * Admin's Overview (FEATURE-0707, task 7.1; EPIC-07/D6, D17), after v4's: the
 * day and its money, the bar, the kitchen, the inn, the floor and the lounge
 * now, and what waits for admin. It only reads.
 */
export function Overview({ staffId, timeZone, ...links }: OverviewProps) {
  const { dashboard, refusal, retry } = useDashboard(staffId);
  const clock = useMemo(() => venueClock(timeZone), [timeZone]);

  if (!dashboard) {
    return refusal ? (
      <div className="mb-6 flex flex-col items-start gap-3 rounded-lg border bg-card p-5">
        <p role="alert" className="font-medium text-destructive">
          {refusal}
        </p>
        <Button type="button" variant="outline" onClick={retry}>
          Try again
        </Button>
      </div>
    ) : (
      <div aria-hidden="true" className="mb-6 h-96 animate-pulse rounded-lg bg-secondary" />
    );
  }

  const { stations, inn, lounge, floor, money } = dashboard;
  return (
    <div className="mb-6 flex flex-col gap-4">
      {refusal && (
        <p
          role="alert"
          className="rounded-md bg-waiting-soft px-3.5 py-2.5 font-medium text-waiting"
        >
          {refusal} These are from {clock.time(dashboard.asOf)}.
        </p>
      )}
      <DayMoney dashboard={dashboard} timeZone={timeZone} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-3">
        <StationCard title="Bar" revenue={money.bar} counts={stations.bar} tone="text-role-bar" />
        <StationCard
          title="Kitchen"
          revenue={money.kitchen}
          counts={stations.kitchen}
          tone="text-role-kitchen"
        />
        {inn && (
          <Card title="Inn" tone="text-role-front-desk">
            <Figure label="Room nights">
              <Money amount={santim(money.rooms)} />
            </Figure>
            <Figure label="Rooms occupied">
              {inn.roomsOccupied} of {inn.roomsTotal}
            </Figure>
            <Figure label="Out of order">{inn.outOfOrder}</Figure>
            <Figure label="Arrivals">{inn.arrivals}</Figure>
            <Figure label="Departures" late={inn.overdue} lateWord="overdue">
              {inn.departures}
            </Figure>
          </Card>
        )}
      </div>
      <NeedsYou needsYou={dashboard.needsYou} {...links} />
      <div className="grid items-start gap-3 min-[1100px]:grid-cols-2">
        <MoneyReceivedCard received={money.received} roomCharges="not received yet" />
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-3">
          <Card title="Floor">
            <Figure label="Tables occupied">
              {floor.tablesOccupied} of {floor.tablesTotal}
            </Figure>
            <Figure label="Open bills">{floor.openBills}</Figure>
            <Figure label="Open tabs">{floor.openTabs}</Figure>
            <Figure label="Rounds awaiting the cashier">{floor.roundsAwaiting}</Figure>
            <Figure label="Guest calls">{floor.openCalls}</Figure>
          </Card>
          {lounge && (
            <Card title="Reservations today">
              <Figure label="Booked" late={lounge.late} lateWord="late">
                {lounge.booked}
              </Figure>
              <Figure label="Seated">{lounge.seated}</Figure>
              <Figure label="Completed">{lounge.completed}</Figure>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

/** The day, and v4's tiles: revenue with what it is made of, tips and expected cash. */
function DayMoney({ dashboard, timeZone }: { dashboard: Dashboard; timeZone: string }) {
  const { title, status, detail } = dayText(dashboard.day, timeZone);
  const { money } = dashboard;
  return (
    <section aria-label="Business day" className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-lg font-bold">{title}</h2>{" "}
        {status && (
          <Badge tone={status === "open" ? "ready" : "neutral"}>
            {status === "open" ? "Open" : "Closed"}
          </Badge>
        )}{" "}
        <span className="text-sm text-muted-foreground">{detail}</span>
      </header>
      <dl className="grid gap-3 min-[640px]:grid-cols-2 min-[1200px]:grid-cols-[2fr_1fr_1fr]">
        <Tile
          label="Revenue"
          amount={money.revenue}
          className="bg-role-admin-soft text-role-admin min-[640px]:max-[1199px]:col-span-2"
        >
          {revenueParts(dashboard).map(({ label, amount }) => (
            <span key={label}>
              {label} <Money amount={santim(amount)} className="font-semibold" />{" "}
            </span>
          ))}
        </Tile>
        <Tile label="Tips" amount={money.tips} className="bg-card" />
        <Tile label="Expected cash" amount={money.expectedCash} className="bg-card">
          {status && (status === "open" ? "In the drawer now" : "When the day was closed")}
        </Tile>
      </dl>
    </section>
  );
}

interface TileProps {
  label: string;
  amount: number;
  className: string;
  children?: ReactNode;
}

const Tile = ({ label, amount, className, children }: TileProps) => (
  <div className={cn("min-w-0 rounded-lg border px-4 py-3", className)}>
    <dt className="text-sm font-semibold">{label}</dt>{" "}
    <dd>
      <Money amount={santim(amount)} className="text-2xl font-bold" />{" "}
      {children && <p className="mt-1 flex flex-wrap gap-x-4 text-sm">{children}</p>}
    </dd>
  </div>
);

interface StationCardProps {
  title: string;
  revenue: number;
  counts: Dashboard["stations"]["bar"];
  tone: string;
}

const StationCard = ({ title, revenue, counts, tone }: StationCardProps) => (
  <Card title={title} tone={tone}>
    <Figure label="Revenue">
      <Money amount={santim(revenue)} />
    </Figure>
    <Figure label="Tickets waiting" late={counts.late} lateWord="late">
      {counts.waiting}
    </Figure>
    <Figure label="Ready for pickup">{counts.ready}</Figure>
  </Card>
);
