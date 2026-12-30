/** Two of the venue's calendar dates, "YYYY-MM-DD", both included. "" while one is being typed. */
export interface Dates {
  from: string;
  to: string;
}

export type DateProblems = Partial<Record<keyof Dates, string>>;

/** A date left empty can't be sent. The API checks everything else. */
export const emptyDates = (dates: Dates | null): DateProblems => ({
  ...(dates?.from === "" && { from: "Choose a date" }),
  ...(dates?.to === "" && { to: "Choose a date" }),
});
