export const appApi: { current: unknown } = { current: null };

export const HomeyAPI = { createAppAPI: (): Promise<unknown> => Promise.resolve(appApi.current) };
