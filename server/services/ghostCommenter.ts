import { SysLogService } from './sysLogService';

export interface GhostCommentDispatchResult {
  attempted: number;
  posted: number;
  failed: number;
}

export class GhostCommenter {
  public async dispatchSwarm(videoUrl: string, comments: string[]): Promise<GhostCommentDispatchResult> {
    void comments;
    SysLogService.warn(`[GrowthCompliance] GhostCommenter disabled for ${videoUrl}. Owner-authenticated comment only.`);
    return { attempted: 0, posted: 0, failed: 0 };
  }
}
