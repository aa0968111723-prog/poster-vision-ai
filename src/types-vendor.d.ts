declare module "jpeg-js" {
  export function decode(
    data: Buffer | Uint8Array,
    opts?: { maxResolutionInMP?: number; useTArray?: boolean },
  ): { width: number; height: number; data: Uint8Array };
  export function encode(
    img: { data: Uint8Array | Buffer; width: number; height: number },
    quality?: number,
  ): { data: Buffer; width: number; height: number };
}

declare module "pngjs" {
  export class PNG {
    constructor(opts?: { width?: number; height?: number });
    width: number;
    height: number;
    data: Uint8Array;
    static sync: {
      read: (buf: Buffer) => { width: number; height: number; data: Uint8Array };
      write: (png: PNG) => Buffer;
    };
  }
}

declare module "sql.js" {
  export class Database {
    constructor(data?: ArrayBuffer | Buffer | Uint8Array);
    run(sql: string, params?: unknown[]): void;
    prepare(sql: string): Statement;
    export(): Uint8Array;
  }
  export class Statement {
    bind(params?: unknown[]): boolean;
    step(): boolean;
    getAsObject(): Record<string, unknown>;
    free(): boolean;
  }
  export default function initSqlJs(config?: { locateFile?: (file: string) => string }): Promise<{
    Database: typeof Database;
  }>;
}
