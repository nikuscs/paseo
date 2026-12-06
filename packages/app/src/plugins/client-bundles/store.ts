import type {
  DaemonClient,
  PluginClientBundle,
  PluginClientBundleStore,
} from "@getpaseo/client/internal/daemon-client";

type CatalogPlugin = Awaited<ReturnType<DaemonClient["getPluginCatalog"]>>[number];

/** Kept beside the host's bundles; bundle pruning leaves it alone. */
const CATALOG_FILE = "catalog.json";

/** Each adapter is scoped to one host. Writes publish a complete file/record atomically. */
export interface PluginBundleFiles {
  list(): Promise<string[]>;
  read(name: string): Promise<string>;
  writeAtomic(name: string, contents: string): Promise<void>;
  remove(name: string): Promise<void>;
}

export function createPluginClientBundleStore(
  files: PluginBundleFiles,
  sha256: (contents: string) => Promise<string>,
): PluginClientBundleStore {
  const verified = new Set<string>();
  const filename = (bundle: PluginClientBundle) =>
    `${encodeURIComponent(bundle.id)}.${bundle.clientBundleHash}.js`;
  return {
    async load() {
      const bundles: PluginClientBundle[] = [];
      for (const name of await files.list()) {
        try {
          const match = /^(.*)\.([a-f0-9]{64})\.js$/.exec(name);
          if (!match) continue;
          const id = decodeURIComponent(match[1]!);
          const clientBundleHash = match[2]!;
          const clientBundle = await files.read(name);
          if ((await sha256(clientBundle)) !== clientBundleHash) continue;
          verified.add(name);
          bundles.push({ id, clientBundleHash, clientBundle });
        } catch {
          // Missing, unreadable or corrupt files are cache misses, never executable code.
        }
      }
      return bundles;
    },
    async replace(bundles) {
      const retained = new Set<string>();
      for (const bundle of bundles) {
        const name = filename(bundle);
        retained.add(name);
        if (verified.has(name)) continue;
        await files.writeAtomic(name, bundle.clientBundle);
        verified.add(name);
      }
      for (const name of await files.list()) {
        if (retained.has(name) || name === CATALOG_FILE) continue;
        await files.remove(name);
        verified.delete(name);
      }
    },
  };
}

/** The host's last plugin catalog, so its plugins install before the host connects. */
export interface PluginCatalogCache {
  /** Entries whose bundle is still cached and verified; an empty list on any miss. */
  load(): Promise<CatalogPlugin[]>;
  save(catalog: readonly CatalogPlugin[]): Promise<void>;
}

/**
 * Saves each catalog entry without its bundle, which the bundle store already keeps by hash, and
 * joins them again on load. An entry whose bundle is missing, changed or unverified is left out,
 * so a stale or tampered file never becomes executable code.
 */
export function createPluginCatalogCache(
  files: PluginBundleFiles,
  sha256: (contents: string) => Promise<string>,
): PluginCatalogCache {
  return {
    async load() {
      let saved: unknown;
      try {
        saved = JSON.parse(await files.read(CATALOG_FILE));
      } catch {
        return [];
      }
      if (!Array.isArray(saved)) return [];
      const bundles = new Map(
        (await createPluginClientBundleStore(files, sha256).load()).map((bundle) => [
          bundle.id,
          bundle,
        ]),
      );
      return saved.flatMap((entry: Partial<CatalogPlugin> | null) => {
        const bundle = typeof entry?.id === "string" ? bundles.get(entry.id) : undefined;
        if (!bundle || bundle.clientBundleHash !== entry?.clientBundleHash) return [];
        return [{ ...entry, clientBundle: bundle.clientBundle } as CatalogPlugin];
      });
    },
    async save(catalog) {
      const entries = catalog.flatMap(({ clientBundle: _bundle, ...entry }) =>
        entry.clientBundleHash ? [entry] : [],
      );
      await files.writeAtomic(CATALOG_FILE, JSON.stringify(entries));
    },
  };
}
