import { DatabaseService } from '../server/services/databaseService';
import { SysLogService } from '../server/services/sysLogService';

async function runMigration() {
    console.log('--- DNA MIGRATION START ---');
    try {
        await DatabaseService.migrateFromJSON();
        console.log('--- DNA MIGRATION COMPLETE ---');
    } catch (error: any) {
        console.error('--- DNA MIGRATION FAILED ---');
        console.error(error);
        process.exit(1);
    }
}

runMigration();
