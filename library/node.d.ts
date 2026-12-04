// The few Node APIs the library worker and its tests use, so `tsc` needs no @types/node.
declare module 'node:fs/promises' {
  export type Dirent = { name: string; isFile(): boolean; isDirectory(): boolean; isSymbolicLink(): boolean }
  export type Stats = { mtimeMs: number; size: number; isFile(): boolean; isDirectory(): boolean }
  export function lstat(path: string): Promise<Stats>
  export function readdir(path: string, options: { withFileTypes: true }): Promise<Dirent[]>
  export function stat(path: string): Promise<Stats>
  export type FileHandle = {
    read(buffer: Uint8Array, offset: number, length: number, position: number): Promise<{ bytesRead: number }>
    close(): Promise<void>
  }
  export function open(path: string, flags: string): Promise<FileHandle>
  export function readFile(path: string): Promise<Uint8Array>
  export function readFile(path: string, encoding: 'utf8'): Promise<string>
  export function writeFile(path: string, data: string | Uint8Array, options?: { flag?: string }): Promise<void>
  export function mkdir(path: string, options?: { recursive?: boolean }): Promise<string | undefined>
  export function mkdtemp(prefix: string): Promise<string>
  export function rm(path: string, options?: { recursive?: boolean; force?: boolean }): Promise<void>
  export function rename(from: string, to: string): Promise<void>
  export function copyFile(from: string, to: string): Promise<void>
  export function utimes(path: string, atime: number | Date, mtime: number | Date): Promise<void>
}
declare module 'node:fs' {
  export type FSWatcher = { close(): void; on(event: 'error', listener: (error: Error) => void): FSWatcher }
  export function watch(
    path: string,
    options: { recursive?: boolean; persistent?: boolean },
    listener: (event: string, filename: string | null) => void
  ): FSWatcher
}
declare module 'node:path' {
  export const sep: string
  export function join(...parts: string[]): string
  export function relative(from: string, to: string): string
  export function basename(path: string): string
  export function dirname(path: string): string
  export function resolve(...parts: string[]): string
}
declare module 'node:url' {
  export function fileURLToPath(url: string | URL): string
}
declare module 'node:os' {
  export function tmpdir(): string
}
