import type { InnSettings, UpdateInnSettings } from "@waldo/api-client";
import { refusalOf, type Refusal } from "@/shared/api-refusal";
import type { Problems } from "./room-types";

/** The times as the form holds them: "HH:MM", or empty while incomplete. */
export type TimesDraft = Pick<InnSettings, "checkInTime" | "checkOutTime">;

export const timesDraft = ({ checkInTime, checkOutTime }: InnSettings): TimesDraft => ({
  checkInTime,
  checkOutTime,
});

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

/** The times to send, or what to fix first (EPIC-06/D6). */
export function readTimes(
  { checkInTime, checkOutTime }: TimesDraft,
  version: number,
): { body: UpdateInnSettings; problems?: never } | { body?: never; problems: Problems } {
  const problems: Problems = {
    ...(TIME.test(checkInTime) ? {} : { checkInTime: "Enter a time such as 14:00" }),
    ...(TIME.test(checkOutTime) ? {} : { checkOutTime: "Enter a time such as 11:00" }),
  };
  return Object.keys(problems).length > 0
    ? { problems }
    : { body: { checkInTime, checkOutTime, version } };
}

export const timesRefusalOf = (error: unknown): Refusal =>
  refusalOf(error, {
    changedElsewhere:
      "Someone else changed the settings meanwhile, so yours were not saved. These are the times now.",
    notFound: "The times can't be found. Reload the page.",
  });
