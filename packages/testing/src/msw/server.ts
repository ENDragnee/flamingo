import { setupServer } from "msw/node";

/**
 * The shared MSW server. Its handler list starts empty: each feature
 * registers its own handlers with `server.use(...)` in its tests.
 */
export const server = setupServer();
