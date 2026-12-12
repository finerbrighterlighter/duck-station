/** People screen: #/people, #/people/<id|new>, #/people/institutions, #/people/institution/<id|new>. */
import { editorKey } from "../../forms/editor";
import type { Route } from "../../route";
import { InstitutionForm, InstitutionList } from "./Institutions";
import { PeopleList } from "./PeopleList";
import { PersonEditor } from "./PersonForm";

export default function PeopleScreen({ route }: { route: Route }) {
  const [a, b] = route.params;
  if (!a) return <PeopleList route={route} />;
  if (a === "institutions") return <InstitutionList />;
  if (a === "institution" && b) return <InstitutionForm id={b} key={editorKey(b)} />;
  return <PersonEditor id={a} key={editorKey(a)} />;
}
