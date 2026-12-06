import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseGradleDependencies, parseSwiftPackageDependencies } from '../../scripts/native-dependencies';

describe('parseGradleDependencies', () => {
  it('keeps fixed versions and drops variable versions and @aar suffixes', () => {
    const gradle = `
      implementation "androidx.appcompat:appcompat:$androidxAppCompatVersion"
      implementation 'androidx.room:room-runtime:2.6.1'
      implementation 'net.zetetic:sqlcipher-android:4.17.0@aar'
      implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:$kotlinxCoroutinesVersion")`;
    expect(parseGradleDependencies(gradle)).toEqual([
      'androidx.appcompat:appcompat',
      'androidx.room:room-runtime:2.6.1',
      'net.zetetic:sqlcipher-android:4.17.0',
      'org.jetbrains.kotlinx:kotlinx-coroutines-core',
    ]);
  });

  it('ignores annotation processors and test dependencies, which are not packaged into the app', () => {
    const gradle = `
      annotationProcessor 'androidx.room:room-compiler:2.6.1'
      testImplementation "junit:junit:$junitVersion"
      androidTestImplementation "androidx.test.ext:junit:$androidxJunitVersion"`;
    expect(parseGradleDependencies(gradle)).toEqual([]);
  });

  it('ignores file, project and Capacitor core dependencies', () => {
    const gradle = `
      implementation fileTree(dir: 'libs', include: ['*.jar'])
      implementation project(':capacitor-android')
      implementation "com.capacitorjs:core:$capacitorVersion"`;
    expect(parseGradleDependencies(gradle)).toEqual([]);
  });
});

describe('parseSwiftPackageDependencies', () => {
  it('lists the lowercased identities of the remote packages, whatever the version requirement', () => {
    const packageSwift = `
      dependencies: [
        .package(url: "https://github.com/sqlcipher/SQLCipher.swift.git", from: "4.14.0"),
        .package(url: "https://github.com/weichsel/ZIPFoundation", .upToNextMajor(from: "0.9.0")),
        .package(url: "https://github.com/ionic-team/ion-ios-filesystem.git/", exact: "2.0.1")
      ],`;
    expect(parseSwiftPackageDependencies(packageSwift)).toEqual(['sqlcipher.swift', 'zipfoundation', 'ion-ios-filesystem']);
  });

  it('excludes Capacitor as published (capacitor-swift-pm, capacitor) and as cap sync rewrites it (capacitor-ios)', () => {
    const packageSwift = `
      .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "8.0.0"),
      .package(url: "https://github.com/ionic-team/capacitor.git", from: "9.0.0"),
      .package(name: "capacitor-ios", path: "../../@capacitor/ios"),
      .package(name: "capacitor-ios", path: "../ios"),
      .package(url: "https://github.com/weichsel/ZIPFoundation.git", from: "0.9.0")`;
    expect(parseSwiftPackageDependencies(packageSwift)).toEqual(['zipfoundation']);
  });

  it('keeps other local packages, named by their folder', () => {
    expect(parseSwiftPackageDependencies('.package(name: "Helpers", path: "../SharedHelpers")')).toEqual(['sharedhelpers']);
  });
});

// Every native dependency declared by the Capacitor plugins (and Capacitor core and our own app module)
// must appear in licenses/native/. Fails when a generated file is stale: run `npm run licenses:android`
// or `npm run licenses:ios` (see docs/LICENSES.md).
describe('licenses/native/', () => {
  const notices = readdirSync('licenses/native')
    .filter(file => file.endsWith('.md'))
    .map(file => readFileSync(path.join('licenses/native', file), 'utf-8'))
    .join('\n');
  const { dependencies } = JSON.parse(readFileSync('package.json', 'utf-8'));
  const packages = Object.keys(dependencies).filter(name => /^@capacitor(-community)?\//.test(name));

  const gradleFiles = [
    ...packages.flatMap(name => [
      path.join('node_modules', name, 'android', 'build.gradle'),
      path.join('node_modules', name, 'capacitor', 'build.gradle'), // Capacitor core keeps its module here
    ]),
    path.join('android', 'app', 'build.gradle'),
  ];
  const declared = [
    ...gradleFiles.filter(existsSync).flatMap(file => parseGradleDependencies(readFileSync(file, 'utf-8'))),
    ...packages
      .map(name => path.join('node_modules', name, 'Package.swift'))
      .filter(existsSync)
      .flatMap(file => parseSwiftPackageDependencies(readFileSync(file, 'utf-8'))),
  ];

  it('finds the native dependencies of the installed Capacitor plugins', () => {
    expect(declared.length).toBeGreaterThan(0);
  });

  // The version is left out: Gradle and SwiftPM may resolve a newer one than the plugin asks for.
  // Android libraries are listed as group:artifact:version, Swift packages as identity@version.
  it.each([...new Set(declared.map(dependency => dependency.split(':').slice(0, 2).join(':')))])('covers %s', (dependency) => {
    const listed = new RegExp('`' + dependency.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([:@][^`]*)?`');
    expect(notices).toMatch(listed);
  });
});
