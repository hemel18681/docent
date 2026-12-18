/**
 * Retrieval check: for each question in eval/questions.json, does the right
 * file (and page, if given) appear in the top results of /api/search?
 *
 * Run it after changing chunk size, the embedding model or RETRIEVAL_MIN_VECTOR_SCORE:
 *   API_URL=http://localhost:3001 ADMIN_TOKEN=... npm run eval
 * Questions with "expect": null must return nothing (they test "not found").
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

interface Case {
  question: string;
  expect: { file: string; page?: number } | null;
}

const apiUrl = (process.env.API_URL ?? 'http://localhost:3001').replace(/\/+$/, '');
const topK = Number(process.env.EVAL_TOP_K ?? 3);
const file = process.env.EVAL_FILE ?? join(__dirname, '..', 'eval', 'questions.json');

async function main() {
  const cases = JSON.parse(readFileSync(file, 'utf8')) as Case[];
  const headers: Record<string, string> = {};
  if (process.env.ADMIN_TOKEN) headers.Authorization = `Bearer ${process.env.ADMIN_TOKEN}`;

  let passed = 0;
  for (const testCase of cases) {
    const url = `${apiUrl}/api/search?q=${encodeURIComponent(testCase.question)}&limit=${topK}`;
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`Search failed with HTTP ${response.status}: ${await response.text()}`);
    const hits = (await response.json()) as { filename: string; page: number }[];

    const ok = testCase.expect
      ? hits.some(
          (hit) =>
            hit.filename === testCase.expect!.file &&
            (testCase.expect!.page === undefined || hit.page === testCase.expect!.page),
        )
      : hits.length === 0;
    if (ok) passed++;
    const got = hits.map((hit) => `${hit.filename} p${hit.page}`).join(', ') || 'nothing';
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${testCase.question}  →  ${got}`);
  }

  const rate = cases.length ? Math.round((passed / cases.length) * 100) : 0;
  console.log(`\n${passed}/${cases.length} passed (${rate}%) with top ${topK}`);
  process.exitCode = passed === cases.length ? 0 : 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
