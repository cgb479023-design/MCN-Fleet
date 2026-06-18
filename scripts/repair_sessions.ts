import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

const PROFILES = [
  { name: 'AskStudio', url: 'https://studio.youtube.com/' },
  { name: 'Gemini', url: 'https://gemini.google.com/' },
  { name: 'Arena', url: 'https://arena.ai/' }
];

async function repair(profileName: string, url: string) {
    const userDataDir = path.join(process.cwd(), '.playwright-userData', profileName.toLowerCase());
    console.log(`\n--- Repairing Session for ${profileName} ---`);
    console.log(`Profile Directory: ${userDataDir}`);
    console.log(`Target URL: ${url}`);
    
    const context = await chromium.launchPersistentContext(userDataDir, {
        headless: false, // OPEN THE BROWSER FOR THE USER
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    
    const page = await context.newPage();
    await page.goto(url);
    
    console.log("Please log in manually in the browser window that just opened.");
    console.log("Once you are logged in and see the dashboard, CLOSE THE BROWSER to save the session.");
    
    await context.waitForEvent('close', { timeout: 0 }); // Wait forever for the user to close it
    console.log(`${profileName} session saved.`);
}

async function main() {
    console.log("MCN Fleet - Session Repair Tool");
    console.log("This tool will open browser windows for you to log in to each service.");
    
    for (const profile of PROFILES) {
        await repair(profile.name, profile.url);
    }
    
    console.log("\nAll sessions repaired! You can now run the E2E pipeline.");
}

main().catch(console.error);
