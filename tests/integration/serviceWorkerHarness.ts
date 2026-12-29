/**
 * An in-memory service worker environment for running the generated sw.js in Node.
 *
 * One `FakeOrigin` stands for a browser origin: it owns the CacheStorage and the network
 * that every worker on it shares, the way GitHub Pages serves all branch builds from one
 * origin. `origin.install(source, scope)` evaluates a worker's source with its own `self`
 * (registration scope, event listeners, skipWaiting, clients.claim) and returns a handle
 * that dispatches `install`, `activate` and `fetch` events and waits for everything the
 * worker handed to `waitUntil` and `respondWith`.
 */
import vm from "node:vm";

type Listener = (event: unknown) => void;

export interface FakeRequest {
  url: string;
  method: string;
  mode: "navigate" | "cors" | "no-cors" | "same-origin";
}

export type RequestInput = string | FakeRequest;

function keyOf(input: RequestInput): string {
  return typeof input === "string" ? input : input.url;
}

/** Writes land a little later than the call, like a real disk-backed cache. */
function later(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 5));
}

export class FakeCache {
  readonly entries = new Map<string, Response>();
  private readonly origin: FakeOrigin;

  constructor(origin: FakeOrigin) {
    this.origin = origin;
  }

  async match(input: RequestInput): Promise<Response | undefined> {
    return this.entries.get(keyOf(input))?.clone();
  }

  async put(input: RequestInput, response: Response): Promise<void> {
    if (response.bodyUsed) throw new TypeError("Response body is already used");
    const body = await response.arrayBuffer();
    await later();
    this.entries.set(
      keyOf(input),
      new Response(body, { status: response.status, headers: response.headers }),
    );
  }

  async addAll(inputs: RequestInput[]): Promise<void> {
    // All or nothing, like the real addAll.
    const responses = await Promise.all(
      inputs.map(async (input) => {
        const response = await this.origin.fetch(input);
        if (!response.ok) throw new TypeError(`addAll: ${keyOf(input)} ${response.status}`);
        return [keyOf(input), response] as const;
      }),
    );
    for (const [key, response] of responses) await this.put(key, response);
  }

  urls(): string[] {
    return [...this.entries.keys()].sort();
  }
}

export class FakeCacheStorage {
  readonly store = new Map<string, FakeCache>();
  private readonly origin: FakeOrigin;

  constructor(origin: FakeOrigin) {
    this.origin = origin;
  }

  async open(name: string): Promise<FakeCache> {
    let cache = this.store.get(name);
    if (!cache) {
      cache = new FakeCache(this.origin);
      this.store.set(name, cache);
    }
    return cache;
  }

  async keys(): Promise<string[]> {
    return [...this.store.keys()];
  }

  async delete(name: string): Promise<boolean> {
    return this.store.delete(name);
  }

  async has(name: string): Promise<boolean> {
    return this.store.has(name);
  }

  /** Searches every cache of the origin in creation order, as the real one does. */
  async match(input: RequestInput): Promise<Response | undefined> {
    for (const cache of this.store.values()) {
      const hit = await cache.match(input);
      if (hit) return hit;
    }
    return undefined;
  }

  names(): string[] {
    return [...this.store.keys()].sort();
  }
}

export interface Served {
  body: string;
  status?: number;
  type?: string;
}

/** A fetch event's result: the response, or the network error the page would see. */
export type FetchResult =
  | { handled: false }
  | { handled: true; response: Response; text: string }
  | { handled: true; error: unknown };

export class FakeOrigin {
  readonly caches = new FakeCacheStorage(this);
  /** What the network serves, by absolute URL. Anything else is a 404. */
  readonly files = new Map<string, Served>();
  online = true;
  /** URLs that fail with a network error even while online. */
  readonly failing = new Set<string>();
  readonly requests: string[] = [];

  readonly href: string;

  constructor(href: string) {
    this.href = href;
  }

  url(path: string): string {
    return new URL(path, this.href).href;
  }

  serve(path: string, body: string, init: Omit<Served, "body"> = {}): void {
    this.files.set(this.url(path), { body, ...init });
  }

  readonly fetch = async (input: RequestInput): Promise<Response> => {
    const url = keyOf(input);
    this.requests.push(url);
    if (!this.online || this.failing.has(url)) throw new TypeError("Failed to fetch");
    const file = this.files.get(url);
    if (!file) return new Response("not found", { status: 404 });
    return new Response(file.body, {
      status: file.status ?? 200,
      headers: { "content-type": file.type ?? "text/plain" },
    });
  };

  /** Evaluates a worker's source as if registered with `scope` on this origin. */
  install(source: string, scope: string): FakeWorker {
    return new FakeWorker(this, source, this.url(scope));
  }
}

class ExtendableEvent {
  readonly pending: Promise<unknown>[] = [];
  /** Set once everything the event waited for has settled; the worker may be stopped. */
  finished = false;
  readonly type: string;

  constructor(type: string) {
    this.type = type;
  }
  waitUntil(promise: Promise<unknown>): void {
    // Browsers throw an InvalidStateError here: the work would be cut off.
    if (this.finished) throw new Error("waitUntil called after the event finished");
    this.pending.push(promise);
  }
}

class FetchEvent extends ExtendableEvent {
  response: Promise<Response> | undefined;
  readonly request: FakeRequest;

  constructor(request: FakeRequest) {
    super("fetch");
    this.request = request;
  }
  respondWith(response: Promise<Response> | Response): void {
    if (this.response) throw new Error("respondWith called twice");
    this.response = Promise.resolve(response);
  }
}

export class FakeWorker {
  private readonly listeners = new Map<string, Listener[]>();
  skippedWaiting = false;
  claimedClients = false;

  readonly origin: FakeOrigin;
  readonly scope: string;

  constructor(origin: FakeOrigin, source: string, scope: string) {
    this.origin = origin;
    this.scope = scope;
    const self = {
      registration: { scope },
      location: new URL("sw.js", scope),
      addEventListener: (type: string, listener: Listener) => {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
      },
      skipWaiting: async () => {
        this.skippedWaiting = true;
      },
      clients: {
        claim: async () => {
          this.claimedClients = true;
        },
      },
    };
    // The worker gets its own self, caches and fetch; the rest (URL, Response) are Node's.
    const run = vm.runInThisContext(`(function (self, caches, fetch) {\n${source}\n})`, {
      filename: "sw.js",
    }) as (self: unknown, caches: FakeCacheStorage, fetch: FakeOrigin["fetch"]) => void;
    run(self, origin.caches, origin.fetch);
  }

  private emit(event: ExtendableEvent): void {
    for (const listener of this.listeners.get(event.type) ?? []) listener(event);
  }

  async install(): Promise<void> {
    const event = new ExtendableEvent("install");
    this.emit(event);
    await Promise.all(event.pending);
  }

  async activate(): Promise<void> {
    const event = new ExtendableEvent("activate");
    this.emit(event);
    await Promise.all(event.pending);
  }

  /** install, then activate: what a first visit (or an update with skipWaiting) does. */
  async start(): Promise<this> {
    await this.install();
    await this.activate();
    return this;
  }

  /**
   * Dispatches a fetch event and waits until both the response and every `waitUntil`
   * promise have settled, so cache writes the worker kept alive are visible afterwards.
   */
  async fetch(
    path: string,
    { mode = "no-cors", method = "GET" }: { mode?: FakeRequest["mode"]; method?: string } = {},
  ): Promise<FetchResult> {
    const event = new FetchEvent({ url: this.origin.url(path), method, mode });
    this.emit(event);
    if (!event.response) return { handled: false };
    let result: FetchResult;
    try {
      const response = await event.response;
      result = { handled: true, response, text: await response.clone().text() };
    } catch (error) {
      result = { handled: true, error };
    }
    await Promise.allSettled(event.pending);
    event.finished = true;
    return result;
  }

  navigate(path: string): Promise<FetchResult> {
    return this.fetch(path, { mode: "navigate" });
  }
}

/** The body a fetch result carries, or a marker for a network error / unhandled request. */
export function bodyOf(result: FetchResult): string {
  if (!result.handled) return "<not handled>";
  if ("error" in result) return "<network error>";
  return result.text;
}
