import Database from 'better-sqlite3';
import path from 'path';

console.log("==> DB TEST START <==");
try {
    const dbPath = path.join(process.cwd(), 'platform.db');
    console.log(`Attempting to open DB at: ${dbPath}`);
    const db = new Database(dbPath);
    console.log("DB instance created.");

    db.pragma('journal_mode = WAL');
    console.log("PRAGMA WAL set.");

    const result = db.prepare("SELECT 1 as test").get();
    console.log("Query Result:", result);

    db.close();
    console.log("DB closed successfully.");
} catch (err: any) {
    console.error("DB TEST FAILED:", err.message);
}
console.log("==> DB TEST END <==");
