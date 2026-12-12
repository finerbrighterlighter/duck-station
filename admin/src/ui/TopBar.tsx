/** Top bar. Desktop: View beta, View site, Publish (with the badge), Sign out (and, on the public
 *  origin, "Sign out everywhere", the Cloudflare Access session).
 *  Phone: the tabs below hold Publish and the "More" menu holds the rest.
 *  Desktop: the burger before the brand hides or shows the left nav. */
import { href } from "../route";
import { signOut, privateHost } from "../pb";
import { Burger } from "./layout";

/** The Access team name, set at build time from HTB_ACCESS_TEAM (vite.config.ts; not in git). */
declare const __ACCESS_TEAM__: string;
/** Ends the shared Cloudflare Access session (all htunteza.com apps behind Access). Without a
 *  team name: the app's own logout path, which ends the session of this app. */
export const ACCESS_LOGOUT = __ACCESS_TEAM__
  ? `https://${__ACCESS_TEAM__}.cloudflareaccess.com/cdn-cgi/access/logout`
  : "/cdn-cgi/access/logout";

/** The beta site: the Cloudflare Worker at beta.htunteza.com, from every origin (behind Access;
 *  from the tailnet admin, files shown from it need an Access session in the browser). */
export const SITE_URL = "https://beta.htunteza.com/";
export function siteUrl(): string {
  return SITE_URL;
}

/** The main site (Worker htunteza-main from switch day; crossover plan C1). File previews keep
 *  siteUrl(): beta gets every release first, main may lag (beta only, partial failure). */
export const MAIN_URL = "https://htunteza.com/";

export function TopBar({ count, navHidden = false, onToggleNav }: { count: number; navHidden?: boolean; onToggleNav?: () => void }) {
  return (
    <header class="top">
      {onToggleNav && <Burger hidden={navHidden} onToggle={onToggleNav} />}
      <a class="brand" href={href("station")}>
        <img src={`${import.meta.env.BASE_URL}duck_mascot.svg`} alt="" width={26} height={26} />
        <span>htunteza.com admin</span>
      </a>
      <div class="top-actions hide-phone">
        <a class="btn btn-quiet" href={siteUrl()} target="_blank" rel="noopener">View beta</a>
        <a class="btn btn-quiet" href={MAIN_URL} target="_blank" rel="noopener">View site</a>
        <a class="btn btn-navy" href={href("publish")} aria-label={`Publish, ${count} ${count === 1 ? "change" : "changes"}`}>
          Publish{count > 0 && <i class="badge" aria-hidden="true">{count.toLocaleString("en-US")}</i>}
        </a>
        <button type="button" class="btn btn-quiet" onClick={() => signOut()}>Sign out</button>
        {!privateHost() && <a class="btn btn-quiet" href={ACCESS_LOGOUT} title="Signs you out of every htunteza.com app.">Sign out everywhere</a>}
      </div>
    </header>
  );
}
