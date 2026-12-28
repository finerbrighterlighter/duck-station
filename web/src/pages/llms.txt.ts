import type { APIRoute } from "astro";
import { loadAll } from "../lib/pb";
import { llms } from "../lib/llms";
import { textResponse } from "../lib/feeds";

export const GET: APIRoute = async () => textResponse(llms(await loadAll(), false), "text/plain");
