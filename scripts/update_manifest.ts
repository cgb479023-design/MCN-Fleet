import Database from 'better-sqlite3';

const db = new Database('platform.db');
const id = 'YPP_FINAL_LOOP_1778314542';

// Check if it exists
const exists = db.prepare("SELECT * FROM manifests WHERE id = ?").get(id);
if (!exists) {
    // Re-insert if missing
    db.prepare(`
        INSERT INTO manifests (id, channelId, title, description, videoPath, localVideoPath, status, youtubeStatus, workflowOwner, timestamp) 
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        id, 
        'KAREN_AI', 
        'YPP Acceleration: The Final Autonomous Loop 🚀', 
        'This video verifies the 100% automated MCN Fleet workflow. All systems nominal.', 
        'g:\\MCN Fleet\\assets\\real_video.mp4', 
        'g:\\MCN Fleet\\assets\\real_video.mp4', 
        'GENERATED_ASSET', 
        'QUEUED', 
        'RALPH', 
        Date.now()
    );
    console.log('Inserted new manifest.');
} else {
    // Update to GENERATED_ASSET
    db.prepare(`
        UPDATE manifests 
        SET status = 'GENERATED_ASSET', localVideoPath = videoPath, leaseUntil = NULL
        WHERE id = ?
    `).run(id);
    console.log('Updated manifest to GENERATED_ASSET.');
}
db.close();
