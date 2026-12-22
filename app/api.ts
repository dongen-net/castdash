import type CastDashApp from './app';
import type { JsonObject } from './lib/json';
import { isRecord } from './lib/json';

interface ApiArgs {
  homey: { app: CastDashApp };
  query: Record<string, string | undefined>;
  params: Record<string, string | undefined>;
  body: unknown;
}

const fields = (body: unknown): JsonObject => (isRecord(body) ? body : {});

module.exports = {
  getState({ homey, query }: ApiArgs) {
    return homey.app.dashboardState(query['hub'], query['key']);
  },

  async putSetpoint({ homey, body }: ApiArgs) {
    const { hub, key, value } = fields(body);
    return { value: await homey.app.setSetpoint(hub, key, value) };
  },

  async putMode({ homey, body }: ApiArgs) {
    const { hub, key, mode } = fields(body);
    return { mode: await homey.app.setMode(hub, key, mode) };
  },

  async getHubs({ homey }: ApiArgs) {
    return { hubs: homey.app.listHubs(), votos: await homey.app.listVotos() };
  },

  async putVoto({ homey, params, body }: ApiArgs) {
    await homey.app.linkVoto(params['id'], fields(body)['votoId']);
    return { ok: true };
  },

  async postKey({ homey, params }: ApiArgs) {
    await homey.app.renewKey(params['id']);
    return { ok: true };
  },
};
