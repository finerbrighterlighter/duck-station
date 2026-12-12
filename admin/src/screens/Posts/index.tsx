/** Posts screen: #/posts lists, #/posts/new and #/posts/<id> edit. */
import type { Route } from "../../route";
import { editorKey } from "../../forms/editor";
import { PostEditor } from "./PostEditor";
import { PostsList } from "./PostsList";
import "./posts.css";

export default function PostsScreen({ route }: { route: Route }) {
  const id = route.params[0];
  // editorKey: a new post keeps its editor when the address changes to the new id
  return id ? <PostEditor id={id} key={editorKey(id)} /> : <PostsList route={route} />;
}
