import fs from 'fs';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import { config } from '../config';

export class SysLogService {
  private static logFilePath = path.join(process.cwd(), config.logging.logFile);
  private static wss: WebSocketServer | null = null;
  private static consoleBrokenPipeDetected = false;

  private static safeConsoleWrite(level: 'INFO' | 'WARN' | 'ERROR', line: string) {
    if (this.consoleBrokenPipeDetected) return;
    try {
      if (level === 'ERROR') {
        console.error(line);
      } else if (level === 'WARN') {
        console.warn(line);
      } else {
        console.log(line);
      }
    } catch (err: any) {
      if (err?.code === 'EPIPE') {
        this.consoleBrokenPipeDetected = true;
        try {
          fs.appendFileSync(this.logFilePath, `[${new Date().toISOString()}] [WARN] [SysLogService] Console pipe closed (EPIPE). Continuing file+WS logging only.\n`);
        } catch {
          // ignore secondary logging failures
        }
        return;
      }
      throw err;
    }
  }

  static setWebSocketServer(wss: WebSocketServer) {
    this.wss = wss;
  }

  static log(level: 'INFO' | 'WARN' | 'ERROR', message: string, context?: any) {
    const timestamp = new Date().toISOString();
    const contextStr = context ? ` | Context: ${JSON.stringify(context)}` : '';
    const logEntry = `[${timestamp}] [${level}] ${message}${contextStr}\n`;
    
    fs.appendFileSync(this.logFilePath, logEntry);
    
    this.safeConsoleWrite(level, logEntry.trim());

    // Broadcast via WebSocket
    if (this.wss) {
      const payload = JSON.stringify({
        type: 'log',
        level,
        message,
        timestamp,
        context
      });
      this.wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(payload);
        }
      });
    }
  }

  static info(message: string, context?: any) {
    this.log('INFO', message, context);
  }

  static warn(message: string, context?: any) {
    this.log('WARN', message, context);
  }

  static error(message: string, context?: any) {
    this.log('ERROR', message, context);
  }

  static debug(message: string, context?: any) {
    this.log('INFO', `[DEBUG] ${message}`, context);
  }

  static critical(message: string, context?: any) {
    this.log('ERROR', `[CRITICAL] ${message}`, context);
  }

  static media(channelId: string, base64Image: string, caption: string) {
    const timestamp = new Date().toISOString();
    const message = `[MEDIA] [${channelId}] ${caption} | DATA:${base64Image}`;
    
    // We don't log the full base64 to file to save space, just the caption
    const logEntry = `[${timestamp}] [INFO] [MEDIA] [${channelId}] ${caption}\n`;
    fs.appendFileSync(this.logFilePath, logEntry);
    this.safeConsoleWrite('INFO', logEntry.trim());

    // Broadcast via WebSocket
    if (this.wss) {
      const payload = JSON.stringify({
        type: 'log',
        level: 'INFO',
        message,
        timestamp
      });
      this.wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(payload);
        }
      });
    }
  }
}
