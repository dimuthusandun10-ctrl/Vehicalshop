import { onRequestPost as handleDeleteAuthUser } from './functions/api/delete-auth-user.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === '/api/delete-auth-user') {
      if (request.method === 'POST') {
        return handleDeleteAuthUser({ request, env, ctx });
      }
      return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json; charset=utf-8' }
      });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  }
};
