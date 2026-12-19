/** Text screen: #/text, #/text/<collection>, #/text/<collection>/<id|new>. */
import type { Route } from "../../route";
import { editorKey } from "../../forms/editor";
import TextHome from "./TextHome";
import { RecordEditor } from "./RecordEditor";
import { COLLECTIONS } from "./yamlRecord";

export default function TextScreen({ route }: { route: Route }) {
  const [coll, id] = route.params;
  const known = COLLECTIONS.find((c) => c.coll === coll)?.coll;
  if (!known) return <TextHome />;
  if (!id) return <TextHome coll={known} key={known} />;
  return (
    <section class="screen" data-screen="text">
      {/* editorKey: a new record keeps its editor when the address changes to the new id */}
      <RecordEditor coll={known} id={id} key={`${known}/${editorKey(id)}`} />
    </section>
  );
}
