import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server, TLSSocket } from 'node:tls';
import { createServer } from 'node:tls';
import type { CastConnection } from '../lib/castClient';
import { connectToCastDevice } from '../lib/castClient';
import type { CastMessage } from '../lib/castFrame';
import { encodeFrame, FrameReader } from '../lib/castFrame';
import type { JsonObject } from '../lib/json';

const NS_RECEIVER = 'urn:x-cast:com.google.cast.receiver';
const NS_HEARTBEAT = 'urn:x-cast:com.google.cast.tp.heartbeat';
const NS_APP = 'urn:x-cast:test';
const APP = { appId: 'APP', sessionId: 'S1', transportId: 'T1', isIdleScreen: false, namespaces: [{ name: NS_APP }] };

type Handler = (message: CastMessage, json: JsonObject, reply: (from: string, namespace: string, payload: unknown) => void) => void;

/** A Cast device on localhost, with a throwaway certificate like the self-signed one of a real device. */
class FakeHub {
  readonly received: { to: string; json: JsonObject }[] = [];
  handler: Handler = () => undefined;
  private readonly sockets = new Set<TLSSocket>();
  private constructor(private readonly server: Server) {}

  static async start(): Promise<FakeHub> {
    const dir = mkdtempSync(join(tmpdir(), 'castdash-'));
    const [key, cert] = [join(dir, 'key.pem'), join(dir, 'cert.pem')];
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=hub', '-keyout', key, '-out', cert], { stdio: 'ignore' });
    const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) });
    rmSync(dir, { recursive: true });
    const hub = new FakeHub(server);
    server.on('secureConnection', (socket) => hub.accept(socket));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return hub;
  }

  connect(): Promise<CastConnection> {
    return connectToCastDevice({ host: '127.0.0.1', port: (this.server.address() as AddressInfo).port });
  }

  dropConnections(): void {
    for (const socket of this.sockets) socket.destroy();
  }

  async close(): Promise<void> {
    this.dropConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  private accept(socket: TLSSocket): void {
    this.sockets.add(socket);
    const reader = new FrameReader();
    const reply = (sourceId: string, namespace: string, payload: unknown): void => {
      socket.write(encodeFrame({ sourceId, destinationId: '*', namespace, payload: JSON.stringify(payload) }));
    };
    socket.on('error', () => undefined);
    socket.on('data', (chunk: Buffer) => {
      for (const message of reader.push(chunk)) {
        const json = JSON.parse(message.payload) as JsonObject;
        this.received.push({ to: message.destinationId, json });
        this.handler(message, json, reply);
      }
    });
  }
}

describe('Cast connection', () => {
  let hub: FakeHub;
  let connection: CastConnection;

  beforeEach(async () => {
    hub = await FakeHub.start();
    connection = await hub.connect();
  });

  afterEach(async () => {
    connection.close();
    await hub.close();
  });

  it('reads the running apps', async () => {
    hub.handler = (_message, json, reply) => {
      if (json['type'] === 'GET_STATUS') reply('receiver-0', NS_RECEIVER, { type: 'RECEIVER_STATUS', requestId: json['requestId'], status: { applications: [APP] } });
    };
    await expect(connection.apps()).resolves.toEqual([{ ...APP, namespaces: [NS_APP] }]);
    expect(hub.received[0]).toEqual({ to: 'receiver-0', json: { type: 'CONNECT' } });
  });

  it('reads an empty list when nothing runs', async () => {
    hub.handler = (_message, json, reply) => {
      if (json['type'] === 'GET_STATUS') reply('receiver-0', NS_RECEIVER, { type: 'RECEIVER_STATUS', requestId: json['requestId'], status: { volume: {} } });
    };
    await expect(connection.apps()).resolves.toEqual([]);
  });

  it('waits after a launch until the app accepts messages', async () => {
    hub.handler = (_message, json, reply) => {
      if (json['type'] !== 'LAUNCH') return;
      reply('receiver-0', NS_RECEIVER, { type: 'RECEIVER_STATUS', requestId: json['requestId'], status: { applications: [{ ...APP, namespaces: [] }] } });
      reply('receiver-0', NS_RECEIVER, { type: 'RECEIVER_STATUS', requestId: 0, status: { applications: [APP] } });
    };
    await expect(connection.launch('APP', NS_APP)).resolves.toMatchObject({ sessionId: 'S1', namespaces: [NS_APP] });
  });

  it('reports why a launch is refused', async () => {
    hub.handler = (_message, json, reply) => {
      if (json['type'] === 'LAUNCH') reply('receiver-0', NS_RECEIVER, { type: 'LAUNCH_ERROR', requestId: json['requestId'], reason: 'NOT_FOUND' });
    };
    await expect(connection.launch('APP', NS_APP)).rejects.toThrow('LAUNCH_ERROR NOT_FOUND');
  });

  it('connects to the app and sends it a message', async () => {
    const arrived = new Promise<void>((resolve) => {
      hub.handler = (message) => {
        if (message.namespace === NS_APP) resolve();
      };
    });
    await connection.send({ ...APP, namespaces: [NS_APP] }, NS_APP, { url: 'x' });
    await arrived;
    expect(hub.received.slice(-2)).toEqual([
      { to: 'T1', json: { type: 'CONNECT' } },
      { to: 'T1', json: { url: 'x' } },
    ]);
  });

  it('refuses to send over a closed connection', async () => {
    connection.close();
    await expect(connection.send({ ...APP, namespaces: [NS_APP] }, NS_APP, {})).rejects.toThrow('gesloten');
  });

  it('answers a heartbeat', async () => {
    const pong = new Promise<void>((resolve) => {
      hub.handler = (_message, json, reply) => {
        if (json['type'] === 'GET_STATUS') reply('receiver-0', NS_HEARTBEAT, { type: 'PING' });
        if (json['type'] === 'PONG') resolve();
      };
    });
    const status = connection.apps();
    await pong;
    connection.close();
    await expect(status).rejects.toThrow('gesloten');
  });

  it('fails a pending request when the Hub drops the connection', async () => {
    hub.handler = () => hub.dropConnections();
    await expect(connection.apps()).rejects.toThrow();
  });
});

it('rejects when nothing listens on the address', async () => {
  const hub = await FakeHub.start();
  await hub.close();
  await expect(connectToCastDevice({ host: '127.0.0.1', port: 1 })).rejects.toThrow('ECONNREFUSED');
});
