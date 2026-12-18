// Runs Jest with --experimental-vm-modules on every platform (Windows included).
// pdf.js, used by pdf-parse, loads its worker with a dynamic import(), which Jest's
// sandbox allows only with that flag. The real server does not need it.
require(require.resolve('jest/bin/jest'));
