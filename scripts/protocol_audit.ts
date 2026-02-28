import http from 'http';

function check(url, name) {
    return new Promise((resolve) => {
        http.get(url, (res) => {
            console.log(`[OK] ${name}: ${res.statusCode}`);
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => resolve(data.slice(0, 100)));
        }).on('error', (err) => {
            console.log(`[FAIL] ${name}: ${err.message}`);
            resolve(null);
        });
    });
}

async function runAudit() {
    console.log('--- COMMAND CENTER EVOLUTION AUDIT ---');
    await check('http://127.0.0.1:3000/', 'Root Dashboard');
    const fleetStatus = await check('http://127.0.0.1:3000/api/fleet/status', 'Fleet Status API');
    console.log('Fleet Status Data snippet:', fleetStatus);

    console.log('\n--- SIMULATING IGNITION (V8.0 TRIGGER) ---');
    const postData = JSON.stringify({ target: 'global_stress_test', matrix_pivot: true });
    const options = {
        hostname: '127.0.0.1',
        port: 3000,
        path: '/api/ypp/generate',
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(postData)
        }
    };

    const req = http.request(options, (res) => {
        console.log(`[OK] Simulation Response: ${res.statusCode}`);
        res.on('data', d => process.stdout.write(d));
    });
    req.on('error', e => console.error(`[FAIL] Simulation: ${e.message}`));
    req.write(postData);
    req.end();
}

runAudit();
