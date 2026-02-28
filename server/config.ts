import dotenv from 'dotenv';
import path from 'path';

// FORCE Playwright to use the local browsers path instead of inheriting global variables
process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(process.cwd(), '.playwright-browsers');

dotenv.config();

export const config = {
  port: process.env.PORT ? parseInt(process.env.PORT, 10) : 3001,
  playwright: {
    maxRetries: parseInt(process.env.PLAYWRIGHT_MAX_RETRIES || '3', 10),
    timeout: parseInt(process.env.PLAYWRIGHT_TIMEOUT || '15000', 10),
    navigationTimeout: parseInt(process.env.PLAYWRIGHT_NAV_TIMEOUT || '30000', 10),
    userDataDir: process.env.PLAYWRIGHT_USER_DATA_DIR || '.playwright-userData',
  },
  circuitBreaker: {
    failureThreshold: parseInt(process.env.CB_FAILURE_THRESHOLD || '5', 10),
    resetTimeout: parseInt(process.env.CB_RESET_TIMEOUT || '30000', 10),
  },
  endpoints: {
    youtubeStudio: process.env.YOUTUBE_STUDIO_URL || 'https://studio.youtube.com/',
  },
  logging: {
    logFile: process.env.LOG_FILE || 'system.log',
  }
};
