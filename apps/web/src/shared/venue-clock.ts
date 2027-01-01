/** Reads moments on the venue's clock, whatever the device is set to. */
export function venueClock(timeZone: string) {
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  });
  const date = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  // Sweden writes dates as the API does.
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short" });
  return {
    /** "20:00". */
    time: (moment: string) => time.format(new Date(moment)),
    /** "Wed 30 Dec". */
    date: (moment: string) => date.format(new Date(moment)).replace(",", ""),
    /** "2026-12-30", as a date field and the API have it. */
    day: (moment: string) => day.format(new Date(moment)),
  };
}
export type VenueClock = ReturnType<typeof venueClock>;
