import {handlePortableRequest} from './lib/portable-web.mjs';

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path.startsWith('/api/') || path === '/mcp') return await handlePortableRequest(request, env);
    return await env.ASSETS.fetch(request);
  },
};
