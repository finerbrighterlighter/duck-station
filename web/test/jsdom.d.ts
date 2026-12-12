/** The part of jsdom the tests use (no @types/jsdom installed): a page from HTML, at an optional URL. */
declare module "jsdom" {
  export class JSDOM {
    constructor(html?: string, options?: { url?: string });
    readonly window: Window & typeof globalThis;
  }
}
