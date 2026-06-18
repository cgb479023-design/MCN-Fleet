import { YoutubeStudioUploadService } from '../server/services/YoutubeStudioUploadService.js';
import Database from 'better-sqlite3';
import path from 'path';

async function main() {
    const db = new Database('platform.db');
    // Find the latest queued task
    const task = db.prepare("SELECT id FROM manifests WHERE channelId = 'KAREN_AI' AND status = 'GENERATED' ORDER BY timestamp DESC LIMIT 1").get() as any;

    if (!task) {
        console.error("No queued task found for KAREN_AI with status GENERATED");
        return;
    }

    console.log("🚀 Starting forced upload for task:", task.id);
    const service = new YoutubeStudioUploadService();
    try {
        const result = await service.executeUpload(task.id);
        console.log("✅ UPLOAD SUCCESS:", result);
    } catch (err) {
        console.error("❌ UPLOAD FAILED:", err);
        process.exit(1);
    }
}

main();
