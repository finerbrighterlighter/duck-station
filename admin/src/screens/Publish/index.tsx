// Publish screen (Task 5). App.tsx renders the default export with the parsed route.
import type { Route } from "../../route";
import { Publish } from "./Publish";

export default function PublishScreen({ route }: { route: Route }) {
  return <Publish view={route.query?.view === "history" ? "history" : "changes"} />;
}
