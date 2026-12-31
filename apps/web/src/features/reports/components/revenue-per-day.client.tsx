"use client";

import type { RevenueReport } from "@waldo/api-client";
import { etb, santim } from "@waldo/shared";
import { Money } from "@waldo/ui/components/money";
import { useState, type PointerEvent } from "react";
import { dateText, dayText } from "../view-models/dates";
import type { Series } from "../view-models/report";
import { Part } from "./part";

type Days = RevenueReport["byDay"];

interface RevenuePerDayProps {
  days: Days;
  series: readonly Series[];
}

/**
 * v4's revenue per day. Each business has its own named row of bars, all on one
 * scale, so nothing is told by colour. The table under them has the exact
 * figures, and is all that a screen reader is given.
 */
export function RevenuePerDay({ days, series }: RevenuePerDayProps) {
  return (
    <Part title="Revenue per day">
      {days.length > 1 && <Bars days={days} series={series} />}
      <DayTable days={days} series={series} />
    </Part>
  );
}

function Bars({ days, series }: RevenuePerDayProps) {
  const [pointed, setPointed] = useState<string | null>(null);
  const at = days.findIndex(({ date }) => date === pointed);
  const day = days[at];
  const tallest = Math.max(...days.flatMap((one) => series.map(({ of }) => of(one))), 0);

  const point = ({ currentTarget, clientX }: PointerEvent<Element>) => {
    const { left, width } = currentTarget.getBoundingClientRect();
    const index = Math.floor(((clientX - left) / width) * days.length);
    setPointed(days[index]?.date ?? null);
  };

  return (
    <div aria-hidden="true" className="mb-3">
      <p className="mb-2 min-h-10 text-sm text-muted-foreground">
        {day ? (
          <>
            <b className="text-foreground">{dayText(day.date)}</b>
            {series.map(({ label, of }) => ` · ${label} ${etb(santim(of(day)))}`)}
          </>
        ) : (
          `The tallest bar is ${etb(santim(tallest))}. Point at a bar to see its day.`
        )}
      </p>
      {/* A few days would be blocks, so they do not fill the width. */}
      <div style={{ maxWidth: `${days.length * 4}rem` }}>
        {series.map(({ label, of }) => (
          <div key={label} className="mb-2">
            <p className="text-sm font-semibold">{label}</p>
            <svg
              viewBox={`0 0 ${days.length} 100`}
              preserveAspectRatio="none"
              className="block h-16 w-full border-b"
              onPointerMove={point}
              onPointerDown={point}
              onPointerLeave={() => setPointed(null)}
            >
              {/* Also what the pointer meets between the bars. */}
              <rect width={days.length} height={100} fill="transparent" />
              {day && <rect x={at} width={1} height={100} className="fill-muted" />}
              {days.map((one, x) => {
                const amount = of(one);
                if (amount <= 0) return null;
                // Little money is still seen.
                const height = Math.max((amount / tallest) * 100, 2);
                return (
                  <rect
                    key={one.date}
                    x={x + 0.1}
                    y={100 - height}
                    width={0.8}
                    height={height}
                    className="fill-role-admin"
                  />
                );
              })}
            </svg>
          </div>
        ))}
        <p className="flex justify-between text-sm text-muted-foreground">
          <span>{dateText(days[0]!.date)}</span>
          <span>{dateText(days.at(-1)!.date)}</span>
        </p>
      </div>
    </div>
  );
}

/** Every day with its figures. A long range scrolls in its own box, which the keyboard can reach. */
function DayTable({ days, series }: RevenuePerDayProps) {
  return (
    <section
      aria-label="Days"
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- scrolled with the keyboard
      tabIndex={0}
      className="max-h-96 overflow-auto pr-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <table aria-label="Revenue per day" className="w-full border-collapse">
        <thead className="sticky top-0 bg-card">
          <tr className="border-b text-sm text-muted-foreground">
            <th scope="col" className="py-2 text-left font-semibold">
              Day
            </th>
            {series.map(({ label }) => (
              <th key={label} scope="col" className="py-2 pl-3 text-right font-semibold">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {days.map((day) => (
            <tr key={day.date}>
              <th scope="row" className="py-2 text-left font-semibold whitespace-nowrap">
                <time dateTime={day.date}>{dayText(day.date)}</time>
              </th>
              {series.map(({ label, of }) => (
                <td key={label} className="py-2 pl-3 text-right">
                  <Money amount={santim(of(day))} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
