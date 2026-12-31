import { http, HttpResponse } from "msw";
import {
  configureApiClient,
  type CreateDiningTable,
  type DiningTable,
  type Section,
  type StaffMember,
  type TableQrCode,
} from "@waldo/api-client";
import { changed, refuse, refuseFields, sameName, type Fields } from "@/shared/testing/refusals";

const person = (
  id: string,
  name: string,
  role = "waiter",
  status: StaffMember["status"] = "active",
): StaffMember => ({
  id,
  name,
  email: `${id}@example.com`,
  role: { key: role, name: role === "waiter" ? "Waiter" : "Cashier" },
  status,
  mustChangePassword: false,
  version: 0,
});

/** Only the first three can be given tables. */
const STAFF = [
  person("waiter-1", "Abel Tadesse"),
  person("waiter-2", "Hana Bekele"),
  person("waiter-3", "Yonas Girma"),
  person("waiter-4", "Meron Alemu", "waiter", "deactivated"),
  person("cashier-1", "Dawit Haile", "cashier"),
];

const activeWaiters = (staff: readonly StaffMember[]) =>
  staff
    .filter(({ role, status }) => role.key === "waiter" && status === "active")
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ id, name }) => ({ id, name }));

/** Each section's table prefix, seats by table, and the tables in use. */
const SAMPLES = [
  { name: "Veranda", prefix: "V", seats: [2, 2, 4, 4, 6], inUse: ["V2", "V5"] },
  { name: "Lounge", prefix: "L", seats: [2, 4, 4, 6], inUse: ["L1"] },
  { name: "Restaurant", prefix: "T", seats: [4, 4, 4, 6, 8], inUse: [] },
  { name: "Bar", prefix: "B", seats: [], inUse: [] },
];

const sampleSections: Section[] = SAMPLES.map(({ name }, sortOrder) => ({
  id: `section-${sortOrder + 1}`,
  name,
  sortOrder,
  version: 0,
}));

const sampleTables: DiningTable[] = SAMPLES.flatMap(({ prefix, seats, inUse }, index) =>
  seats.map((count, at): DiningTable => {
    const label = `${prefix}${at + 1}`;
    return {
      id: `table-${label}`,
      label,
      sectionId: `section-${index + 1}`,
      seats: count,
      waiter: index < 2 ? (activeWaiters(STAFF)[index] ?? null) : null,
      removable: !inUse.some((name) => name === label),
      version: 0,
    };
  }),
);

const invalidFields = (fields: Fields) =>
  refuseFields(422, "validation", "Some fields are not valid", fields);

/**
 * The venue routes and the staff list (EPIC-02), for component tests: each
 * call has its own copy of the samples, which writes change.
 */
export function createVenueHandlers(staff: readonly StaffMember[] = STAFF) {
  configureApiClient("http://localhost/api/v1");
  let sections = structuredClone(sampleSections);
  let tables = structuredClone(sampleTables);
  let nextId = 1;
  /** How often each table's code was replaced. */
  const replacements = new Map<string, number>();

  const codeOf = ({ id, label, sectionId, version }: DiningTable): TableQrCode => {
    const times = replacements.get(id) ?? 0;
    const section = sections.find((one) => one.id === sectionId);
    return {
      id,
      label,
      section: { id: sectionId, name: section?.name ?? "" },
      link: `http://localhost:3000/t/${label}-code-${times}`,
      qrIssuedAt: `2026-12-30T10:00:0${times}.000Z`,
      version,
    };
  };

  const sectionRefusal = (name: string, ownId?: string) => {
    if (!name.trim()) return invalidFields({ name: "Enter a name" });
    if (!sections.some((other) => other.id !== ownId && sameName(other.name, name))) return null;
    const message = "Another section has this name";
    return refuseFields(409, "conflict", message, { name: message });
  };

  const tableRefusal = ({ label, sectionId, seats }: CreateDiningTable, ownId?: string) => {
    const problems: Fields = {
      ...(label.trim() ? {} : { label: "Enter a label" }),
      ...(sections.some(({ id }) => id === sectionId) ? {} : { sectionId: "Choose a section" }),
      ...(Number.isSafeInteger(seats) && seats > 0 ? {} : { seats: "Enter how many seats" }),
    };
    if (Object.keys(problems).length > 0) return invalidFields(problems);
    if (!tables.some((other) => other.id !== ownId && sameName(other.label, label))) return null;
    const message = "Table label already exists";
    return refuseFields(409, "conflict", message, { label: message });
  };

  return [
    http.get("*/api/v1/venue/sections", () => HttpResponse.json({ data: sections })),
    http.get("*/api/v1/venue/tables", () => HttpResponse.json({ data: tables })),

    http.get("*/api/v1/venue/tables/qr-codes", () =>
      HttpResponse.json({ data: tables.map(codeOf) }),
    ),
    // As the API: guarded by the version alone, with no `Idempotency-Key`.
    http.post("*/api/v1/venue/tables/:id/qr-code", async ({ params, request }) => {
      const { version } = (await request.json()) as { version: number };
      const table = tables.find(({ id }) => id === params["id"]);
      if (!table) return refuse(404, "not_found", "No such table");
      if (version !== table.version) return changed();
      const saved = { ...table, version: version + 1 };
      tables = tables.map((other) => (other.id === saved.id ? saved : other));
      replacements.set(saved.id, (replacements.get(saved.id) ?? 0) + 1);
      return HttpResponse.json({ data: codeOf(saved) });
    }),

    http.get("*/api/v1/staff", () => HttpResponse.json({ data: staff })),

    http.post("*/api/v1/venue/sections", async ({ request }) => {
      const { name } = (await request.json()) as { name: string };
      const refused = sectionRefusal(name);
      if (refused) return refused;
      const sortOrder = Math.max(-1, ...sections.map((section) => section.sortOrder)) + 1;
      const section = { id: `section-new-${nextId++}`, name: name.trim(), sortOrder, version: 0 };
      sections = [...sections, section];
      return HttpResponse.json({ data: section }, { status: 201 });
    }),

    http.put("*/api/v1/venue/sections/order", async ({ request }) => {
      const { ids } = (await request.json()) as { ids: string[] };
      if (ids.length !== sections.length || !sections.every(({ id }) => ids.includes(id))) {
        return refuse(422, "validation", "Send every section once, in the new order");
      }
      sections = sections.map((section) => ({ ...section, sortOrder: ids.indexOf(section.id) }));
      return HttpResponse.json({ data: sections });
    }),

    http.patch("*/api/v1/venue/sections/:id", async ({ params, request }) => {
      const { name, version } = (await request.json()) as { name: string; version: number };
      const section = sections.find(({ id }) => id === params["id"]);
      if (!section) return refuse(404, "not_found", "No such section");
      const refused = sectionRefusal(name, section.id);
      if (refused) return refused;
      if (version !== section.version) return changed();
      const saved = { ...section, name: name.trim(), version: version + 1 };
      sections = sections.map((other) => (other.id === saved.id ? saved : other));
      return HttpResponse.json({ data: saved });
    }),

    http.delete("*/api/v1/venue/sections/:id", ({ params }) => {
      const { id } = params;
      if (tables.some(({ sectionId }) => sectionId === id)) {
        return refuse(
          409,
          "conflict",
          "This section still has tables. Move or remove its tables first",
        );
      }
      sections = sections.filter((section) => section.id !== id);
      return HttpResponse.json({ data: { id } });
    }),

    http.post("*/api/v1/venue/tables", async ({ request }) => {
      const details = (await request.json()) as CreateDiningTable;
      const refused = tableRefusal(details);
      if (refused) return refused;
      const table: DiningTable = {
        ...details,
        id: `table-new-${nextId++}`,
        waiter: null,
        removable: true,
        version: 0,
      };
      tables = [...tables, table];
      return HttpResponse.json({ data: table }, { status: 201 });
    }),

    http.patch("*/api/v1/venue/tables/:id", async ({ params, request }) => {
      const { version, ...details } = (await request.json()) as CreateDiningTable & {
        version: number;
      };
      const table = tables.find(({ id }) => id === params["id"]);
      if (!table) return refuse(404, "not_found", "No such table");
      const refused = tableRefusal(details, table.id);
      if (refused) return refused;
      if (version !== table.version) return changed();
      const saved = { ...table, ...details, version: version + 1 };
      tables = tables.map((other) => (other.id === saved.id ? saved : other));
      return HttpResponse.json({ data: saved });
    }),

    http.put("*/api/v1/venue/tables/:id/waiter", async ({ params, request }) => {
      const { waiterId, version } = (await request.json()) as {
        waiterId: string | null;
        version: number;
      };
      const table = tables.find(({ id }) => id === params["id"]);
      if (!table) return refuse(404, "not_found", "No such table");
      const waiter = activeWaiters(staff).find(({ id }) => id === waiterId) ?? null;
      if (waiterId && !waiter) {
        return invalidFields({ waiterId: "Choose an active waiter" });
      }
      if (version !== table.version) return changed();
      const saved = { ...table, waiter, version: version + 1 };
      tables = tables.map((other) => (other.id === saved.id ? saved : other));
      return HttpResponse.json({ data: saved });
    }),

    http.post("*/api/v1/venue/tables/share-evenly", () => {
      const waiters = activeWaiters(staff);
      if (waiters.length === 0) {
        return refuse(409, "conflict", "There are no active waiters");
      }
      const place = new Map(sections.map(({ id, sortOrder }) => [id, sortOrder]));
      const floor = [...tables].sort(
        (a, b) =>
          (place.get(a.sectionId) ?? 0) - (place.get(b.sectionId) ?? 0) ||
          a.label.localeCompare(b.label, "en", { numeric: true }),
      );
      const size = Math.floor(floor.length / waiters.length);
      const extra = floor.length % waiters.length;
      // One block each; the first `extra` waiters get one table more.
      const owners = waiters.flatMap((waiter, index) =>
        Array.from({ length: size + (index < extra ? 1 : 0) }, () => waiter),
      );
      tables = floor.map((table, index) => ({
        ...table,
        waiter: owners[index] ?? null,
        version: table.version + 1,
      }));
      return HttpResponse.json({ data: { tables } });
    }),

    http.delete("*/api/v1/venue/tables/:id", ({ params }) => {
      const table = tables.find(({ id }) => id === params["id"]);
      if (!table) return refuse(404, "not_found", "No such table");
      if (!table.removable) {
        return refuse(
          409,
          "conflict",
          "This table has an open bill or a reservation that has not ended",
        );
      }
      tables = tables.filter(({ id }) => id !== table.id);
      return HttpResponse.json({ data: { id: table.id } });
    }),
  ];
}
