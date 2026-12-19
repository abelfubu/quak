import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateAgentArtifact, validateReviewId } from "./remote.js";
import { fileTokenStore, loadToken, publishToken, saveToken, type TokenStore } from "./rex.js";

export type ServeOptions = { id: string; host: string; port: number; origin: string; tokenEnv: string; tokenFile?: string };

export function parseServeArgs(args: string[]): ServeOptions {
  let id = "";
  let host = "";
  let port = 50304;
  let origin = "quak";
  let tokenEnv = "QUAK_REVIEW_TOKEN";
  let tokenFile: string | undefined;
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index];
    if (value === "--id") id = args[++index] ?? "";
    else if (value === "--host") host = args[++index] ?? "";
    else if (value === "--port") port = Number(args[++index]);
    else if (value === "--origin" || value === "--client") origin = args[++index] ?? "";
    else if (value === "--token-env") tokenEnv = args[++index] ?? "";
    else if (value === "--token-file") tokenFile = args[++index];
    else if (!value.startsWith("-") && !id) id = value;
    else throw new Error(`Unknown review serve option: ${value}`);
  }
  validateReviewId(id);
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Review serve requires --host HOST and a valid --port");
  return { id, host, port, origin, tokenEnv, tokenFile };
}

function authorized(request: IncomingMessage, token: string) {
  const header = request.headers.authorization;
  if (!header?.startsWith("Bearer ")) return false;
  const actual = Buffer.from(header.slice(7));
  const expected = Buffer.from(token);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function serveReview(options: ServeOptions, env: NodeJS.ProcessEnv = process.env, store: TokenStore = fileTokenStore) {
  const path = join(env.QUAK_REVIEW_DIR ?? join(env.HOME ?? "", ".quak", "reviews"), `${options.id}.json`);
  const source = readFileSync(path);
  if (source.byteLength > 20 * 1024 * 1024) throw new Error("Review artifact exceeds the 20 MiB size limit");
  const artifact = JSON.parse(source.toString("utf8")) as unknown;
  validateAgentArtifact(artifact, options.id);
  // Whitespace is not useful to an agent or the review UI. Keep the artifact file unchanged,
  // but send compact JSON through the one-shot transfer.
  const bytes = Buffer.from(JSON.stringify(artifact));
  let token = options.tokenFile ? readFileSync(options.tokenFile, "utf8").trim() : env[options.tokenEnv]?.trim();
  const generated = !token;
  if (!token) {
    token = loadToken(options.id, env, store) ?? randomBytes(32).toString("base64url");
    saveToken(options.id, token, env, store);
  }
  if (generated) await publishToken(options.id, token, env, options.host);
  const server = createServer((request, response: ServerResponse) => {
    if (request.method !== "GET" || request.url?.split("?")[0] !== "/review.json") {
      response.writeHead(404).end("Not found");
      return;
    }
    if (!authorized(request, token!)) {
      response.writeHead(401).end("Unauthorized");
      return;
    }
    response.writeHead(200, { "content-type": "application/json", "content-length": bytes.byteLength, "cache-control": "no-store" });
    response.end(bytes);
    server.close();
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Review server did not bind");
  console.log(`Serving ${options.id} on 127.0.0.1:${address.port}`);
  console.log(`quak review agent --remote ${options.host} --remote-port ${address.port} --id ${options.id} --client ${options.origin}`);
  console.log("Rex hosts can read the token with rex cp. The server exits after one successful download or five minutes.");
  const expiry = setTimeout(() => server.close(), 5 * 60_000);
  await new Promise<void>((resolve) => server.once("close", () => { clearTimeout(expiry); resolve(); }));
}
