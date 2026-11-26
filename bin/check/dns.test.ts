import { describe, expect, test } from "bun:test";
import { type DnsDeps, type DnsResolver, lookupHost } from "./dns";

const NS_IP = "9.9.9.1";

/** A fake DNS: the zone's nameservers know `records`, the public resolver knows only the zone. */
function fakeDns(opts: {
  records: Record<string, string[]>;
  zone?: string;
  nameserversDown?: boolean;
}) {
  const zone = opts.zone ?? "itsoffbrand.dev";
  const asked: { servers: string[]; name: string }[] = [];
  const resolver = (): DnsResolver => {
    let servers: string[] = [];
    const fail = (code: string) => Object.assign(new Error(code), { code });
    return {
      setServers: (list) => {
        servers = list;
      },
      resolveNs: async (name) => {
        asked.push({ servers, name });
        if (name === zone) return ["ns1.example"];
        throw fail("ENOTFOUND");
      },
      resolve4: async (name) => {
        asked.push({ servers, name });
        if (name === "ns1.example") return [NS_IP];
        if (!servers.includes(NS_IP))
          throw new Error("only the zone's nameservers know hosts here");
        if (opts.nameserversDown) throw fail("ETIMEOUT");
        const found = opts.records[name];
        if (!found) throw fail("ENOTFOUND");
        return found;
      },
    };
  };
  return { resolver, asked };
}

const noHttps = (() => {
  throw new Error("should not fall back to DNS over HTTPS");
}) as unknown as DnsDeps["fetch"];

describe("lookupHost", () => {
  test("asks the zone's own nameservers, which don't cache", async () => {
    const dns = fakeDns({ records: { "acme.itsoffbrand.dev": ["1.2.3.4"] } });
    expect(
      await lookupHost("acme.itsoffbrand.dev", {
        resolver: dns.resolver,
        fetch: noHttps,
      })
    ).toEqual({
      state: "exists",
      address: "1.2.3.4",
    });
    expect(dns.asked.at(-1)).toEqual({
      servers: [NS_IP],
      name: "acme.itsoffbrand.dev",
    });
  });

  test("a name the nameservers don't have is missing", async () => {
    const dns = fakeDns({ records: {} });
    expect(
      await lookupHost("new.itsoffbrand.dev", {
        resolver: dns.resolver,
        fetch: noHttps,
      })
    ).toEqual({
      state: "missing",
      address: null,
    });
  });

  test("finds the zone above a deeper host", async () => {
    const dns = fakeDns({
      records: { "a.b.acme.co.uk": ["5.6.7.8"] },
      zone: "acme.co.uk",
    });
    const answer = await lookupHost("a.b.acme.co.uk", {
      resolver: dns.resolver,
      fetch: noHttps,
    });
    expect(answer.state).toBe("exists");
  });

  test("falls back to public DNS over HTTPS when the nameservers don't answer", async () => {
    const dns = fakeDns({ records: {}, nameserversDown: true });
    let url = "";
    const https = (async (u: string) => {
      url = u;
      return Response.json({
        Status: 0,
        Answer: [{ type: 1, data: "4.3.2.1" }],
      });
    }) as unknown as DnsDeps["fetch"];
    expect(
      await lookupHost("acme.itsoffbrand.dev", {
        resolver: dns.resolver,
        fetch: https,
      })
    ).toEqual({
      state: "exists",
      address: "4.3.2.1",
    });
    expect(url).toContain("cloudflare-dns.com");
  });

  test("unknown when nothing answers, so the caller tries as usual", async () => {
    const dns = fakeDns({ records: {}, nameserversDown: true });
    const down = (async () => {
      throw new Error("offline");
    }) as unknown as DnsDeps["fetch"];
    expect(
      (
        await lookupHost("acme.itsoffbrand.dev", {
          resolver: dns.resolver,
          fetch: down,
        })
      ).state
    ).toBe("unknown");
  });
});
