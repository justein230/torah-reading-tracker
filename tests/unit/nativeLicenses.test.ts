import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  detectLicenseName,
  formatAndroidLicenses,
  formatIosPackages,
  parsePackageResolved,
  readSwiftPackages,
  type AboutLibrariesExport,
} from '../../scripts/native-licenses';

const APACHE = 'Apache License\n   Version 2.0, January 2004\n   ...terms...';
const MIT = 'MIT License\n\nPermission is hereby granted, free of charge, to any person...';

describe('formatAndroidLicenses', () => {
  const exported: AboutLibrariesExport = {
    libraries: [
      { uniqueId: 'androidx.core:core', artifactVersion: '1.17.0', name: 'Core', licenses: ['apache'] },
      { uniqueId: 'androidx.appcompat:appcompat', artifactVersion: '1.7.1', name: 'AppCompat', licenses: ['apache'] },
      { uniqueId: 'io.ionic.libs:ionfilesystem-android', artifactVersion: '1.1.1', name: 'Ionic FS',
        organization: { name: 'Ionic' }, licenses: ['mit'] },
    ],
    licenses: {
      apache: { name: 'Apache License 2.0', content: APACHE },
      mit: { name: 'MIT License', content: MIT },
    },
  };

  it('lists libraries as group:artifact:version', () => {
    const markdown = formatAndroidLicenses(exported);
    expect(markdown).toContain('`androidx.appcompat:appcompat:1.7.1`');
    expect(markdown).toContain('`io.ionic.libs:ionfilesystem-android:1.1.1`');
  });

  it('prints each license text once, however many libraries share it', () => {
    const markdown = formatAndroidLicenses(exported);
    expect(markdown.match(/\.\.\.terms\.\.\./g)).toHaveLength(1);
    expect(markdown).toContain('Covers: `androidx.appcompat:appcompat:1.7.1`, `androidx.core:core:1.17.0`');
  });

  it('puts the license shared by the most libraries first and is stable for a given input', () => {
    const markdown = formatAndroidLicenses(exported);
    expect(markdown.indexOf('## Apache License 2.0')).toBeLessThan(markdown.indexOf('## MIT License'));
    expect(formatAndroidLicenses(exported)).toBe(markdown);
  });

  it('credits the organization, falling back to the developers', () => {
    const markdown = formatAndroidLicenses({
      libraries: [
        { uniqueId: 'a:with-org', name: 'With org', organization: { name: 'Acme' }, developers: [{ name: 'Ann' }], licenses: ['mit'] },
        { uniqueId: 'a:with-devs', name: 'With devs', developers: [{ name: 'Ann' }, { name: 'Bob' }], licenses: ['mit'] },
      ],
      licenses: { mit: { name: 'MIT License', content: MIT } },
    });
    expect(markdown).toContain('- With org: Acme');
    expect(markdown).toContain('- With devs: Ann, Bob');
  });

  it('accepts license objects inline in a library', () => {
    const markdown = formatAndroidLicenses({
      libraries: [{ uniqueId: 'a:inline', licenses: [{ name: 'MIT License', content: MIT }] }],
    });
    expect(markdown).toContain('## MIT License');
    expect(markdown).toContain('`a:inline`');
  });

  it('refuses to write a file with a library that has no license text, naming it', () => {
    expect(() => formatAndroidLicenses({
      libraries: [
        { uniqueId: 'a:fine', licenses: [{ name: 'MIT License', content: MIT }] },
        { uniqueId: 'a:unlicensed', artifactVersion: '1.0', licenses: ['no-text'] },
      ],
      licenses: { 'no-text': { name: 'License' } },
    })).toThrow(/No license text for: a:unlicensed:1\.0/);
  });

  describe('libraries with several licenses', () => {
    const dual: AboutLibrariesExport = {
      libraries: [{ uniqueId: 'a:dual', artifactVersion: '2.0', name: 'Dual', licenses: ['apache', 'mit'] }],
      licenses: {
        apache: { name: 'Apache License 2.0', content: APACHE },
        mit: { name: 'MIT License', content: MIT },
      },
    };

    it('prints every license text under a joined heading', () => {
      const markdown = formatAndroidLicenses(dual);
      expect(markdown).toContain('## Apache License 2.0 + MIT License\n\nCovers: `a:dual:2.0`');
      expect(markdown).toContain('Apache License 2.0:\n\n```text\n' + APACHE);
      expect(markdown).toContain('MIT License:\n\n```text\n' + MIT);
    });

    it('refuses a library when any one of its licenses has no text, naming both', () => {
      expect(() => formatAndroidLicenses({
        libraries: [{ uniqueId: 'a:dual', licenses: ['apache', 'no-text'] }],
        licenses: { apache: { name: 'Apache License 2.0', content: APACHE }, 'no-text': { name: 'Other License' } },
      })).toThrow(/No license text for: a:dual \(Other License\)/);
    });

    it('fills a missing text by license id, but not by library id, which could not tell the licenses apart', () => {
      const input: AboutLibrariesExport = {
        libraries: [{ uniqueId: 'a:dual', licenses: ['apache', 'MIT'] }],
        licenses: { apache: { name: 'Apache License 2.0', content: APACHE }, MIT: { name: 'MIT', spdxId: 'MIT' } },
      };
      expect(() => formatAndroidLicenses(input, { 'a:dual': MIT })).toThrow(/No license text for: a:dual \(MIT\)/);
      expect(formatAndroidLicenses(input, { MIT })).toContain('## Apache License 2.0 + MIT License');
    });
  });

  describe('text overrides', () => {
    const noText: AboutLibrariesExport = {
      libraries: [
        { uniqueId: 'net.zetetic:sqlcipher-android', artifactVersion: '4.17.0', name: 'SQLCipher', licenses: ['abc123'] },
        { uniqueId: 'androidx.core:core', artifactVersion: '1.17.0', licenses: ['Apache-2.0'] },
      ],
      licenses: {
        abc123: { name: '' },
        'Apache-2.0': { name: 'The Apache License, Version 2.0', spdxId: 'Apache-2.0' },
      },
    };

    it('fills in missing text by library id or by license id', () => {
      const markdown = formatAndroidLicenses(noText, {
        'net.zetetic:sqlcipher-android': 'Redistribution and use in source and binary forms, with or without',
        'Apache-2.0': APACHE,
      });
      expect(markdown).toContain('## BSD license\n\nCovers: `net.zetetic:sqlcipher-android:4.17.0`');
      expect(markdown).toContain('## Apache License 2.0\n\nCovers: `androidx.core:core:1.17.0`');
    });

    it('prefers the text the build tool exported over an override', () => {
      const markdown = formatAndroidLicenses(
        { libraries: [{ uniqueId: 'a:b', licenses: [{ name: 'X', content: 'exported text' }] }] },
        { 'a:b': 'override text' },
      );
      expect(markdown).toContain('exported text');
      expect(markdown).not.toContain('override text');
    });
  });

  it('uses a longer code fence when the license text contains backticks', () => {
    const markdown = formatAndroidLicenses({
      libraries: [{ uniqueId: 'a:ticks', licenses: [{ name: 'X', content: 'see ```code```' }] }],
    });
    expect(markdown).toContain('````text\nsee ```code```\n````');
  });

  it('starts with the do-not-edit header', () => {
    expect(formatAndroidLicenses(exported)).toMatch(/^# Android libraries\n\nGenerated by `npm run licenses:android`/);
  });
});

const BSD = 'Copyright (c) 2025, ZETETIC LLC\nRedistribution and use in source and binary forms, with or without modification, are permitted.';

describe('formatIosPackages', () => {
  const packages = [
    { identity: 'ion-ios-filesystem', version: '2.0.1', licenseTexts: [MIT] },
    { identity: 'zipfoundation', version: '0.9.21', licenseTexts: [MIT] },
    { identity: 'sqlcipher.swift', version: '4.21.0', licenseTexts: [BSD] },
  ];

  it('lists each package as identity@version', () => {
    const markdown = formatIosPackages(packages);
    for (const name of ['ion-ios-filesystem@2.0.1', 'zipfoundation@0.9.21', 'sqlcipher.swift@4.21.0']) {
      expect(markdown).toContain('`' + name + '`');
    }
  });

  it('groups packages with identical license text and names the license', () => {
    const markdown = formatIosPackages(packages);
    expect(markdown).toContain('## MIT License\n\nCovers: `ion-ios-filesystem@2.0.1`, `zipfoundation@0.9.21`');
    expect(markdown).toContain('## BSD license\n\nCovers: `sqlcipher.swift@4.21.0`');
    expect(markdown.match(/Permission is hereby granted/g)).toHaveLength(1);
  });

  it('starts with the do-not-edit header', () => {
    expect(formatIosPackages(packages)).toMatch(/^# iOS libraries\n\nGenerated by `npm run licenses:ios`/);
  });

  it('refuses to write a file with a package that has no license file, naming it', () => {
    expect(() => formatIosPackages([...packages, { identity: 'unlicensed', version: '1.0.0', licenseTexts: [] }]))
      .toThrow(/No license text for: unlicensed@1\.0\.0/);
  });

  it('refuses a package whose license file is empty', () => {
    expect(() => formatIosPackages([{ identity: 'blank', version: '1.0.0', licenseTexts: ['  \n'] }]))
      .toThrow(/No license text for: blank@1\.0\.0/);
  });

  it('prints each license file of a package with several, under a joined heading', () => {
    const markdown = formatIosPackages([{ identity: 'dual', version: '1.0.0', licenseTexts: [APACHE, MIT] }]);
    expect(markdown).toContain('## Apache License 2.0 + MIT License\n\nCovers: `dual@1.0.0`');
    expect(markdown).toContain('Apache License 2.0:\n\n```text\n' + APACHE);
    expect(markdown).toContain('MIT License:\n\n```text\n' + MIT);
  });

  it('names every license when one file holds more than one', () => {
    const markdown = formatIosPackages([{ identity: 'both', version: '1.0.0', licenseTexts: [`${MIT}\n\n${APACHE}`] }]);
    expect(markdown).toContain('## Apache License 2.0 + MIT License');
  });

  it('names a group after its package when the license is not recognised', () => {
    const markdown = formatIosPackages([{ identity: 'odd', version: '1.0.0', licenseTexts: ['Custom terms apply.'] }]);
    expect(markdown).toContain('## odd');
  });

  it('uses an override by package identity in place of the checkout text, and to fill a missing one', () => {
    const markdown = formatIosPackages(
      [
        { identity: 'sqlcipher.swift', version: '4.21.0', licenseTexts: [`${BSD}\n\n# Begin SQLite README.md`] },
        { identity: 'no-file', version: '1.0.0', licenseTexts: [] },
      ],
      { 'sqlcipher.swift': BSD, 'no-file': MIT },
    );
    expect(markdown).not.toContain('SQLite README');
    expect(markdown).toContain('Covers: `sqlcipher.swift@4.21.0`');
    expect(markdown).toContain('## MIT License\n\nCovers: `no-file@1.0.0`');
  });
});

describe('parsePackageResolved', () => {
  it('reads each pin\'s identity and version, falling back to the branch or a short revision', () => {
    const resolved = JSON.stringify({
      pins: [
        { identity: 'zipfoundation', kind: 'remoteSourceControl', location: 'https://github.com/weichsel/ZIPFoundation.git',
          state: { revision: 'e7048f0569f0ba37df26f8357f560b9d25e9a284', version: '0.9.21' } },
        { identity: 'on-branch', state: { revision: 'abc1234def', branch: 'main' } },
        { identity: 'at-revision', state: { revision: 'abc1234def' } },
      ],
      version: 3,
    });
    expect(parsePackageResolved(resolved)).toEqual([
      { identity: 'zipfoundation', version: '0.9.21' },
      { identity: 'on-branch', version: 'main' },
      { identity: 'at-revision', version: 'abc1234' },
    ]);
  });

  it('rejects the old format without a pins list', () => {
    expect(() => parsePackageResolved(JSON.stringify({ object: { pins: [] }, version: 1 }))).toThrow(/no pins list/);
  });
});

describe('readSwiftPackages', () => {
  let dir = '';
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function setUp(pins: string[], checkouts: Record<string, Record<string, string>>) {
    dir = mkdtempSync(path.join(tmpdir(), 'swift-packages-'));
    const resolved = path.join(dir, 'Package.resolved');
    writeFileSync(resolved, JSON.stringify({ pins: pins.map(identity => ({ identity, state: { revision: 'abcdef0', version: '1.0.0' } })) }));
    for (const [checkout, files] of Object.entries(checkouts)) {
      mkdirSync(path.join(dir, 'checkouts', checkout), { recursive: true });
      for (const [file, text] of Object.entries(files)) writeFileSync(path.join(dir, 'checkouts', checkout, file), text);
    }
    mkdirSync(path.join(dir, 'checkouts'), { recursive: true });
    return [resolved, path.join(dir, 'checkouts')] as const;
  }

  it('matches checkouts to identities ignoring case and reads only their LICENSE files, in name order', () => {
    const [resolved, checkouts] = setUp(['sqlcipher.swift'], {
      'SQLCipher.swift': { 'LICENSE.md': 'bsd', 'LICENCE-extra': 'extra', 'README.md': 'readme', 'Package.swift': '' },
    });
    expect(readSwiftPackages(resolved, checkouts)).toEqual([
      { identity: 'sqlcipher.swift', version: '1.0.0', licenseTexts: ['extra', 'bsd'] },
    ]);
  });

  it('gives a package with no LICENSE file no texts, for formatIosPackages to refuse', () => {
    const [resolved, checkouts] = setUp(['bare'], { bare: { 'README.md': 'readme' } });
    expect(readSwiftPackages(resolved, checkouts)).toEqual([{ identity: 'bare', version: '1.0.0', licenseTexts: [] }]);
  });

  it('fails when a pinned package has not been checked out', () => {
    const [resolved, checkouts] = setUp(['missing'], {});
    expect(() => readSwiftPackages(resolved, checkouts)).toThrow(/No checkout of missing/);
  });
});

describe('detectLicenseName', () => {
  it.each([
    [APACHE, 'Apache License 2.0'],
    [MIT, 'MIT License'],
    ['Redistribution and use in source and binary forms, with or without', 'BSD license'],
    ['Custom terms.', undefined],
  ])('recognises %j', (text, expected) => {
    expect(detectLicenseName(text)).toBe(expected);
  });
});
