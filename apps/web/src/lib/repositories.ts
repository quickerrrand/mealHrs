import "server-only";

import type { AppRepositories } from "@mealhrs/contracts";
import { mockRepositories } from "@mealhrs/mocks";
import { createHttpRepositories } from "./http-repositories";

/** Single switch between the Fastify API and the in-memory preview fixtures (H-18). */
export const usesHttpApi = process.env.NEXT_PUBLIC_USE_HTTP_API === "true";

// Fixtures must never be served as real data: a production build or server without the API fails loudly.
if (process.env.NODE_ENV === "production" && !usesHttpApi) {
  throw new Error("NEXT_PUBLIC_USE_HTTP_API must be 'true' in production; mock repositories are for local development and tests only.");
}

// This is the only application-level composition point for data adapters.
export const repositories: AppRepositories = usesHttpApi
  ? createHttpRepositories(process.env.API_URL || "http://127.0.0.1:4000")
  : mockRepositories;
