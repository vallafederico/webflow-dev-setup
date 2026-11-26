import { Resolver } from "node:dns/promises";

/** `missing` only when DNS answers, and has no A record for the name. */
export type PublicLookup = "exists" | "missing" | "unknown";

export interface HostAnswer {
  state: PublicLookup;
  /** The first A record, when there is one. */
  address: string | null;
}

/** The parts of node's `Resolver` this file uses, so tests can fake them. */
export interface DnsResolver {
  setServers(servers: string[]): void;
  resolveNs(name: string): Promise<string[]>;
  resolve4(name: string): Promise<string[]>;
}

export interface DnsDeps {
  resolver: () => DnsResolver;
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
}

const defaults: DnsDeps = {
  resolver: () => new Resolver({ timeout: 3000, tries: 2 }),
  fetch: (input, init) => fetch(input, init),
};

const PUBLIC = ["1.1.1.1", "8.8.8.8"];
const NO_NAME = new Set(["ENOTFOUND", "ENODATA"]);

/**
 * Whether `host` has an A record, asked of the zone's own nameservers.
 *
 * A public resolver remembers "no such name" for the zone's negative TTL,
 * 30 minutes on Cloudflare. Asking it while the first build runs means it
 * keeps saying "missing" for up to 30 minutes after the domain exists. The
 * zone's nameservers don't cache, so they answer as soon as the build has
 * created it. When they can't be reached, Cloudflare's public DNS answers.
 *
 * Neither path asks this computer's resolver about `host`, so a lookup made
 * before the domain exists doesn't leave the browser unable to open it.
 */
export async function lookupHost(
  host: string,
  deps: DnsDeps = defaults
): Promise<HostAnswer> {
  return (await authoritative(host, deps)) ?? (await overHttps(host, deps));
}

async function authoritative(
  host: string,
  deps: DnsDeps
): Promise<HostAnswer | null> {
  try {
    const servers = await zoneServers(host, deps);
    if (!servers.length) return null;
    const auth = deps.resolver();
    auth.setServers(servers);
    try {
      const records = await auth.resolve4(host);
      return records.length
        ? { state: "exists", address: records[0] }
        : { state: "missing", address: null };
    } catch (error) {
      if (NO_NAME.has((error as { code?: string }).code ?? ""))
        return { state: "missing", address: null };
      return null;
    }
  } catch {
    return null;
  }
}

/** The addresses of the nameservers for the closest zone above `host`. */
async function zoneServers(host: string, deps: DnsDeps): Promise<string[]> {
  const pub = deps.resolver();
  pub.setServers(PUBLIC);
  const labels = host.split(".");
  // The host itself may not exist yet, so start one label up. Stop before the
  // TLD: nobody's project is a zone of its own at `dev` or `com`.
  for (let i = 1; i < labels.length - 1; i++) {
    const zone = labels.slice(i).join(".");
    let names: string[];
    try {
      names = await pub.resolveNs(zone);
    } catch {
      continue;
    }
    if (!names.length) continue;
    const addresses = await Promise.all(
      names.map((name) => pub.resolve4(name).catch(() => [] as string[]))
    );
    return addresses.flat();
  }
  return [];
}

async function overHttps(host: string, deps: DnsDeps): Promise<HostAnswer> {
  try {
    const response = await deps.fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`,
      {
        headers: { accept: "application/dns-json" },
        signal: AbortSignal.timeout(5000),
      }
    );
    const answer = (await response.json()) as {
      Status?: number;
      Answer?: { type: number; data: string }[];
    };
    // Cloudflare's zones answer a missing name with NOERROR and no records,
    // not NXDOMAIN (3). A failed query lets fetch try as usual.
    if (answer.Status === 3) return { state: "missing", address: null };
    if (answer.Status !== 0) return { state: "unknown", address: null };
    const address =
      answer.Answer?.find((record) => record.type === 1)?.data ?? null;
    return { state: address ? "exists" : "missing", address };
  } catch {
    return { state: "unknown", address: null };
  }
}
