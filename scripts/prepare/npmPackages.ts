import type { Version, Versions } from './config.js';

// Matches an `@NpmPackage` annotation, as the generator of the versions files
// in vaadin/flow-components does.
const ANNOTATION = /@NpmPackage\(\s*value\s*=\s*"([^"]+)"\s*,\s*version\s*=\s*"([^"]+)"\s*\)/gu;

// The packages are declared for the Lit mode, as the platform declared them
// and as the component jars pin them: the web components of a Flow component
// are what a Lit application installs, while a React application gets them
// from the React component packages.
const MODE = 'lit';

/**
 * Reads the npm packages a Java source declares with `@NpmPackage`, by package
 * name. A package declared by several classes of one module, as the classes of
 * one web component do, is expected to declare the same version everywhere.
 */
export function parseNpmPackages(source: string, origin = 'the source'): ReadonlyMap<string, string> {
  const packages = new Map<string, string>();

  for (const [, npmName, version] of source.matchAll(ANNOTATION)) {
    const declared = packages.get(npmName);
    if (declared !== undefined && declared !== version) {
      throw new Error(`Conflicting versions for ${npmName} in ${origin}: '${declared}' and '${version}'`);
    }
    packages.set(npmName, version);
  }

  return packages;
}

/**
 * Downloads the given Java sources, each once, so that everything read from
 * them comes from the same revision of the files.
 */
export async function fetchSources(urls: readonly URL[]): Promise<ReadonlyArray<readonly [URL, string]>> {
  return Promise.all(
    urls.map(async (url) => {
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Could not read ${url.toString()}: ${res.status} ${res.statusText}`);
      }
      return [url, await res.text()] as const;
    }),
  );
}

/**
 * Reads the npm packages the given Java sources declare, by package name. The
 * same package may be declared by several of them, as long as the version
 * matches, which is what the version update in vaadin/flow-components keeps it
 * at.
 */
export function npmPackagesIn(sources: ReadonlyArray<readonly [URL, string]>): ReadonlyMap<string, string> {
  const packages = new Map<string, string>();

  for (const [url, contents] of sources) {
    for (const [npmName, version] of parseNpmPackages(contents, url.toString())) {
      const declared = packages.get(npmName);
      if (declared !== undefined && declared !== version) {
        throw new Error(`Conflicting versions for ${npmName} in ${url.toString()}: '${declared}' and '${version}'`);
      }
      packages.set(npmName, version);
    }
  }

  return packages;
}

/**
 * Finds the version any section of the platform versions declares for an npm
 * package, by the `npmName` the entry carries rather than by its own name,
 * which is only a label.
 */
export function findNpmVersion(versions: Versions, npmName: string): string | undefined {
  for (const section of Object.values(versions)) {
    if (typeof section !== 'object') {
      continue;
    }
    for (const entry of Object.values(section as Record<string, Version>)) {
      if (entry.npmName === npmName && entry.jsVersion) {
        return entry.jsVersion;
      }
    }
  }

  return undefined;
}

/**
 * Adds the npm packages read from the component annotations to the `core`
 * section of the platform versions, leaving alone any package the platform
 * declares itself. That way the versions the platform still declares stay
 * authoritative, on a maintenance branch that declares them all, and the
 * annotations fill in only what it has stopped declaring.
 *
 * An entry is named after the package without its scope, as the platform names
 * them and as the versions files of the component jars do.
 */
export function withNpmPackages(versions: Versions, packages: ReadonlyMap<string, string>): Versions {
  const core = { ...versions.core };

  for (const [npmName, jsVersion] of packages) {
    if (findNpmVersion(versions, npmName) !== undefined) {
      continue;
    }
    core[npmName.replace(/^@[^/]+\//u, '')] = { jsVersion, mode: MODE, npmName };
  }

  return { ...versions, core };
}

// The npm packages of the React components, which are released with the web
// components and at their version.
export const REACT_PACKAGES = ['@vaadin/react-components', '@vaadin/react-components-pro'] as const;

// The packages a React component package depends on that an application still
// declares itself: the theme, which the theme modules of vaadin/flow-components
// declare and which no React package brings for them.
const NOT_EXCLUDED = new Set(['@vaadin/vaadin-lumo-styles', '@vaadin/vaadin-themable-mixin']);

type PackageManifest = Readonly<{
  dependencies?: Readonly<Record<string, string>>;
  name?: string;
  version?: string;
}>;

/**
 * Makes the entry of a React component package from its published npm
 * manifest. Its `exclusions` are the web component packages it brings, which
 * a React application leaves out of its `package.json`: the `@vaadin`
 * packages it depends on, except the other React packages and the theme.
 */
export function reactComponentFrom(manifest: PackageManifest): Version {
  const { name: npmName, version: jsVersion } = manifest;
  if (!npmName || !jsVersion) {
    throw new Error(`The npm manifest declares no name or version: ${JSON.stringify({ npmName, jsVersion })}`);
  }

  const reactPackages: ReadonlySet<string> = new Set(REACT_PACKAGES);
  const exclusions = Object.keys(manifest.dependencies ?? {})
    .filter((dep) => dep.startsWith('@vaadin/') && !reactPackages.has(dep) && !NOT_EXCLUDED.has(dep))
    .sort((a, b) => a.localeCompare(b));

  return { exclusions, jsVersion, mode: 'react', npmName };
}

/**
 * Reads the React component packages at the given version from the npm
 * registry. vaadin/flow-components no longer lists what they bring in one
 * place, as each component module names its React package in its own pom, so
 * the published packages, which declare it as their dependencies, are read.
 */
export async function fetchReactComponents(
  npmNames: readonly string[],
  version: string,
  registry: URL,
): Promise<Versions['react']> {
  const entries = await Promise.all(
    npmNames.map(async (npmName) => {
      const url = new URL(`${npmName}/${version}`, registry);
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Could not read ${url.toString()}: ${res.status} ${res.statusText}`);
      }
      const entry = reactComponentFrom((await res.json()) as PackageManifest);
      return [npmName.replace(/^@[^/]+\//u, ''), entry] as const;
    }),
  );

  return Object.fromEntries(entries);
}

/**
 * Adds the React component packages read from the component sources to the
 * `react` section of the platform versions, leaving alone any the platform
 * declares itself, as a maintenance branch still does.
 */
export function withReactComponents(versions: Versions, react: Versions['react']): Versions {
  const merged = { ...versions.react };

  for (const [name, entry] of Object.entries(react)) {
    if (entry.npmName && findNpmVersion(versions, entry.npmName) === undefined) {
      merged[name] = entry;
    }
  }

  return { ...versions, react: merged };
}

/**
 * Returns the text to write for a `package.json` file with the given contents
 * and updated JSON, or `undefined` when the JSON is unchanged. The text keeps
 * the final newline of the original contents, or the lack of one: npm and the
 * Flow alignment step write the root `package.json` with one, Flow writes the
 * test applications' without, and changing it makes a diff of its own.
 */
export function updatedPackageJsonContents(originalContents: string, json: unknown): string | undefined {
  const contents = JSON.stringify(json, undefined, 2);
  if (contents === originalContents.trim()) {
    return undefined;
  }
  return originalContents.endsWith('\n') ? `${contents}\n` : contents;
}
