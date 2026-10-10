// Compatibility entry point: the MVP now needs its API and local D1 preview.
process.argv = [process.execPath, process.argv[1], 'dev'];
await import('./scripts/run-framework.mjs');
