// Đọc kết quả của các công cụ test về một dạng chung:
// { level, tool, file, name, status: 'pass' | 'fail' | 'skip', ms, error, warnings }

import path from 'node:path';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { levelOf } from './levels.js';
import { stripAnsi, toPosix } from './text.js';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  parseTagValue: false,
  parseAttributeValue: false,
  isArray: (name) => ['testsuite', 'testcase', 'failure', 'error'].includes(name),
  // File kết quả do công cụ test trên máy tạo ra, có thể chứa hàng nghìn ký tự &lt; &gt; trong thông báo lỗi.
  htmlEntities: true, // Để đọc cả ký tự mã hóa dạng số như &#7895;
  processEntities: { enabled: true, maxTotalExpansions: Infinity, maxExpandedLength: Infinity },
});

export function makeResult(fields) {
  return { status: 'pass', ms: 0, error: null, warnings: [], ...fields };
}

// cwd là nơi công cụ test chạy, root là thư mục gốc của dự án. Báo cáo ghi đường dẫn tính từ root.
function relativeFile(file, { cwd, root }) {
  return file ? toPosix(path.relative(root, path.resolve(cwd, file))) : '';
}

// Định dạng JUnit XML: Vitest, Playwright, PHPUnit, Pest, pytest, Maven, Gradle... đều xuất được.
export function parseJUnit(xml, { tool, cwd, root, level }) {
  const valid = XMLValidator.validate(xml);
  if (valid !== true) throw new Error(`File kết quả của ${tool} không phải XML hợp lệ: ${valid.err.msg}`);
  const document = parser.parse(xml);
  const results = [];

  const visit = (suite, inheritedFile) => {
    const suiteFile = suite['@file'] || inheritedFile;
    for (const child of suite.testsuite ?? []) if (isObject(child)) visit(child, suiteFile);
    for (const test of suite.testcase ?? []) results.push(readCase(test, suiteFile));
  };

  const readCase = (test, suiteFile) => {
    const classname = test['@classname'] ?? '';
    // Vitest ghi đường dẫn file vào classname, PHPUnit ghi vào file, Playwright ghi vào tên suite.
    const looksLikeFile = /[\\/]|\.(jsx?|tsx?|mjs|cjs|mts|cts)$/.test(classname);
    // Pest ghi file dạng "tests/A.php::tên test".
    const ownFile = test['@file']?.split('::')[0];
    const file = relativeFile(ownFile || suiteFile || (looksLikeFile ? classname : ''), { cwd, root });
    const problems = [...(test.failure ?? []), ...(test.error ?? [])];
    return makeResult({
      tool,
      level: level ?? levelOf(file || classname),
      file: file || classname,
      name: test['@name'] ?? '(không tên)',
      status: problems.length ? 'fail' : 'skipped' in test ? 'skip' : 'pass',
      ms: Number(test['@time'] ?? 0) * 1000 || 0,
      error: problems.length ? problems.map(readProblem).join('\n\n') : null,
    });
  };

  if (isObject(document.testsuites)) visit(document.testsuites);
  else visit({ testsuite: document.testsuite ?? [] });
  return results;
}

const isObject = (value) => value !== null && typeof value === 'object';
const cleanText = (text) => stripAnsi(text ?? '').replaceAll('\r', '').trim();

function readProblem(problem) {
  if (!isObject(problem)) return cleanText(problem) || 'Test lỗi nhưng không có thông báo.';
  const body = cleanText(problem['#text']);
  const message = cleanText(problem['@message']);
  if (!body) return message || 'Test lỗi nhưng không có thông báo.';
  return !message || body.includes(message) ? body : `${message}\n${body}`;
}

const JEST_STATUS = { passed: 'pass', failed: 'fail' };

export function parseJest(json, { tool, cwd, root }) {
  const results = [];
  for (const suite of JSON.parse(json).testResults) {
    const file = relativeFile(suite.name, { cwd, root });
    const level = levelOf(file);
    for (const test of suite.assertionResults) {
      const status = JEST_STATUS[test.status] ?? 'skip';
      results.push(
        makeResult({
          tool,
          level,
          file,
          name: [...test.ancestorTitles, test.title].join(' > '),
          status,
          ms: test.duration ?? 0,
          error: status === 'fail' ? stripAnsi(test.failureMessages.join('\n\n')).trim() : null,
        }),
      );
    }
    // File test không chạy được (sai cú pháp, thiếu thư viện): Jest không liệt kê test nào.
    if (suite.status === 'failed' && !suite.assertionResults.some((test) => test.status === 'failed')) {
      results.push(makeResult({ tool, level, file, name: 'Không chạy được file test', status: 'fail', error: stripAnsi(suite.message).trim() }));
    }
  }
  return results;
}
