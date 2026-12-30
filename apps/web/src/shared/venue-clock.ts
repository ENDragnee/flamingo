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
  return {
    /** "20:00". */
    time: (moment: string) => time.format(new Date(moment)),
    /** "Wed 30 Dec". */
    date: (moment: string) => date.format(new Date(moment)).replace(",", ""),
  };
}
export type VenueClock = ReturnType<typeof venueClock>;
