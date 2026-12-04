// What the tests use of happy-dom, for tsc only (tsconfig "paths"): its own declarations import
// Node's, which clash with library/node.d.ts. At run time the tests load the real package.
declare module 'happy-dom' {
  export class Window {
    constructor(options?: { url?: string; width?: number; height?: number })
    readonly document: Document
    readonly happyDOM: { abort(): Promise<void> }
    close(): void
    readonly MouseEvent: typeof MouseEvent
    readonly KeyboardEvent: typeof KeyboardEvent
    readonly InputEvent: typeof InputEvent
  }
}
