import { AskStudioAgent } from './askStudioAgent';
import { SysLogService } from './sysLogService';
import fs from 'fs';
import path from 'path';

/**
 * 📡 AskStudioHarvesterService:
 * Periodic background cron worker that queries YouTube's built-in "Ask Studio"
 * to retrieve the absolute latest, algorithm-aligned content ideas, titles,
 * and prompts straight from Google's native database.
 */
export class AskStudioHarvesterService {
  private isRunning = false;
  private interval: NodeJS.Timeout | null = null;
  private readonly intervalMs = Number(process.env.ASKSTUDIO_HARVEST_INTERVAL_MS) || 4 * 60 * 60 * 1000; // Default: every 4 hours

  public start() {
    if (this.isRunning) return;
    this.isRunning = true;
    SysLogService.info('[AskStudioHarvester] Service online. Automated creator companions loop active.');

    // First harvest run on startup after a safe 20-second delay (lets server initialize first)
    setTimeout(() => {
      if (this.isRunning) void this.harvest();
    }, 20000);

    // Set up periodic harvesting interval
    this.interval = setInterval(() => void this.harvest(), this.intervalMs);
  }

  public stop() {
    this.isRunning = false;
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
    SysLogService.info('[AskStudioHarvester] Service halted.');
  }

  /**
   * Automated periodic harvest logic
   */
  public async harvest(): Promise<void> {
    SysLogService.info('[AskStudioHarvester] Initiating trend harvesting from YouTube Studio...');
    try {
      const agent = new AskStudioAgent();

      const prompt = `Suggest a new highly viral CCTV-style conflict video idea for the Karen vs AI channel.
Return the response as a strict JSON object with these exact keys:
{
  "title": "A highly provocative, high-CTR title under 70 characters with emojis",
  "description": "A suspenseful, engaging video description",
  "tags": "karen vs ai, self checkout, instant karma, funny",
  "playlists": "Karen vs AI Shorts",
  "videoPrompt": "Detailed visual layout instructions for the CCTV-style synthetic generation loop",
  "preferredPlatform": "geminigen"
}
Ensure there is no markdown formatting or code blocks (NO \`\`\`json) - return ONLY the raw JSON.`;

      // Trigger the Playwright Ask Studio Agent to inject prompt and scrape result
      const response = await agent.executePrompt(prompt);

      if (!response) {
        throw new Error('Ask Studio returned an empty or invalid response.');
      }

      SysLogService.info('[AskStudioHarvester] Telemetry response retrieved from Ask Studio.');

      // Extract JSON payload
      let cleanJson = response.trim();
      const jsonStart = cleanJson.indexOf('{');
      const jsonEnd = cleanJson.lastIndexOf('}');
      if (jsonStart !== -1 && jsonEnd !== -1) {
        cleanJson = cleanJson.slice(jsonStart, jsonEnd + 1);
      }

      const parsed = JSON.parse(cleanJson);
      if (!parsed.title || !parsed.videoPrompt) {
        throw new Error('Harvester parsed JSON lacks mandatory title or videoPrompt keys.');
      }

      // Save to local .runtime directory for immediate consumption by next loop cycles
      const runtimeDir = path.join(process.cwd(), '.runtime');
      if (!fs.existsSync(runtimeDir)) {
        fs.mkdirSync(runtimeDir, { recursive: true });
      }

      const planPath = path.join(runtimeDir, 'askstudio_plan.json');
      fs.writeFileSync(planPath, JSON.stringify(parsed, null, 2), 'utf-8');
      SysLogService.info(`[AskStudioHarvester] Saved YouTube-algorithm aligned plan successfully: ${planPath}`);

    } catch (error: any) {
      SysLogService.error(`[AskStudioHarvester] Harvest operation encountered a fault: ${error.message}`);
    }
  }
}
