import type { ProvidedTestDatabase } from "./template";

export const PROVIDE_KEY = "waldoTestDatabase";

declare module "vitest" {
  export interface ProvidedContext {
    waldoTestDatabase: ProvidedTestDatabase;
  }
}
