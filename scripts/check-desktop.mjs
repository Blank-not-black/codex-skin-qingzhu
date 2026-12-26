import { inspectBundle, inspectDesktop, target } from '../src/adapter/bundle.mjs';
import { discover } from '../src/runtime/host.mjs';

// An explicit resources path is accepted only for read-only diagnostics.
const app = process.argv[2] ? null : await discover();
const report = app ? await inspectDesktop(app) : await inspectBundle(process.argv[2]);
console.log(report);
console.log('Baseline:', target.packageVersion, '/', target.appVersion);
if (!app) console.log('Resources only, Windows package identity and version not verified.');
else console.log('Static checks passed. The live page layout must still match before painting.');
if (app) console.log('Current profile:', app.running ? 'busy (new launch blocked)' : 'idle', '- read-only check');
