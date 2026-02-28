import fs from 'fs';
import path from 'path';

const logFilePath = path.join(process.cwd(), 'system.log');

export const logger = {
  info: (message: string, context?: any) => log('INFO', message, context),
  warn: (message: string, context?: any) => log('WARN', message, context),
  error: (message: string, context?: any) => log('ERROR', message, context),
};

function log(level: string, message: string, context?: any) {
  const timestamp = new Date().toISOString();
  let logMessage = `[${timestamp}] [${level}] ${message}`;
  if (context) {
    if (context instanceof Error) {
      logMessage += `\nStack: ${context.stack}`;
    } else {
      logMessage += `\nContext: ${JSON.stringify(context)}`;
    }
  }
  logMessage += '\n';

  console.log(logMessage.trim());
  
  try {
    fs.appendFileSync(logFilePath, logMessage);
  } catch (e) {
    console.error('Failed to write to system.log', e);
  }
}
