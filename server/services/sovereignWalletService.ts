import { ethers } from 'ethers';
import { SysLogService } from './sysLogService';
import { DatabaseService } from './databaseService';

export interface WalletRecord {
  channelId: string;
  privateKey: string;
  address: string;
  balance: string; // Simulated balance in ETH
}

export class SovereignWalletService {
  private db = DatabaseService.getInstance();

  // Simulated gas cost for an action (e.g., video upload / ignition)
  private readonly ACTION_GAS_COST = '0.001';

  constructor() { }

  /**
   * Ensures a sovereign wallet exists for the given channel.
   * If not, generates a new random wallet and assigns it.
   */
  public ensureWalletExists(channelId: string): WalletRecord {
    const existing = this.db.prepare('SELECT * FROM wallets WHERE channelId = ?').get(channelId) as WalletRecord | undefined;

    if (existing) {
      return existing;
    }

    SysLogService.info(`[SovereignWallet] Generating new sovereign identity for channel: ${channelId}`);
    const newWallet = ethers.Wallet.createRandom();

    const record: WalletRecord = {
      channelId,
      privateKey: newWallet.privateKey,
      address: newWallet.address,
      balance: '0.05' // Initial simulated funding (e.g., 0.05 ETH)
    };

    this.db.prepare('INSERT INTO wallets (channelId, privateKey, address, balance) VALUES (?, ?, ?, ?)').run(
      record.channelId, record.privateKey, record.address, record.balance
    );

    SysLogService.info(`[SovereignWallet] Wallet created for ${channelId}. Address: ${record.address}`);
    return record;
  }

  /**
   * Checks if the wallet has enough Base ETH to pay for compute/ignition.
   */
  public async checkGasForAction(channelId: string): Promise<boolean> {
    const wallet = this.ensureWalletExists(channelId);

    const balance = parseFloat(wallet.balance);
    const cost = parseFloat(this.ACTION_GAS_COST);

    SysLogService.info(`[SovereignWallet] Checking gas for ${channelId}. Balance: ${balance} ETH, Cost: ${cost} ETH`);

    if (balance >= cost) {
      // Deduct the gas cost
      const newBalance = (balance - cost).toFixed(4);
      this.db.prepare('UPDATE wallets SET balance = ? WHERE channelId = ?').run(newBalance, channelId);
      SysLogService.info(`[SovereignWallet] Gas deducted. Remaining balance: ${newBalance} ETH`);
      return true;
    } else if (balance >= 0) {
      // Allow ARBITRAGE mode (balance >= 0 but < cost)
      SysLogService.warn(`[SovereignWallet] Insufficient funds for ${channelId}, but balance >= 0. Allowing ARBITRAGE mode.`);
      const newBalance = (balance - cost).toFixed(4);
      this.db.prepare('UPDATE wallets SET balance = ? WHERE channelId = ?').run(newBalance, channelId);
      SysLogService.info(`[SovereignWallet] Gas deducted (Debt incurred). Remaining balance: ${newBalance} ETH`);
      return true;
    } else {
      SysLogService.warn(`[SovereignWallet] Insufficient funds for ${channelId} and in debt. Action denied. Balance: ${balance} ETH`);
      return false;
    }
  }

  /**
   * Simulates depositing ad revenue back into the private wallet.
   */
  public recordRevenue(channelId: string, amountEth: string): void {
    const wallet = this.ensureWalletExists(channelId);

    const currentBalance = parseFloat(wallet.balance);
    const revenue = parseFloat(amountEth);

    const newBalance = (currentBalance + revenue).toFixed(4);
    this.db.prepare('UPDATE wallets SET balance = ? WHERE channelId = ?').run(newBalance, channelId);

    SysLogService.info(`[SovereignWallet] Revenue recorded for ${channelId}: +${amountEth} ETH. New Balance: ${newBalance} ETH`);
  }

  /**
   * Forcefully sets the wallet balance to a specific amount (Emergency Fund).
   */
  public emergencyFund(channelId: string, amountEth: string): void {
    this.ensureWalletExists(channelId);
    const newBalance = parseFloat(amountEth).toFixed(4);
    this.db.prepare('UPDATE wallets SET balance = ? WHERE channelId = ?').run(newBalance, channelId);
    SysLogService.info(`[SovereignWallet] Emergency Fund injected for ${channelId}. Balance forcefully set to: ${newBalance} ETH`);
  }

  /**
   * Retrieves the wallet address for a channel.
   */
  public getAddress(channelId: string): string {
    return this.ensureWalletExists(channelId).address;
  }
}
