const TIMEOUT_MS = 10_000;

export class DeniedError extends Error {}

export class HomeyClient {
  #base;
  #credentials;

  constructor({ homey, hub, key }) {
    this.#base = `${homey}/api/app/net.dongen.castdash`;
    this.#credentials = { hub, key };
  }

  state() {
    return this.#request(`/state?${new URLSearchParams(this.#credentials)}`);
  }

  async setSetpoint(value) {
    return (await this.#put('/setpoint', { value })).value;
  }

  async setMode(mode) {
    return (await this.#put('/mode', { mode })).mode;
  }

  #put(path, fields) {
    return this.#request(path, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...this.#credentials, ...fields }),
    });
  }

  async #request(path, options = {}) {
    const response = await fetch(this.#base + path, { ...options, cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.status === 403) throw new DeniedError();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }
}
