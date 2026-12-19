/** CV screen: #/cv (entries by section), #/cv/<id>, #/cv/new?section=<section>. */
import { editorKey } from "../../forms/editor";
import type { Route } from "../../route";
import { CvEntry } from "./CvEntry";
import { CvList } from "./CvList";

export default function CvScreen({ route }: { route: Route }) {
  const [id] = route.params;
  if (!id) return <CvList />;
  return <CvEntry id={id} section={route.query?.section} key={editorKey(id)} />;
}
