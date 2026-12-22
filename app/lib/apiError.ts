/** Homey copies `statusCode` from an error thrown by an API handler into the HTTP response. */
export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
