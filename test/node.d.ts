// The few Node APIs the tests use, so `tsc` needs no @types/node.
declare module 'node:fs' {
  export function readFileSync(path: URL): Uint8Array
  export function readFileSync(path: URL, encoding: 'utf8'): string
  export function readdirSync(path: URL): string[]
}
declare module 'node:zlib' {
  export function gzipSync(data: string | Uint8Array): Uint8Array
  export function crc32(data: Uint8Array): number
}
declare module 'node:fs' {
  export function writeFileSync(path: URL, data: string): void
  export function existsSync(path: URL): boolean
}
declare const process: { env: Record<string, string | undefined> }
declare module 'node:crypto' {
  export function createHash(algorithm: 'sha256'): { update(data: string | Uint8Array): { digest(encoding: 'hex'): string } }
}
