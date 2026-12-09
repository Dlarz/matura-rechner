// Aufruf: node test/run-node.js  (oder: npm test)
import './calc.test.js';
import { run } from './harness.js';

const { failed } = await run();
process.exit(failed ? 1 : 0);
