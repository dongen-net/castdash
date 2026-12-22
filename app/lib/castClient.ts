import { connect } from 'node:tls';
import type { TLSSocket } from 'node:tls';
import type { CastMessage } from './castFrame';
import { encodeFrame, FrameReader } from './castFrame';
import type { JsonObject } from './json';
import { isRecord } from './json';

export interface CastApp {
  appId: string;
  sessionId: string;
  transportId: string;
  isIdleScreen: boolean;
  namespaces: string[];
}

export interface CastConnection {
  apps(): Promise<CastApp[]>;
  /** Resolves once the app listens on the namespace; a message sent earlier would be lost. */
  launch(appId: string, namespace: string): Promise<CastApp>;
  stop(sessionId: string): Promise<void>;
  /** Resolves once the message is written to the connection; the app does not confirm it. */
  send(app: CastApp, namespace: string, payload: Record<string, unknown>): Promise<void>;
  close(): void;
}

export interface CastAddress {
  host: string;
  port: number;
}

const SENDER = 'sender-castdash';
const RECEIVER = 'receiver-0';
const NS_CONNECTION = 'urn:x-cast:com.google.cast.tp.connection';
const NS_HEARTBEAT = 'urn:x-cast:com.google.cast.tp.heartbeat';
const NS_RECEIVER = 'urn:x-cast:com.google.cast.receiver';

const CONNECT_TIMEOUT_MS = 10_000;
const REPLY_TIMEOUT_MS = 10_000;
/** A cold start of a web receiver on a Nest Hub takes several seconds. */
const LAUNCH_TIMEOUT_MS = 30_000;

interface Waiter {
  /** Returns true when the message settles this waiter. */
  offer(message: CastMessage, json: JsonObject): boolean;
  fail(err: Error): void;
}

function parseJson(text: string): JsonObject | null {
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export function parseApps(json: JsonObject): CastApp[] {
  const status = json['status'];
  const applications = isRecord(status) ? status['applications'] : undefined;
  if (!Array.isArray(applications)) return [];
  return applications.filter(isRecord).map((app) => ({
    appId: text(app['appId']),
    sessionId: text(app['sessionId']),
    transportId: text(app['transportId']),
    isIdleScreen: app['isIdleScreen'] === true,
    namespaces: Array.isArray(app['namespaces']) ? app['namespaces'].filter(isRecord).map((n) => text(n['name'])) : [],
  }));
}

class TlsCastConnection implements CastConnection {
  private readonly reader = new FrameReader();
  private readonly waiters = new Set<Waiter>();
  private requestId = 0;
  private failure: Error | null = null;

  constructor(private readonly socket: TLSSocket) {
    socket.on('data', (chunk: Buffer) => this.receive(chunk));
    socket.on('error', (err) => this.fail(err));
    socket.on('close', () => this.fail(new Error('De Hub verbrak de verbinding')));
    this.write(RECEIVER, NS_CONNECTION, { type: 'CONNECT' });
  }

  async apps(): Promise<CastApp[]> {
    return parseApps(await this.request({ type: 'GET_STATUS' }, REPLY_TIMEOUT_MS));
  }

  async launch(appId: string, namespace: string): Promise<CastApp> {
    const ready = (json: JsonObject): CastApp | undefined =>
      parseApps(json).find((app) => app.appId === appId && app.transportId !== '' && app.namespaces.includes(namespace));
    const requestId = this.nextRequestId();
    // The reply to LAUNCH can precede the moment the app has registered its namespaces; later status broadcasts carry requestId 0.
    const launched = this.wait<CastApp>(LAUNCH_TIMEOUT_MS, 'starten van de app', (message, json) => {
      if (message.namespace !== NS_RECEIVER) return undefined;
      if (json['requestId'] === requestId && json['type'] !== 'RECEIVER_STATUS' && json['type'] !== 'LAUNCH_STATUS') {
        throw new Error(`Starten geweigerd door de Hub: ${text(json['type'])} ${text(json['reason'])}`.trim());
      }
      return ready(json);
    });
    this.write(RECEIVER, NS_RECEIVER, { type: 'LAUNCH', appId, requestId });
    return launched;
  }

  async stop(sessionId: string): Promise<void> {
    await this.request({ type: 'STOP', sessionId }, REPLY_TIMEOUT_MS);
  }

  send(app: CastApp, namespace: string, payload: JsonObject): Promise<void> {
    this.write(app.transportId, NS_CONNECTION, { type: 'CONNECT' });
    return new Promise((resolve, reject) => {
      if (this.failure) {
        reject(this.failure);
        return;
      }
      this.write(app.transportId, namespace, payload, (err) => (err ? reject(err) : resolve()));
    });
  }

  close(): void {
    this.fail(new Error('Verbinding gesloten'));
    this.socket.end();
    this.socket.destroySoon();
  }

  private nextRequestId(): number {
    this.requestId += 1;
    return this.requestId;
  }

  private async request(payload: JsonObject, timeoutMs: number): Promise<JsonObject> {
    const requestId = this.nextRequestId();
    const reply = this.wait<JsonObject>(timeoutMs, `antwoord op ${text(payload['type'])}`, (message, json) => {
      if (message.namespace !== NS_RECEIVER || json['requestId'] !== requestId) return undefined;
      if (json['type'] !== 'RECEIVER_STATUS') throw new Error(`De Hub weigerde ${text(payload['type'])}: ${text(json['reason'])}`);
      return json;
    });
    this.write(RECEIVER, NS_RECEIVER, { ...payload, requestId });
    return reply;
  }

  private wait<T>(timeoutMs: number, what: string, match: (message: CastMessage, json: JsonObject) => T | undefined): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (this.failure) {
        reject(this.failure);
        return;
      }
      const timer = setTimeout(() => waiter.fail(new Error(`Geen ${what} binnen ${timeoutMs / 1000} s`)), timeoutMs);
      const settle = (): void => {
        clearTimeout(timer);
        this.waiters.delete(waiter);
      };
      const waiter: Waiter = {
        offer: (message, json) => {
          const result = match(message, json);
          if (result === undefined) return false;
          settle();
          resolve(result);
          return true;
        },
        fail: (err) => {
          settle();
          reject(err);
        },
      };
      this.waiters.add(waiter);
    });
  }

  private write(destinationId: string, namespace: string, payload: JsonObject, done?: (err?: Error | null) => void): void {
    if (this.failure) return;
    this.socket.write(encodeFrame({ sourceId: SENDER, destinationId, namespace, payload: JSON.stringify(payload) }), done);
  }

  private receive(chunk: Buffer): void {
    let messages: CastMessage[];
    try {
      messages = this.reader.push(chunk);
    } catch (err) {
      this.socket.destroy(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    for (const message of messages) this.dispatch(message);
  }

  private dispatch(message: CastMessage): void {
    const json = parseJson(message.payload);
    if (!json) return;
    if (message.namespace === NS_HEARTBEAT && json['type'] === 'PING') {
      this.write(message.sourceId, NS_HEARTBEAT, { type: 'PONG' });
      return;
    }
    for (const waiter of [...this.waiters]) {
      try {
        if (waiter.offer(message, json)) return;
      } catch (err) {
        waiter.fail(err instanceof Error ? err : new Error(String(err)));
        return;
      }
    }
  }

  private fail(err: Error): void {
    this.failure ??= err;
    for (const waiter of [...this.waiters]) waiter.fail(this.failure);
  }
}

export function connectToCastDevice({ host, port }: CastAddress): Promise<CastConnection> {
  return new Promise((resolve, reject) => {
    // Cast devices present a self-signed certificate; there is no CA to verify against.
    const socket = connect({ host, port, rejectUnauthorized: false });
    const onError = (err: Error): void => {
      socket.destroy();
      reject(err);
    };
    socket.setTimeout(CONNECT_TIMEOUT_MS, () => onError(new Error('De Hub reageert niet')));
    socket.once('error', onError);
    socket.once('secureConnect', () => {
      socket.setTimeout(0);
      socket.off('error', onError);
      resolve(new TlsCastConnection(socket));
    });
  });
}
