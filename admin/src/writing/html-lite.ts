/**
 * Build-time stand-in for @codemirror/lang-html (vite.config.ts alias). lang-markdown
 * imports lang-html only to parse the inside of inline HTML, but lang-html pulls in the
 * HTML, CSS and JavaScript parsers (about 80 KB gzip). The Phase 0.5 spike kept the HTML tag
 * parser; Writing Phase 1 drops it too (the editor chunk budget is 115 KB gzip): Markdown
 * still finds inline HTML (it is styled as markup), only its inside is not parsed.
 */
import { Language, LanguageSupport, defineLanguageFacet } from "@codemirror/language";
import { NodeSet, NodeType, Parser, Tree, type Input, type PartialParse, type TreeFragment } from "@lezer/common";

const top = NodeType.define({ id: 0, name: "Document", top: true });
const nodes = new NodeSet([top]);

/** A parser that gives one flat node: the text is not looked into. */
class FlatParser extends Parser {
  createParse(input: Input, _fragments: readonly TreeFragment[], ranges: readonly { from: number; to: number }[]): PartialParse {
    const from = ranges.length ? ranges[0].from : 0;
    const to = ranges.length ? ranges[ranges.length - 1].to : input.length;
    return {
      parsedPos: to,
      stoppedAt: null,
      stopAt() {},
      advance: () => new Tree(nodes.types[0], [], [], to - from),
    };
  }
}

const flat = new Language(defineLanguageFacet(), new FlatParser(), [], "html");

export function html(_config?: unknown) { return new LanguageSupport(flat); }
export function htmlCompletionSource() { return null; }
