import fs from 'fs';
import path from 'path';
import { SysLogService } from './sysLogService';
import { SovereignWalletService } from './sovereignWalletService';
import { SURVIVAL_CONFIG } from '../survival/config';
import { DatabaseService } from './databaseService';

export interface ChannelConfig {
  id: string;
  name: string;
  niche: string;
  uploadFrequencyHours: number;
  lastUploadTime?: number;
  status: 'active' | 'paused' | 'error' | 'dead';
  survivalTier?: string;
  parentId?: string;
  birthTime?: number;
  geneticSoul?: string;
  lifecycleState?: 'THINK' | 'RENDER' | 'IGNITE' | 'SENSORY' | 'HARVEST' | 'SLEEP';
}

export class FleetManager {
  private readonly fleetDir = path.join(process.cwd(), '.playwright-fleet');
  private walletService: SovereignWalletService;
  private db = DatabaseService.getInstance();

  constructor() {
    this.walletService = new SovereignWalletService();
    this.initializeFleetDirectory();
  }

  private initializeFleetDirectory() {
    if (!fs.existsSync(this.fleetDir)) {
      fs.mkdirSync(this.fleetDir, { recursive: true });
      SysLogService.info('[FleetManager] Ghost Fleet directory initialized.');
    }
  }

  public getChannels(): ChannelConfig[] {
    try {
      const channels = this.db.prepare('SELECT * FROM channels').all() as ChannelConfig[];

      // Dynamically update survival tier based on wallet balance
      return channels.map(channel => {
        let tier = this.computeSurvivalTier(channel.id);

        // Allow manual override if tier is present in db (legacy or manual)
        if ((channel as any).tier) {
          tier = (channel as any).tier;
        }

        const updates: Partial<ChannelConfig> = {};
        if (channel.survivalTier !== tier) {
          updates.survivalTier = tier;
        }

        if (tier === 'DEAD' && channel.status !== 'dead') {
          SysLogService.warn(`[FleetManager] Channel ${channel.id} has depleted its funds. Status set to DEAD.`);
          updates.status = 'dead';
          channel.status = 'dead';
        } else if (tier !== 'DEAD' && channel.status === 'dead') {
          SysLogService.info(`[FleetManager] Channel ${channel.id} has received funds. Status restored to active.`);
          updates.status = 'active';
          channel.status = 'active';
        }

        if (Object.keys(updates).length > 0) {
          this.updateChannelStatus(channel.id, updates);
        }

        channel.survivalTier = tier;
        return channel;
      });
    } catch (error: any) {
      SysLogService.error('[FleetManager] Failed to fetch channels from DB', { error: error.message });
      return [];
    }
  }

  public saveChannels(channels: ChannelConfig[]): void {
    const insert = this.db.prepare(`
      INSERT OR REPLACE INTO channels 
      (id, name, niche, uploadFrequencyHours, lastUploadTime, status, survivalTier, parentId, birthTime, geneticSoul, lifecycleState) 
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const transaction = this.db.transaction((list) => {
      for (const c of list) {
        insert.run(
          c.id, c.name, c.niche, c.uploadFrequencyHours,
          c.lastUploadTime || null, c.status, c.survivalTier || null,
          c.parentId || null, c.birthTime || null, c.geneticSoul || null,
          c.lifecycleState || null
        );
      }
    });
    transaction(channels);
  }

  public getProfilePath(channelId: string): string {
    return path.join(this.fleetDir, `profile_${channelId}`);
  }

  public async getSurvivalTier(channelId: string): Promise<string> {
    const channel = this.db.prepare('SELECT status, survivalTier FROM channels WHERE id = ?').get(channelId) as any;
    if (!channel) return 'DEAD';

    const computedTier = this.computeSurvivalTier(channelId);
    const updates: Partial<ChannelConfig> = {};

    if (channel.survivalTier !== computedTier) {
      updates.survivalTier = computedTier;
    }

    if (computedTier === 'DEAD' && channel.status !== 'dead') {
      updates.status = 'dead';
    } else if (computedTier !== 'DEAD' && channel.status === 'dead') {
      updates.status = 'active';
    }

    if (Object.keys(updates).length > 0) {
      this.updateChannelStatus(channelId, updates);
    }

    return computedTier;
  }

  public async updateSoul(channelId: string, telemetry: any, decision: string): Promise<void> {
    SysLogService.info(`[FleetManager] Updating Soul for ${channelId} with decision: ${decision}`, telemetry);
    if (decision === 'TERMINATE') {
      this.updateChannelStatus(channelId, { status: 'dead' });
    }
    // Update last upload time and other telemetry if needed
    if (telemetry.timestamp) {
      this.updateChannelStatus(channelId, { lastUploadTime: telemetry.timestamp });
    }
  }

  public updateChannelStatus(channelId: string, updates: Partial<ChannelConfig>): void {
    const keys = Object.keys(updates);
    if (keys.length === 0) return;

    const setClause = keys.map(key => `${key} = ?`).join(', ');
    const values = Object.values(updates);

    try {
      this.db.prepare(`UPDATE channels SET ${setClause} WHERE id = ?`).run(...values, channelId);
      SysLogService.info(`[FleetManager] Channel ${channelId} updated in DB.`, updates);
    } catch (error: any) {
      SysLogService.error(`[FleetManager] Failed to update channel ${channelId}`, { error: error.message });
    }
  }

  public resuscitateChannel(channelId: string): void {
    try {
      this.db.prepare("UPDATE channels SET survivalTier = 'NORMAL', status = 'active' WHERE id = ?").run(channelId);
      SysLogService.info(`[FleetManager] Channel ${channelId} resuscitated in DB.`);
    } catch (error: any) {
      SysLogService.error(`[FleetManager] Failed to resuscitate channel ${channelId}`, { error: error.message });
    }
  }

  private computeSurvivalTier(channelId: string): string {
    const wallet = this.walletService.ensureWalletExists(channelId);
    const balance = parseFloat(wallet.balance);

    if (balance >= SURVIVAL_CONFIG.TIERS.NORMAL.threshold) return 'NORMAL';
    if (balance >= SURVIVAL_CONFIG.TIERS.LOW_COMPUTE.threshold) return 'LOW_COMPUTE';
    if (balance >= SURVIVAL_CONFIG.TIERS.CRITICAL.threshold) return 'CRITICAL';
    if (balance >= SURVIVAL_CONFIG.TIERS.ARBITRAGE.threshold) return 'ARBITRAGE';
    return 'DEAD';
  }
}
