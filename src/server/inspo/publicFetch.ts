import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { normalizeItemUrl } from "../../lib/inspo";
import { EditorError } from "./http";

const blocked = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked.addSubnet(network, prefix, "ipv4");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
for (const [network, prefix] of [
  ["2001::", 32],
  ["2001:db8::", 32],
  ["2002::", 16],
] as const)
  blocked.addSubnet(network, prefix, "ipv6");

function publicAddress(address: string): boolean {
  const family = isIP(address);
  return family === 4
    ? !blocked.check(address, "ipv4")
    : family === 6 &&
        globalV6.check(address, "ipv6") &&
        !blocked.check(address, "ipv6");
}

export async function publicTarget(
  value: string,
): Promise<{ url: URL; address: string; family: number }> {
  let url: URL;
  try {
    url = normalizeItemUrl(value);
  } catch {
    throw new EditorError("Enter a public website URL.");
  }
  if (url.port && url.port !== "443" && url.port !== "80")
    throw new EditorError("Use a public HTTP or HTTPS URL.");
  if (
    isIP(url.hostname.replace(/^\[|\]$/g, "")) ||
    /\.(localhost|local|internal|test|invalid)$/i.test(url.hostname)
  )
    throw new EditorError("Only public websites can be previewed.");
  let addresses;
  try {
    addresses = await lookup(url.hostname, { all: true });
  } catch {
    throw new EditorError(
      "This website couldn’t be reached. Check the URL.",
      422,
    );
  }
  if (
    !addresses.length ||
    addresses.some(({ address }) => !publicAddress(address))
  )
    throw new EditorError("Only public websites can be previewed.");
  const first = addresses[0]!;
  return { url, address: first.address, family: first.family };
}

/** DNS is pinned to the checked address, including for redirected resources. */
async function fetchPublic(value: string, limit: number) {
  const { url, address, family } = await publicTarget(value);
  return new Promise<{ status: number; location?: string; body: Buffer }>(
    (resolve, reject) => {
      const send = url.protocol === "https:" ? httpsRequest : httpRequest;
      const req = send(
        url,
        {
          headers: {
            "user-agent": "Mozilla/5.0 (compatible; InspoPreview/1.0)",
            host: url.host,
          },
          family,
          lookup: (_host, _options, callback) =>
            callback(null, address, family),
          timeout: 12_000,
        },
        (response) => {
          const chunks: Buffer[] = [];
          let size = 0;
          response.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > limit)
              req.destroy(
                new EditorError("This page is too large to preview.", 422),
              );
            else chunks.push(chunk);
          });
          response.on("end", () => {
            const { location } = response.headers;
            resolve({
              status: response.statusCode ?? 502,
              ...(location ? { location } : {}),
              body: Buffer.concat(chunks),
            });
          });
          response.on("error", reject);
        },
      );
      req.on("timeout", () =>
        req.destroy(
          new EditorError("This website took too long to respond.", 422),
        ),
      );
      req.on("error", reject);
      req.end();
    },
  );
}

/** A public page's or file's contents, following redirects. */
export async function fetchPublicPage(
  value: string,
  limit = 2_000_000,
): Promise<Buffer> {
  let url = value;
  for (let count = 0; count < 6; count++) {
    const { status, location, body } = await fetchPublic(url, limit);
    if (status >= 300 && status < 400 && location) {
      url = new URL(location, url).href;
      continue;
    }
    if (status >= 400)
      throw new EditorError(
        "This website couldn’t be reached. Check the URL.",
        422,
      );
    return body;
  }
  throw new EditorError("This website redirects too many times.", 422);
}
