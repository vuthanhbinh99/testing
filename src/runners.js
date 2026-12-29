// Các công cụ test mà tool tự nhận ra. Thêm công cụ mới bằng cách thêm một mục vào RUNNERS.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseJest, parseJUnit } from './results.js';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

// Tìm file chạy của một gói npm, đi dần lên thư mục cha như Node (hỗ trợ monorepo).
function npmBin(dir, packageName, binName) {
  for (let current = dir; ; current = path.dirname(current)) {
    const packageDir = path.join(current, 'node_modules', packageName);
    const manifest = path.join(packageDir, 'package.json');
    if (existsSync(manifest)) {
      const { bin } = readJson(manifest);
      return path.join(packageDir, typeof bin === 'string' ? bin : bin[binName]);
    }
    if (path.dirname(current) === current) return null;
  }
}

function composerBin(dir, file) {
  const full = path.join(dir, 'vendor', file);
  return existsSync(full) ? full : null;
}

const phpArgs = (dir, bin, out) => {
  const hasConfig = ['phpunit.xml', 'phpunit.xml.dist', 'phpunit.dist.xml'].some((name) => existsSync(path.join(dir, name)));
  return [bin, '--log-junit', out, ...(hasConfig ? [] : ['tests'])];
};

const npm = { manifest: 'package.json', dependencyKeys: ['dependencies', 'devDependencies'], install: 'npm install' };
const composer = { manifest: 'composer.json', dependencyKeys: ['require', 'require-dev'], install: 'composer install' };

export const RUNNERS = [
  {
    ...npm,
    id: 'vitest',
    name: 'Vitest',
    package: 'vitest',
    findBin: (dir) => npmBin(dir, 'vitest', 'vitest'),
    command: (dir, bin, out) => ({ command: process.execPath, args: [bin, 'run', '--reporter=junit', `--outputFile=${out}`] }),
    parse: parseJUnit,
  },
  {
    ...npm,
    id: 'jest',
    name: 'Jest',
    package: 'jest',
    findBin: (dir) => npmBin(dir, 'jest', 'jest'),
    command: (dir, bin, out) => ({ command: process.execPath, args: [bin, '--json', `--outputFile=${out}`] }),
    parse: parseJest,
  },
  {
    ...npm,
    id: 'playwright',
    name: 'Playwright',
    package: '@playwright/test',
    level: 'e2e',
    findBin: (dir) => npmBin(dir, '@playwright/test', 'playwright'),
    command: (dir, bin, out) => ({
      command: process.execPath,
      args: [bin, 'test', '--reporter=junit'],
      env: { PLAYWRIGHT_JUNIT_OUTPUT_FILE: out, PLAYWRIGHT_JUNIT_OUTPUT_NAME: out },
    }),
    parse: parseJUnit,
  },
  {
    ...composer,
    id: 'pest',
    name: 'Pest',
    package: 'pestphp/pest',
    findBin: (dir) => composerBin(dir, 'pestphp/pest/bin/pest'),
    command: (dir, bin, out) => ({ command: 'php', args: phpArgs(dir, bin, out) }),
    parse: parseJUnit,
  },
  {
    ...composer,
    id: 'phpunit',
    name: 'PHPUnit',
    package: 'phpunit/phpunit',
    // Pest chạy luôn cả test PHPUnit, nên không chạy PHPUnit lần nữa.
    supersededBy: 'pest',
    findBin: (dir) => composerBin(dir, 'phpunit/phpunit/phpunit'),
    command: (dir, bin, out) => ({ command: 'php', args: phpArgs(dir, bin, out) }),
    parse: parseJUnit,
  },
];

// Tìm công cụ test được khai báo trong một file package.json hoặc composer.json.
export function detectRunners(manifestFile) {
  const manifestName = path.basename(manifestFile);
  const dir = path.dirname(manifestFile);
  const manifest = readJson(manifestFile);
  const found = RUNNERS.filter(
    (runner) => runner.manifest === manifestName && runner.dependencyKeys.some((key) => manifest[key]?.[runner.package]),
  );
  return found
    .filter((runner) => !found.some((other) => other.id === runner.supersededBy))
    .map((runner) => ({ runner, dir, bin: runner.findBin(dir) }));
}
