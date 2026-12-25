import { createMenuHandlers } from "./menu";
import { createVenueHandlers } from "./venue";

/** Every mocked route. Remove a file from here when the backend has its routes. */
export const handlers = [...createMenuHandlers(), ...createVenueHandlers()];
