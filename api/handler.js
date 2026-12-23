import app from '../server/index.js';

export default function handler(request, response) {
  // Vercel rewrites /api/<route> to this single function and passes the
  // original API path in the `route` query parameter for Express to dispatch.
  const url = new URL(request.url, `https://${request.headers.host || 'localhost'}`);
  const route = url.searchParams.get('route');
  if (route) {
    url.searchParams.delete('route');
    request.url = `/api/${route}${url.search ? url.search : ''}`;
  }
  return app(request, response);
}
