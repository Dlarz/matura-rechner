/** Minimaler Test-Runner ohne Abhaengigkeiten (laeuft in Node und im Browser). */
const tests = [];

export function test(name, fn) {
  tests.push({ name, fn });
}

export function eq(actual, expected, msg = '') {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg ? msg + ': ' : ''}erwartet ${e}, erhalten ${a}`);
}

export function ok(cond, msg = 'Bedingung nicht erfuellt') {
  if (!cond) throw new Error(msg);
}

export async function run(log = console.log) {
  let passed = 0, failed = 0;
  const results = [];
  for (const t of tests) {
    const t0 = Date.now();
    try {
      await t.fn();
      passed++;
      results.push({ name: t.name, ok: true, ms: Date.now() - t0 });
      log(`  ok   ${t.name} (${Date.now() - t0} ms)`);
    } catch (err) {
      failed++;
      results.push({ name: t.name, ok: false, error: String(err?.message ?? err) });
      log(`  FAIL ${t.name}\n       ${err?.message ?? err}`);
    }
  }
  log(`\n${passed} bestanden, ${failed} fehlgeschlagen`);
  return { passed, failed, results };
}
