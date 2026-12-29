/**
 * The staff accounts in the end-to-end database. `reset-database.ts` creates
 * them before the server starts; specs sign in with them. The passwords are
 * test values for a throwaway database and open nothing else.
 */

/** The Playwright projects. Each gets its own temporary-password account, so they can run at once. */
export const PROJECTS = ["phone", "tablet", "desktop"] as const;
export type ProjectName = (typeof PROJECTS)[number];

export interface E2eAccount {
  name: string;
  email: string;
  password: string;
  /** A system role key (EPIC-01/D10). */
  role: string;
  /** Seeded with a temporary password that must be changed at sign-in. */
  mustChangePassword: boolean;
}

export const ADMIN: E2eAccount = {
  name: "Selam Admin",
  email: "admin@e2e.flamingo.test",
  password: "e2e admin password",
  role: "admin",
  mustChangePassword: false,
};

export const KITCHEN: E2eAccount = {
  name: "Dawit Kitchen",
  email: "kitchen@e2e.flamingo.test",
  password: "e2e kitchen password",
  role: "kitchen",
  mustChangePassword: false,
};

export const BARTENDER: E2eAccount = {
  name: "Sara Bartender",
  email: "bartender@e2e.flamingo.test",
  password: "e2e bartender password",
  role: "bartender",
  mustChangePassword: false,
};

export const CASHIER: E2eAccount = {
  name: "Meron Cashier",
  email: "cashier@e2e.flamingo.test",
  password: "e2e cashier password",
  role: "cashier",
  mustChangePassword: false,
};

export const FRONT_DESK: E2eAccount = {
  name: "Hana Front Desk",
  email: "front-desk@e2e.flamingo.test",
  password: "e2e front desk password",
  role: "front_desk",
  mustChangePassword: false,
};

/** A waiter whose admin has just set a temporary password, one per project. */
export function temporaryWaiter(project: string): E2eAccount {
  return {
    name: `Abel Waiter (${project})`,
    email: `waiter-${project}@e2e.flamingo.test`,
    password: "e2e temporary password",
    role: "waiter",
    mustChangePassword: true,
  };
}

export const ACCOUNTS: readonly E2eAccount[] = [
  ADMIN,
  KITCHEN,
  BARTENDER,
  CASHIER,
  FRONT_DESK,
  ...PROJECTS.map(temporaryWaiter),
];

/** The end-to-end database: its own database on the `postgres-test` server, never the developer one. */
export const E2E_DATABASE = "flamingo_e2e";

/** The end-to-end database's URL on the server `serverUrl` (TEST_DATABASE_URL) names. */
export function e2eDatabaseUrl(serverUrl: string): string {
  const url = new URL(serverUrl);
  url.pathname = `/${E2E_DATABASE}`;
  return url.toString();
}
