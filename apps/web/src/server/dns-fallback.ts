import dns from 'node:dns';

const globalForDns = globalThis as unknown as { __dcDnsPatched?: boolean };

/** Falls back to public DNS (8.8.8.8 / 1.1.1.1) when local OS DNS refuses a lookup. */
export function installDnsFallback(): void {
  if (globalForDns.__dcDnsPatched) return;
  globalForDns.__dcDnsPatched = true;

  const originalLookup = dns.lookup.bind(dns);
  const resolver = new dns.Resolver();
  resolver.setServers(['8.8.8.8', '1.1.1.1']);

  (dns as unknown as { lookup: typeof dns.lookup }).lookup = ((
    hostname: string,
    optionsOrCallback: dns.LookupOptions | ((err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void),
    maybeCallback?: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void,
  ) => {
    const options = typeof optionsOrCallback === 'function' ? {} : (optionsOrCallback ?? {});
    const callback = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback!;

    return originalLookup(hostname, options, (err, address, family) => {
      if (!err) return callback(null, address as never, family);
      resolver.resolve4(hostname, (resolveErr, addrs) => {
        if (resolveErr || !addrs?.length) return callback(err, address as never, family);
        if (options && typeof options === 'object' && options.all) {
          return callback(null, addrs.map(a => ({ address: a, family: 4 })), undefined);
        }
        return callback(null, addrs[0], 4);
      });
    });
  }) as typeof dns.lookup;
}
