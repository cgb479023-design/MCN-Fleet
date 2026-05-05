import fs from 'fs';
import path from 'path';
import { SysLogService } from './sysLogService';
import { GoogleGenAI } from "@google/genai";
import { DatabaseService } from './databaseService';

export class AssetIntelligence {
  private readonly assetDir = path.join(process.cwd(), 'assets');
  private db = DatabaseService.getInstance();

  constructor() {
    if (!fs.existsSync(this.assetDir)) fs.mkdirSync(this.assetDir, { recursive: true });
  }

  /**
   * 智能挑选素材：根据 Niche 匹配并执行物理去重
   */
  public async pickOptimalAsset(niche: string, channelId: string): Promise<string | null> {
    const allFiles = fs.readdirSync(this.assetDir).filter(f => f.endsWith('.mp4') || f.endsWith('.jpg') || f.endsWith('.png'));

    // 1. 过滤掉该频道近期使用过的，或正在被其它频道锁定的素材
    const available = allFiles.filter(file => {
      const usage = this.db.prepare('SELECT timestamp FROM asset_usage WHERE filename = ?').get(file) as any;
      if (!usage) return true;
      // 冷却期：48小时内不得重复使用同一素材
      return (Date.now() - usage.timestamp) > (48 * 60 * 60 * 1000);
    });

    if (available.length === 0) {
      SysLogService.warn(`[AssetIntel] 警告：Niche [${niche}] 素材库枯竭！触发 Fallback 机制：生成高饱和度 AI 封面图。`);
      try {
        const fallbackAsset = await this.generateFallbackAsset(niche, channelId);
        if (fallbackAsset) {
          this.markAsUsed(path.basename(fallbackAsset), channelId);
          return fallbackAsset;
        }
      } catch (e: any) {
        SysLogService.error(`[AssetIntel] Fallback generation failed`, { error: e.message });
      }

      // If generation fails, create a dummy file
      const dummyPath = path.join(this.assetDir, 'dummy_asset.mp4');
      if (!fs.existsSync(dummyPath)) {
        fs.writeFileSync(dummyPath, 'dummy video content');
      }
      return dummyPath;
    }

    // 2. 简单的 Niche 关键词匹配 (逻辑增强点)
    const bestMatch = available.find(f => f.toLowerCase().includes(niche.toLowerCase())) || available[0];

    // 3. 记录使用轨迹，防止重影
    this.markAsUsed(bestMatch, channelId);
    return path.join(this.assetDir, bestMatch);
  }

  private async generateFallbackAsset(niche: string, channelId: string): Promise<string | null> {
    SysLogService.info(`[AssetIntel] Calling AI Image Generator for niche: ${niche}`);
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash-image',
        contents: {
          parts: [
            {
              text: `A highly saturated, eye-catching YouTube thumbnail background for the niche: ${niche}. High contrast, vibrant colors, cyberpunk aesthetic.`,
            },
          ],
        },
        config: {
          imageConfig: {
            aspectRatio: "9:16"
          }
        },
      });

      for (const part of response.candidates?.[0]?.content?.parts || []) {
        if (part.inlineData) {
          const base64EncodeString: string = part.inlineData.data;
          const buffer = Buffer.from(base64EncodeString, 'base64');
          const fileName = `fallback_${channelId}_${Date.now()}.png`;
          const filePath = path.join(this.assetDir, fileName);
          fs.writeFileSync(filePath, buffer);
          SysLogService.info(`[AssetIntel] Successfully generated fallback asset: ${fileName}`);
          return filePath;
        }
      }
      throw new Error("No image data returned from AI.");
    } catch (error: any) {
      SysLogService.error(`[AssetIntel] AI Generation failed`, { error: error.message });
      return null;
    }
  }

  private markAsUsed(filename: string, channelId: string) {
    try {
      this.db.prepare('INSERT OR REPLACE INTO asset_usage (filename, timestamp, channelId) VALUES (?, ?, ?)').run(
        filename, Date.now(), channelId
      );
      SysLogService.info(`[AssetIntel] 素材锁定 in DB: ${filename} -> ${channelId}`);
    } catch (error: any) {
      SysLogService.error(`[AssetIntel] Failed to mark asset as used in DB`, { error: error.message });
    }
  }
}
