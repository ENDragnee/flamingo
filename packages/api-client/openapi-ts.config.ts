import { defineConfig } from "@hey-api/openapi-ts";

// Plugin list from maya-flix `@etm/api-client`.
export default defineConfig({
  input: "../api/openapi.json",
  output: "src/generated",
  plugins: [
    {
      name: "@hey-api/client-fetch",
      // `configureApiClient` sets `throwOnError: true` at runtime, so a call
      // either resolves with the response or throws an `ApiError`. Declaring it
      // here makes the generated SDK types agree: `data` is the response
      // envelope, never `undefined`.
      throwOnError: true,
    },
    "@hey-api/typescript",
    "zod",
    "@hey-api/sdk",
    "@tanstack/react-query",
  ],
});
