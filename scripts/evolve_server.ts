import { spawn } from 'child_process';
import fs from 'fs';

async function startAndVerify() {
    console.log('Starting server evolution...');
    const logFile = 'server_evolution.log';
    if (fs.existsSync(logFile)) fs.unlinkSync(logFile);

    const child = spawn('npx', ['tsx', 'server/index.ts'], {
        detached: true,
        stdio: ['ignore', fs.openSync(logFile, 'a'), fs.openSync(logFile, 'a')]
    });
    child.unref();

    console.log(`Server spawning... PID: ${child.pid}. Monitoring ${logFile}`);

    let detected = false;
    for (let i = 0; i < 30; i++) {
        await new Promise(r => setTimeout(r, 2000));
        if (fs.existsSync(logFile)) {
            const content = fs.readFileSync(logFile, 'utf8');
            if (content.includes('战术网关已在线')) {
                console.log('SUCCESS: Server is online.');
                detected = true;
                break;
            }
            if (content.includes('Error') || content.includes('failed')) {
                console.log('FAILURE detected in logs.');
                break;
            }
        }
        process.stdout.write('.');
    }

    if (!detected) {
        console.log('\nTimed out or failed to detect online status.');
        if (fs.existsSync(logFile)) {
            console.log('Last logs:');
            console.log(fs.readFileSync(logFile, 'utf8').slice(-500));
        }
    }
}

startAndVerify();
