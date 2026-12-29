export async function onRequest({ request, env }) {
  if (!env.RENDER_API_ORIGIN) {
    return Response.json({ error: "The API proxy is not configured." }, { status: 503 });
  }

  const incomingUrl = new URL(request.url);
  let apiOrigin;
  try {
    apiOrigin = new URL(env.RENDER_API_ORIGIN);
  } catch {
    return Response.json({ error: "The API proxy configuration is invalid." }, { status: 500 });
   }
  if (
    apiOrigin.protocol !== "https:"
    || apiOrigin.username
    || apiOrigin.password
    || apiOrigin.pathname !== "/"
    || apiOrigin.search
    || apiOrigin.hash
  ) {
    return Response.json({ error: "The API proxy configuration is invalid." }, { status: 500 });
  }

  const upstreamUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, apiOrigin);
  const forwardedRequest = new Request(upstreamUrl, request);
  const headers = new Headers(forwardedRequest.headers);
  headers.delete("host");
  headers.delete("x-forwarded-for");
  headers.set("x-forwarded-host", incomingUrl.host);
  headers.set("x-forwarded-proto", incomingUrl.protocol.slice(0, -1));
  const clientIp = request.headers.get("cf-connecting-ip");
  if (clientIp) headers.set("x-forwarded-for", clientIp);

  return fetch(new Request(forwardedRequest, { headers }), { redirect: "manual" });
}
