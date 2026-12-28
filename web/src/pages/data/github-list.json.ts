/**
 * /data/github-list.json: the repos of Settings (GitHub repositories), as {"repos": ["owner/name"]}.
 * Only the feeds collector on oslo reads it (github_cache.py, GITHUB_LIST_URL); no page loads it.
 * _headers marks /data/* noindex.
 */
import type { APIRoute } from "astro";
import { loadAll } from "../../lib/pb";
import { textResponse } from "../../lib/feeds";
import { githubList } from "../../lib/hugo-tiles";

export const GET: APIRoute = async () =>
  textResponse(JSON.stringify(githubList((await loadAll()).settings?.github_repository?.groups)), "application/json");
