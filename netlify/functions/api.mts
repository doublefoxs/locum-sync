import type { Config } from "@netlify/functions";
import { handleRequest } from "./lib/router.js";

export default async (req: Request): Promise<Response> => {
  return handleRequest(req);
};

export const config: Config = {
  path: "/api/*",
};
