/**
 * /data/place.json (weather ducks, 2026-12-06, docs/plans/done/2026-12-06-weather-ducks.md): Based in
 * (settings.data.based_in) as {zone, city, lat, lon, moves: [{from, zone, city, lat, lon}]}
 * (lib/based-in.ts placeFile). Only now.py on oslo reads it (HTB_PLACE_URL): it resolves the
 * current city and fetches its weather (and its aurora in the north). No page loads it.
 * _headers marks /data/* noindex.
 */
import type { APIRoute } from "astro";
import { loadAll } from "../../lib/pb";
import { textResponse } from "../../lib/feeds";
import { placeFile } from "../../lib/based-in";

export const GET: APIRoute = async () => textResponse(JSON.stringify(placeFile((await loadAll()).settings)), "application/json");
