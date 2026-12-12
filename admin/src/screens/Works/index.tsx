// Works screen (Task 4): #/works → list, #/works/new → new work, #/works/<id> → editor.
import type { Route } from "../../route";
import { editorKey } from "../../forms/editor";
import { WorkEditor } from "./WorkEditor";
import { WorksList } from "./WorksList";

export default function WorksScreen({ route }: { route: Route }) {
  const id = route.params[0];
  // editorKey: a new work keeps its editor when the address changes to the new id
  return id ? <WorkEditor id={id} key={editorKey(id)} /> : <WorksList route={route} />;
}
