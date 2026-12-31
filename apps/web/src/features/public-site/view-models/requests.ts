import {
  dataEnvelope,
  errorBodySchema,
  fieldErrorSchema,
  formTokenSchema,
  MAX_STAY_NIGHTS,
  nightsBetween,
  publicLoungeRequestSchema,
  publicRoomRequestSchema,
  REQUEST_MESSAGES,
  requestReceivedSchema,
  type PublicLoungeRequest,
  type PublicRoomRequest,
} from "@waldo/contracts";

/** What the two request forms decide (EPIC-08/D4, D5, D7); no React. */

/** Said above the form, and again once the request is in: it holds nothing (DEC-0006). */
export const NOT_A_BOOKING = "The front desk calls you to confirm. Nothing is booked until then.";
export const NOTHING_BOOKED_YET = "Nothing is booked until we have called you.";
export const NO_ANSWER =
  "We couldn't reach Flamingo. Check your connection, then send it again, or call us.";
export const NOT_SENT = "We couldn't send your request. Try again, or call us.";
export const STILL_SENDING = "Your request is still on its way. Wait a moment, then send it again.";

/** What stands in the form's place while it is not offered (D7). */
export const closedMessage = (phone: string | null): string =>
  phone ? REQUEST_MESSAGES.closed.replace("{phone}", phone) : REQUEST_MESSAGES.closedNoPhone;

// ── What was typed ───────────────────────────────────────────────────────

export interface RoomDraft {
  guestName: string;
  phone: string;
  checkInDate: string;
  checkOutDate: string;
  guests: string;
  /** "" for "No preference". */
  roomTypeId: string;
  note: string;
}

export interface LoungeDraft {
  guestName: string;
  phone: string;
  date: string;
  time: string;
  partySize: string;
  /** "" for "Any area". */
  sectionId: string;
  note: string;
}

/** The dates start empty: today is the venue's, which the guest's device may not know. */
export const EMPTY_ROOM: RoomDraft = {
  guestName: "",
  phone: "",
  checkInDate: "",
  checkOutDate: "",
  guests: "2",
  roomTypeId: "",
  note: "",
};

export const EMPTY_LOUNGE: LoungeDraft = {
  guestName: "",
  phone: "",
  date: "",
  time: "",
  partySize: "2",
  sectionId: "",
  note: "",
};

/** Messages by field, named as the contract names them. */
export type Problems = Readonly<Record<string, string>>;

/** What to send, all but the token, or everything to fix first. */
export type ReadRequest<Content> =
  | { content: Content; problems?: never }
  | { content?: never; problems: Problems };

export type RoomContent = Omit<PublicRoomRequest, "formToken">;
export type LoungeContent = Omit<PublicLoungeRequest, "formToken">;

/** Stands in while the rest is checked: the real token is added when it is sent. */
const formToken = "-";

const wholeNumber = (typed: string): number =>
  /^\s*\d+\s*$/.test(typed) ? Number(typed) : Number.NaN;

function problemsOf(issues: readonly { path: PropertyKey[]; message: string }[]) {
  const problems: Record<string, string> = {};
  for (const { path, message } of issues) problems[String(path[0])] ??= message;
  return problems;
}

/** The contract looks at the two dates together only once every field is right by itself. */
function stayProblems({ checkInDate, checkOutDate }: RoomDraft): Problems {
  if (!checkInDate || !checkOutDate) return {};
  if (checkOutDate <= checkInDate) return { checkOutDate: REQUEST_MESSAGES.checkOutBeforeCheckIn };
  if (nightsBetween(checkInDate, checkOutDate) > MAX_STAY_NIGHTS) {
    return { checkOutDate: REQUEST_MESSAGES.stayTooLong };
  }
  return {};
}

/** Reads the room form with the contract's own schema. `website` is the hidden field (D5). */
export function readRoomRequest(draft: RoomDraft, website: string): ReadRequest<RoomContent> {
  const { roomTypeId, note, guests, ...rest } = draft;
  const read = publicRoomRequestSchema.safeParse({
    ...rest,
    guests: wholeNumber(guests),
    ...(roomTypeId && { roomTypeId }),
    ...(note.trim() && { note }),
    ...(website && { website }),
    formToken,
  });
  if (!read.success) {
    return { problems: { ...problemsOf(read.error.issues), ...stayProblems(draft) } };
  }
  const { formToken: _formToken, ...content } = read.data;
  return { content };
}

/** Reads the table form the same way. */
export function readLoungeRequest(draft: LoungeDraft, website: string): ReadRequest<LoungeContent> {
  const { sectionId, note, partySize, ...rest } = draft;
  const read = publicLoungeRequestSchema.safeParse({
    ...rest,
    partySize: wholeNumber(partySize),
    ...(sectionId && { sectionId }),
    ...(note.trim() && { note }),
    ...(website && { website }),
    formToken,
  });
  if (!read.success) return { problems: problemsOf(read.error.issues) };
  const { formToken: _formToken, ...content } = read.data;
  return { content };
}

/** Fields whose message depends on another one, so it goes when that one changes. */
const DEPENDENTS: Readonly<Record<string, string>> = {
  checkInDate: "checkOutDate",
  roomTypeId: "guests",
  date: "time",
};

/** The messages left once `changed` were typed again. */
export function problemsLeft(problems: Problems, changed: readonly string[]): Problems {
  const over = new Set(changed.flatMap((field) => [field, DEPENDENTS[field]]));
  return Object.fromEntries(Object.entries(problems).filter(([field]) => !over.has(field)));
}

// ── What the server answered ─────────────────────────────────────────────

export type RequestAnswer =
  | { step: "received"; message: string }
  /** Online requests were switched off meanwhile (D7). */
  | { step: "closed"; message: string }
  /** The token is too old: the same request goes again with a new one. */
  | { step: "expired" }
  | { step: "refused"; problems: Problems }
  /** `settled`: the request was answered for good, so a next one is a new one. */
  | { step: "failed"; message: string; settled: boolean };

const receivedSchema = dataEnvelope(requestReceivedSchema);
const tokenSchema = dataEnvelope(formTokenSchema);
const fieldsSchema = fieldErrorSchema.array();

const failed = (message: string, settled = false): RequestAnswer => ({
  step: "failed",
  message,
  settled,
});

/** No answer came: the request may have arrived or not. */
export const unanswered = () => failed(NO_ANSWER);

/** Reads what `POST /api/public/requests/{kind}` answered (D4 to D7). */
export function requestAnswer(status: number, body: unknown): RequestAnswer {
  if (status === 201) {
    const read = receivedSchema.safeParse(body);
    if (read.success) return { step: "received", message: read.data.data.message };
  }
  const error = errorBodySchema.safeParse(body).data?.error;
  const reason = error?.details?.["reason"];
  switch (error?.code) {
    case "forbidden":
      return reason === "module-off"
        ? { step: "closed", message: error.message }
        : failed(NOT_SENT);
    case "rate_limited":
      // The phone's limit is an answer to this request; the address's came before it was read.
      return failed(error.message, reason === "phone_limit");
    case "conflict":
      return failed(STILL_SENDING);
    case "validation":
      return refusal(error.details?.["fields"]);
    default:
      return failed(status === 429 ? REQUEST_MESSAGES.tooManyFromAddress : NOT_SENT);
  }
}

function refusal(details: unknown): RequestAnswer {
  const problems: Record<string, string> = {};
  for (const { field, messages } of fieldsSchema.safeParse(details).data ?? []) {
    if (messages[0]) problems[field] ??= messages[0];
  }
  if (problems["formToken"]) return { step: "expired" };
  // Without a field of the form to show it under, there is nothing the guest can put right.
  const known = Object.keys(problems).some((field) => field in EMPTY_ROOM || field in EMPTY_LOUNGE);
  return known ? { step: "refused", problems } : failed(NOT_SENT, true);
}

/** Reads what `GET /api/public/requests/token` answered: the token, or why there is none. */
export function tokenAnswer(status: number, body: unknown): string | RequestAnswer {
  const read = status === 200 ? tokenSchema.safeParse(body).data : undefined;
  return read ? read.data.token : requestAnswer(status, body);
}
