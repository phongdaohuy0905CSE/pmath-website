import type { APIRoute } from 'astro';

export const prerender = false;

function getOmrBaseUrl(): string {
  const raw =
    import.meta.env.OMR_SERVICE_URL ||
    process.env.OMR_SERVICE_URL ||
    'http://127.0.0.1:8000';
  return raw.replace(/\/+$/, '');
}

async function proxyRequest(request: Request, pathParam: string | undefined): Promise<Response> {
  const cleanPath = (pathParam || '').replace(/^\/+/, '');
  if (!cleanPath) {
    return new Response(JSON.stringify({ detail: 'Thiếu đường dẫn API OMR.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const incomingUrl = new URL(request.url);
  const targetUrl = `${getOmrBaseUrl()}/api/${cleanPath}${incomingUrl.search}`;

  const forwardHeaders = new Headers();
  const passThrough = ['content-type', 'x-admin-secret', 'accept'];
  for (const name of passThrough) {
    const val = request.headers.get(name);
    if (val) forwardHeaders.set(name, val);
  }

  const hasBody = !['GET', 'HEAD'].includes(request.method.toUpperCase());

  try {
    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers: forwardHeaders,
      body: hasBody ? await request.arrayBuffer() : undefined,
    });

    const respHeaders = new Headers();
    const ct = upstream.headers.get('content-type');
    if (ct) respHeaders.set('Content-Type', ct);
    const cd = upstream.headers.get('content-disposition');
    if (cd) respHeaders.set('Content-Disposition', cd);
    respHeaders.set('Cache-Control', 'no-store');

    return new Response(await upstream.arrayBuffer(), {
      status: upstream.status,
      headers: respHeaders,
    });
  } catch {
    return new Response(
      JSON.stringify({
        detail:
          'Không kết nối được tới máy chủ chấm phiếu OMR. Vui lòng kiểm tra OMR_SERVICE_URL hoặc khởi động omr-service.',
      }),
      {
        status: 502,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }
    );
  }
}

export const ALL: APIRoute = ({ request, params }) => proxyRequest(request, params.path);
