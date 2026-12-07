// Native (Android/iOS) dependencies that Capacitor plugins declare, so a test can check that each one is
// covered by licenses/native/. The Capacitor core itself is MIT and listed with the JS packages.

// annotationProcessor is left out: it runs at build time and is not packaged into the app.
const GRADLE_DEPENDENCY = /^[ \t]*(?:implementation|api|runtimeOnly)[ \t]*(?:\([ \t]*)?["']([^"']+)["']/gm;
// `.package(url: "...", ...)` or `.package(name: "...", path: "...")`; the version requirement is not needed.
const SWIFT_PACKAGE_DEPENDENCY = /\.package\(\s*(?:name:\s*"([^"]*)"\s*,\s*)?(?:url|path):\s*"([^"]+)"/g;
/**
 * Capacitor itself, in the forms a plugin's Package.swift can name it: the prebuilt `capacitor-swift-pm`
 * package (Capacitor 8 plugins), the `capacitor` source repository (Capacitor 9 plugins), and the
 * `capacitor-ios` source package `cap sync` rewrites either to.
 */
const CAPACITOR_SWIFT_PACKAGES = new Set(['capacitor-swift-pm', 'capacitor', 'capacitor-ios']);

/**
 * "group:artifact:version" for fixed versions, "group:artifact" when the version is a gradle variable
 * (e.g. `$androidxAppCompatVersion`) or absent. Skips file/project dependencies and Capacitor core.
 */
export function parseGradleDependencies(gradle: string): string[] {
  return [...gradle.matchAll(GRADLE_DEPENDENCY)]
    .map(([, spec = '']) => spec.split('@')[0]!.split(':'))
    .filter(([group]) => group !== 'com.capacitorjs')
    .map(([group, artifact, version]) =>
      version && !version.startsWith('$') ? `${group}:${artifact}:${version}` : `${group}:${artifact}`);
}

/** SwiftPM's identity for a package location: its last path component, lowercased, without `.git`. */
function swiftPackageIdentity(location: string): string {
  const components = location.split('/').filter(Boolean); // drops the empty ones a trailing slash leaves
  return (components.at(-1) ?? '').replace(/\.git$/, '').toLowerCase();
}

/** Identities of the Swift packages a Package.swift depends on, excluding Capacitor. */
export function parseSwiftPackageDependencies(packageSwift: string): string[] {
  return [...packageSwift.matchAll(SWIFT_PACKAGE_DEPENDENCY)]
    .filter(([, name]) => !CAPACITOR_SWIFT_PACKAGES.has(name ?? ''))
    .map(([, , location = '']) => swiftPackageIdentity(location))
    .filter(identity => !CAPACITOR_SWIFT_PACKAGES.has(identity));
}
