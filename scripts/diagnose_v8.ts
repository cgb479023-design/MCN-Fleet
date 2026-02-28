import fs from 'fs';
import path from 'path';

process.on('uncaughtException', (err) => {
    fs.writeFileSync('v8_runtime_error.log', err.stack || err.message);
    process.exit(1);
});

process.on('unhandledRejection', (reason: any) => {
    fs.writeFileSync('v8_runtime_error.log', reason?.stack || String(reason));
    process.exit(1);
});

const run = async () => {
    try {
        await import('./stress_test_v8.ts');
    } catch (err: any) {
        fs.writeFileSync('v8_runtime_error.log', err.stack || err.message);
        process.exit(1);
    }
};

run();
