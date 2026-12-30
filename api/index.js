import { createVercelHandler } from "../server/vercelHandler.js";

export function createApiEntryPoint(handler) {
  return (request, response) => {
    const incomingUrl = new URL(request.url, "https://vercel.invalid");
    const apiPath = incomingUrl.searchParams.get("apiPath");

    if (apiPath !== null) {
      incomingUrl.searchParams.delete("apiPath");
      request.url = `/api/${apiPath}${incomingUrl.search}`;
    }

    return handler(request, response);
  };
}

export default createApiEntryPoint(createVercelHandler());
