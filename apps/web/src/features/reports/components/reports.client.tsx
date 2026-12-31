"use client";

import type { RevenueReport } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Button } from "@waldo/ui/components/button";
import { Money } from "@waldo/ui/components/money";
import { cn } from "@waldo/ui/lib/utils";
import { useState, type ReactNode } from "react";
import { Chips } from "@/shared/chips.client";
import { counted } from "@/shared/counted";
import { DateFields } from "@/shared/date-fields.client";
import { emptyDates, type Dates } from "@/shared/date-range";
import { MoneyReceivedCard } from "@/shared/money-received";
import { useSettled } from "@/shared/use-settled.client";
import { useExceptions } from "../hooks/use-exceptions";
import { useBusinessDate, useRevenue, useTips } from "../hooks/use-reports";
import { datesOf, PRESETS, rangeText, type Choice, type Preset } from "../view-models/dates";
import { BUSINESSES, changeText, seriesOf, type Business } from "../view-models/report";
import { NO_FILTERS, type ExceptionFilters } from "../view-models/exceptions";
import { DownloadCsv } from "./download-csv.client";
import { Exceptions } from "./exceptions.client";
import { Failed, FigureTable, Part } from "./part";
import { RevenuePerDay } from "./revenue-per-day.client";

interface ReportsProps {
  staffId: string;
  timeZone: string;
  /** They may read the staff's names, which the exceptions' staff filter lists. */
  filtersStaff: boolean;
}

/**
 * Admin's reports (FEATURE-0708; EPIC-07/D3, D8 to D11, D17), after v4's:
 * revenue, tips, money received and exceptions over chosen dates. Every figure is
 * the API's. A business chip shows only what the API splits by business.
 */
export function Reports({ staffId, timeZone, filtersStaff }: ReportsProps) {
  const [choice, setChoice] = useState<Choice>({ preset: "last-7-days" });
  const [business, setBusiness] = useState<Business>("all");
  const [filters, setFilters] = useState<ExceptionFilters>(NO_FILTERS);
  const { current, failed, retry } = useBusinessDate(timeZone);

  const onScreen = datesOf(choice, current);
  // A date is typed key by key; a preset is ready at once.
  const settled = datesOf(useSettled(choice, "dates" in choice ? 400 : 0), current);
  const empty = emptyDates(onScreen);
  const incomplete = Object.keys(empty).length > 0;
  // Only what has settled is asked: a date just emptied leaves the last question as it was.
  const dates = settled && Object.keys(emptyDates(settled)).length === 0 ? settled : null;

  const revenue = useRevenue(dates, staffId);
  const tips = useTips(business === "all" ? dates : null, staffId);
  const exceptions = useExceptions(business === "all" ? dates : null, filters, staffId);
  const { report, refusal } = revenue;
  const badDates = refusal !== null && Object.keys(refusal.fields).length > 0;

  return (
    <div className="flex flex-col gap-4">
      <Chips
        legend="Dates"
        options={PRESETS as readonly { value: Preset | ""; label: string }[]}
        selected={"preset" in choice ? choice.preset : ""}
        onSelect={(preset) => preset && setChoice({ preset })}
      />
      <div className="flex max-w-xl flex-wrap items-start gap-3">
        <DateFields
          dates={onScreen ?? { from: "", to: "" }}
          problems={{ ...refusal?.fields, ...empty }}
          onChange={(next) => setChoice({ dates: next })}
        />
      </div>
      <Chips
        legend="Business"
        options={BUSINESSES}
        selected={business}
        onSelect={(next) => setBusiness(next)}
      />
      {incomplete ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          Choose both dates to see the report.
        </p>
      ) : failed && !onScreen ? (
        <Failed
          message="Couldn't load the business day, which these dates count from."
          onRetry={retry}
        />
      ) : badDates ? (
        <Failed message="Nothing to show. Change the date marked above." />
      ) : (
        <>
          {report ? (
            <Revenue
              report={report}
              business={business}
              current={current}
              reading={revenue.reading || tips.reading || exceptions.reading}
              onRefresh={() => {
                revenue.read();
                if (business !== "all") return;
                tips.read();
                exceptions.read();
              }}
            >
              {refusal && (
                <p role="alert" className="font-medium text-destructive">
                  {refusal.message} These are the figures from before.
                </p>
              )}
            </Revenue>
          ) : refusal ? (
            <Failed message={refusal.message} onRetry={revenue.read} />
          ) : (
            <Loading />
          )}
          {business === "all" && dates && !(refusal && !report) && (
            <>
              <Tips dates={dates} {...tips} />
              <Exceptions
                staffId={staffId}
                timeZone={timeZone}
                filtersStaff={filtersStaff}
                dates={dates}
                filters={filters}
                onFilter={setFilters}
                {...exceptions}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}

const Loading = () => (
  <div className="flex flex-col gap-3">
    <output className="text-muted-foreground">
      Loading the report… A long range takes a few seconds.
    </output>
    <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />
  </div>
);

interface RevenueProps {
  report: RevenueReport;
  business: Business;
  /** The current business date, if it is known. */
  current: string | null;
  reading: boolean;
  onRefresh: () => void;
  children: ReactNode;
}

function Revenue({ report, business, current, reading, onRefresh, children }: RevenueProps) {
  const all = business === "all";
  return (
    <>
      <Part
        title="Revenue"
        action={
          <DownloadCsv
            report="revenue"
            query={{ from: report.from, to: report.to }}
            note={all ? undefined : "The file has every business."}
          />
        }
      >
        <p className="mb-3 text-muted-foreground">
          {rangeText(report)}
          {current !== null && report.to > current && ", not over yet"}
        </p>
        {children}
        {report.includesOpenDay && (
          <div className="mb-3 flex flex-wrap items-center gap-3 rounded-md bg-waiting-soft px-3.5 py-2">
            <p className="font-medium text-waiting">
              Today&apos;s figures change until the day is closed
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={reading}
              onClick={onRefresh}
            >
              {reading ? "Refreshing…" : "Refresh"}
            </Button>
          </div>
        )}
        <Totals report={report} business={business} />
      </Part>
      <RevenuePerDay days={report.byDay} series={seriesOf(business)} />
      {all ? (
        <Breakdowns report={report} />
      ) : (
        <p className="text-muted-foreground">
          Sections, staff, best sellers, tips, exceptions, money received and the change on the
          period before are not split by business. Choose All to see them.
        </p>
      )}
    </>
  );
}

/** v4's tiles: the revenue of the chosen business, or all of it with what it is made of. */
function Totals({ report, business }: { report: RevenueReport; business: Business }) {
  const { revenue, previous, foodAndDrink, rooms } = report;
  const nights = (
    <>
      {counted(rooms.nights, "night")} sold
      {rooms.nights > 0 && (
        <>
          , <Money amount={santim(rooms.averageRate)} /> on average
        </>
      )}
    </>
  );
  return (
    <dl className="grid gap-3 min-[640px]:grid-cols-2">
      {business === "all" && (
        <>
          <Tile label="Revenue" amount={revenue} main className="min-[640px]:col-span-2">
            {changeText(report)} (<Money amount={santim(previous.revenue)} />)
          </Tile>
          <Tile label="Food and drink" amount={foodAndDrink.total}>
            <span className="whitespace-nowrap">
              Bar <Money amount={santim(foodAndDrink.bar)} className="font-semibold" /> ·
            </span>{" "}
            <span className="whitespace-nowrap">
              Kitchen <Money amount={santim(foodAndDrink.kitchen)} className="font-semibold" />
            </span>
          </Tile>
        </>
      )}
      {business === "bar" && <Tile label="Bar" amount={foodAndDrink.bar} main />}
      {business === "restaurant" && <Tile label="Kitchen" amount={foodAndDrink.kitchen} main />}
      {(business === "all" || business === "inn") && (
        <Tile label="Room nights" amount={rooms.revenue} main={business === "inn"}>
          {nights}
        </Tile>
      )}
    </dl>
  );
}

interface TileProps {
  label: string;
  amount: number;
  main?: boolean;
  className?: string;
  children?: ReactNode;
}

const Tile = ({ label, amount, main = false, className, children }: TileProps) => (
  <div
    className={cn(
      "min-w-0 rounded-lg border px-4 py-3",
      main && "bg-role-admin-soft text-role-admin",
      className,
    )}
  >
    <dt className="text-sm font-semibold">{label}</dt>{" "}
    <dd>
      <Money amount={santim(amount)} className="text-2xl font-bold" />{" "}
      {children && <p className="mt-1 text-sm">{children}</p>}
    </dd>
  </div>
);

const NO_BILLS = "No paid bills in these dates.";

function Breakdowns({ report }: { report: RevenueReport }) {
  const { bySection, byOwner, bestSellers, received } = report;
  return (
    <div className="grid items-start gap-4 min-[1280px]:grid-cols-2">
      <Part title="Food and drink by section">
        <FigureTable
          label="Food and drink by section"
          columns={["Section", "Amount"]}
          empty={NO_BILLS}
          rows={bySection.map(({ id, name, removed, amount }) => ({
            key: id ?? "tabs",
            name: removed ? `${name} (removed)` : name,
            figures: [<Money key="amount" amount={santim(amount)} />],
          }))}
        />
      </Part>
      <Part title="Food and drink by staff member">
        <FigureTable
          label="Food and drink by staff member"
          columns={["Who owned the bill", "Amount"]}
          empty={NO_BILLS}
          rows={byOwner.map(({ owner, amount }) => ({
            key: owner.id,
            name: <Owner {...owner} />,
            figures: [<Money key="amount" amount={santim(amount)} />],
          }))}
        />
      </Part>
      <MoneyReceivedCard
        received={received}
        roomCharges="not money received; the guest pays it on the room's bill"
      />
      <Part title="Best sellers">
        <FigureTable
          label="Best sellers"
          columns={["Item", "Sold", "Amount"]}
          empty={NO_BILLS}
          rows={bestSellers.map(({ menuItemId, name, units, amount }) => ({
            key: menuItemId,
            name,
            figures: [units, <Money key="amount" amount={santim(amount)} />],
          }))}
        />
      </Part>
    </div>
  );
}

const Owner = ({ name, role, deactivated }: RevenueReport["byOwner"][number]["owner"]) => (
  <>
    {name}{" "}
    <span className="block text-sm font-normal text-muted-foreground">
      {role.name}
      {deactivated && ", deactivated"}
    </span>
  </>
);

/** Tips per owner of a paid bill, all of it money the staff member is due (EPIC-07/D10). */
function Tips({ dates, report, refusal, read }: { dates: Dates } & ReturnType<typeof useTips>) {
  // The revenue report has the same dates, and says what is wrong with them.
  if (refusal && Object.keys(refusal.fields).length > 0) return null;
  return (
    <Part title="Tips" action={<DownloadCsv report="tips" query={dates} />}>
      {refusal && <Failed message={refusal.message} onRetry={read} />}
      {report ? (
        <>
          <p className="text-muted-foreground">
            <Money amount={santim(report.total)} className="font-bold text-foreground" /> in all
          </p>
          <FigureTable
            label="Tips by staff member"
            columns={["Staff member", "Tips", "Of which cash", "Paid bills"]}
            empty={NO_BILLS}
            rows={report.owners.map(({ owner, tips, cashTips, paidBills }) => ({
              key: owner.id,
              name: <Owner {...owner} />,
              figures: [
                <Money key="tips" amount={santim(tips)} />,
                <Money key="cash" amount={santim(cashTips)} />,
                paidBills,
              ],
            }))}
          />
        </>
      ) : (
        !refusal && (
          <div aria-hidden="true" className="h-24 animate-pulse rounded-lg bg-secondary" />
        )
      )}
    </Part>
  );
}
