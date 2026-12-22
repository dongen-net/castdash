/** Stand-ins for the SDK base classes; each test supplies the `homey` object its subject uses. */
export class App {
  homey: unknown;
  readonly errors: unknown[][] = [];
  log(): void {
    // Silent in tests.
  }
  error(...args: unknown[]): void {
    this.errors.push(args);
  }
}

export class Device {}
export class Driver {}

export default { App, Device, Driver };
