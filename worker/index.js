// Server-only entry point. Never place payment credentials in frontend assets.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      // No public financial or credential endpoints until authorization and
      // payment reconciliation are implemented and verified.
      return new Response(JSON.stringify({error:'Not found'}), {
        status:404,
        headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}
      });
    }
    return env.ASSETS.fetch(request);
  }
};
