import { Express } from 'express';
import fs from 'fs';
import path from 'path';
import { DatabaseService } from './databaseService';
import { SysLogService } from './sysLogService';
import { DopamineService } from './dopamineService';
import { VideoAssetQualityService } from './VideoAssetQualityService';
import { ExperimentAnalyticsService } from './ExperimentAnalyticsService';
import { OperationalControlService } from './OperationalControlService';
import { DailyPublishScheduler } from './DailyPublishScheduler';
import { ShortsMetadataContractService } from './ShortsMetadataContractService';
import { ShortsMetadataAuditService } from './ShortsMetadataAuditService';
import { SovereignProofService } from './SovereignProofService';

function toUtcIso(date?: string, time?: string): string | null {
  if (!date || !time) return null;
  return DailyPublishScheduler.fromLocal(date, time)?.scheduledAtUtc || null;
}

function scheduleFromOffset(minutes?: number): { scheduledDate: string; scheduledTime: string; scheduledAtUtc: string } | null {
  if (!Number.isFinite(minutes) || !minutes || minutes <= 0) return null;
  const target = new Date(Date.now() + minutes * 60 * 1000);
  return DailyPublishScheduler.fromUtc(target);
}

function defaultShortsTags(value: any): string[] {
  const base = ['Karen vs AI', 'instant karma', 'cctv footage', 'AI fails', 'funny shorts', 'justice'];
  const dynamic = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(',')
      : [];
  return [...new Set([
    ...base,
    ...dynamic.map(item => String(item).replace(/^#/, '').trim()).filter(Boolean)
  ])].slice(0, 12);
}

function defaultShortsPlaylists(value: any): string[] {
  const requested = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(',')
      : [];
  return [...new Set([
    'Karen vs AI Shorts',
    'Instant Karma Fails',
    ...requested.map(item => String(item).trim()).filter(Boolean)
  ])].slice(0, 3);
}

function enforceShortsTitle(value: string): string {
  const normalized = String(value || 'Wait for it... the AI snaps back').replace(/\s+/g, ' ').trim();
  const withSuspense = /wait|shocking|caught|instant|karma|ai|fail/i.test(normalized)
    ? normalized
    : `Wait for it... ${normalized}`;
  const withEmoji = /[\u{1F300}-\u{1FAFF}]/u.test(withSuspense) ? withSuspense : `${withSuspense} 😱`;
  return withEmoji.length <= 79 ? withEmoji : withEmoji.slice(0, 79).trim();
}

function buildShortsDescription(description: string, tags: string[]): string {
  const hashtags = tags.slice(0, 3).map(tag => `#${tag.replace(/[^a-zA-Z0-9]+/g, '')}`).join(' ');
  return [
    String(description || 'AI instant karma captured in a synthetic CCTV-style short.').trim(),
    "Subscribe or you're next 🤖🎯",
    hashtags,
    'AI-generated satire comedy. Altered/synthetic content.'
  ].filter(Boolean).join('\n\n');
}

function providerSequenceFromRequest(provider?: string): Array<'Arena' | 'Gemini' | 'AskStudio' | 'AskStudioBridge'> | undefined {
  const key = String(provider || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (!key) return undefined;
  if (key === 'askstudio' || key === 'ask') return ['AskStudio'];
  if (key === 'askstudiobridge' || key === 'askbridge') return ['AskStudioBridge'];
  if (key === 'gemini') return ['Gemini'];
  if (key === 'arena') return ['Arena'];
  return undefined;
}

function fileBytes(filePath?: string | null): number | null {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const stat = fs.statSync(filePath);
  return stat.isFile() ? stat.size : null;
}

function requireManifest(id: string): any {
  const db = DatabaseService.getInstance();
  const row = db.prepare('SELECT * FROM manifests WHERE id = ?').get(id) as any;
  if (!row) throw new Error(`Manifest not found: ${id}`);
  return row;
}

function repairMetadataForPublish(db: ReturnType<typeof DatabaseService.getInstance>, row: any): any | null {
  const current = ShortsMetadataContractService.validate(row);
  if (current.passed) {
    const metadataRepairJson = JSON.stringify({ validation: current });
    db.prepare(`
      UPDATE manifests
      SET metadataContractStatus = 'PASSED',
          metadataRepairJson = ?,
          metadataRepairedAt = NULL,
          updatedAt = ?
      WHERE id = ?
    `).run(metadataRepairJson, Date.now(), row.id);
    return { ...row, metadataContractStatus: 'PASSED', metadataRepairJson, metadataRepairedAt: null };
  }

  const repair = ShortsMetadataContractService.repair(row, db);
  if (!repair.validation.passed) return null;

  db.prepare(`
    UPDATE manifests
    SET title = ?,
        description = ?,
        tags = ?,
        playlists = ?,
        alteredContent = ?,
        scheduledDate = ?,
        scheduledTime = ?,
        scheduledAtUtc = ?,
        processingStatus = 'METADATA_REPAIRED_BEFORE_PUBLISH',
        metadataContractStatus = 'REPAIRED',
        metadataRepairJson = ?,
        metadataRepairedAt = ?,
        lastError = NULL,
        lastUploadError = NULL,
        errorCategory = NULL,
        nextRetryAt = NULL,
        updatedAt = ?
    WHERE id = ?
  `).run(
    repair.repaired.title,
    repair.repaired.description,
    repair.repaired.tags,
    repair.repaired.playlists,
    repair.repaired.alteredContent,
    repair.repaired.scheduledDate,
    repair.repaired.scheduledTime,
    repair.repaired.scheduledAtUtc,
    JSON.stringify({
      changedFields: repair.changedFields,
      validation: repair.validation,
    }),
    Date.now(),
    Date.now(),
    row.id
  );

  return { ...row, ...repair.repaired };
}

export function registerPublishPlanRoutes(app: Express, dopamineService: DopamineService) {
  app.post('/api/ypp/generate', async (req, res) => {
    const prompt = req.body.prompt || 'Generate a single viral video plan as strict JSON with title, description, pinnedComment, scheduledDate, scheduledTime, preferredPlatform, videoPrompt, viralData.';
    try {
      const providerSequence = providerSequenceFromRequest(req.body.contentProvider);
      
      let content: any = null;
      const defaultOverridePath = path.join(process.cwd(), '.runtime', 'askstudio_plan.json');
      if (process.env.E2E_USE_DEFAULT_PLAN_OVERRIDE === 'true' && fs.existsSync(defaultOverridePath)) {
        try {
          content = JSON.parse(fs.readFileSync(defaultOverridePath, 'utf8'));
          SysLogService.info(`[Route] Overriding generated plan with default file: ${defaultOverridePath}`);
        } catch (e: any) {
          SysLogService.error('[Route] Failed to parse default override plan', { error: e.message });
        }
      } else if (process.env.E2E_OVERRIDE_PLAN_FILE && fs.existsSync(process.env.E2E_OVERRIDE_PLAN_FILE)) {
        try {
          content = JSON.parse(fs.readFileSync(process.env.E2E_OVERRIDE_PLAN_FILE, 'utf8'));
          SysLogService.info(`[Route] Overriding generated plan with file: ${process.env.E2E_OVERRIDE_PLAN_FILE}`);
        } catch (e: any) {
          SysLogService.error('[Route] Failed to parse E2E_OVERRIDE_PLAN_FILE', { error: e.message });
        }
      } else if (process.env.E2E_OVERRIDE_PLAN) {
        try {
          content = JSON.parse(process.env.E2E_OVERRIDE_PLAN);
          SysLogService.info('[Route] Overriding generated plan with E2E_OVERRIDE_PLAN environment variable.');
        } catch (e: any) {
          SysLogService.error('[Route] Failed to parse E2E_OVERRIDE_PLAN', { error: e.message });
        }
      }

      if (!content) {
        const providerKey = providerSequence?.[0] || '';
        if (providerKey === 'AskStudioBridge') {
          const { AskStudioPlanBridge } = await import('./AskStudioPlanBridge');
          const bridgeResult = await AskStudioPlanBridge.generatePlan(prompt);
          content = bridgeResult.content || {};
        } else {
          const lethalData = await dopamineService.generateLethalContent(prompt, 'NORMAL', providerSequence);
          content = lethalData?.content || {};
        }
      }
      const planId = typeof req.body.planId === 'string' && req.body.planId.trim()
        ? req.body.planId.trim()
        : `PLAN_${Date.now()}`;
      const forcedSchedule = scheduleFromOffset(Number(req.body.forceScheduleInMinutes));
      const autoSchedule = forcedSchedule || DailyPublishScheduler.nextSlot(DatabaseService.getInstance(), 'KAREN_AI', { burstMode: false });
      const scheduledDate = req.body.scheduledDate || autoSchedule?.scheduledDate || content.scheduledDate || null;
      const scheduledTime = req.body.scheduledTime || autoSchedule?.scheduledTime || content.scheduledTime || null;
      const hasRequestSchedule = Boolean(req.body.scheduledDate || req.body.scheduledTime);
      const scheduledAtUtc = hasRequestSchedule
        ? toUtcIso(scheduledDate, scheduledTime)
        : autoSchedule?.scheduledAtUtc || toUtcIso(scheduledDate, scheduledTime);
      const preferredPlatform = req.body.preferredPlatform || content.preferredPlatform || process.env.DEFAULT_VIDEO_PLATFORM || 'geminigen';
      const { ViralMetadataTemplateService } = await import('./ViralMetadataTemplateService');
      const enhanced = ViralMetadataTemplateService.enhance({
        title: content.title,
        description: content.description,
        tags: content.tags,
        pinnedComment: content.pinnedComment,
        videoPrompt: content.videoPrompt,
        trendKeywords: content.trendKeywords
      });
      const tags = defaultShortsTags(enhanced.tags);
      const playlists = defaultShortsPlaylists(content.playlists);
      const title = enforceShortsTitle(enhanced.title);
      const description = buildShortsDescription(enhanced.description, tags);
      const metadataValidation = ShortsMetadataContractService.validate({
        title,
        description,
        tags,
        playlists,
        alteredContent: 'YES',
        scheduledDate,
        scheduledTime,
        scheduledAtUtc
      });
      
      const proof = SovereignProofService.generateProof({
        id: planId,
        channelId: 'KAREN_AI',
        title,
        scheduledAtUtc
      });

      const genomeSignature = JSON.stringify({
        aspectRatio: '9:16',
        durationSeconds: content.viralProtocol?.totalDurationSeconds || 9,
        duration: `${content.viralProtocol?.totalDurationSeconds || 9}s`,
        hookWindowSeconds: 0.8,
        averageShotDurationSeconds: 1.2,
        cutFrequency: 'surge',
        introFps: 60,
        peakFps: 60,
        patternInterruptSecond: 1.2,
        payoffSecond: 6,
        keywordCluster: tags,
        captionDensity: 'high',
        loopClosure: true
      });

      const db = DatabaseService.getInstance();
      db.prepare(`
        INSERT INTO manifests (
          id, channelId, title, description, pinnedComment, status,
          scheduledDate, scheduledTime, scheduledAtUtc,
          commentStatus, ownerCommentStatus, pinnedCommentStatus, ghostCommentStatus,
          preferredPlatform, youtubeStatus, workflowOwner, uploadProgress,
          timestamp, videoPrompt, growthComplianceStatus, growthComplianceNotes,
          experimentId, experimentArm, tags, playlists, alteredContent,
          metadataContractStatus, metadataRepairJson, metadataRepairedAt,
          lastError, lastUploadError, lastCommentError,
          provenance, authTimestamp, genomeSignature
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        planId,
        'KAREN_AI',
        title,
        description,
        enhanced.pinnedComment || '??? Anomaly detected at 0:04. What would you do? ??',
        'PLANNED',
        scheduledDate,
        scheduledTime,
        scheduledAtUtc,
        'PENDING',
        'PENDING',
        'PENDING',
        'PENDING',
        content.preferredPlatform || preferredPlatform,
        'PLANNED',
        'RALPH',
        0,
        Date.now(),
        content.videoPrompt || content.description || '',
        'FULL_SWARM',
        'Strongest Brain workflow active: automated owner comment, pinning, and puppet engagement swarm.',
        `EXP_KAREN_AI_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
        String(preferredPlatform).toUpperCase(),
        JSON.stringify(tags),
        JSON.stringify(playlists),
        'YES',
        metadataValidation.passed ? 'PASSED' : 'FAILED',
        JSON.stringify({ validation: metadataValidation }),
        null,
        null,
        null,
        null,
        proof.provenance,
        proof.authTimestamp,
        genomeSignature
      );

      res.json({
        status: 'success',
        data: {
          predicted_apv: 1.35,
          plan_id: planId,
          action: 'DEPLOY_LETHAL_ASSET',
          content: {
            ...content,
            title,
            description,
            scheduledDate,
            scheduledTime,
            scheduledAtUtc,
            preferredPlatform,
            tags,
            playlists,
            alteredContent: 'YES',
            metadataContractStatus: metadataValidation.passed ? 'PASSED' : 'FAILED',
            metadataValidation,
            contentProvider: providerSequence?.[0] || process.env.AI_PROVIDER_SEQUENCE || 'default-failover',
            contentProviderSource: providerSequence?.[0] === 'AskStudioBridge' ? 'ask-studio-bridge' : (providerSequence?.[0] || process.env.AI_PROVIDER_SEQUENCE || 'default-failover'),
          },
        },
      });
    } catch (error: any) {
      SysLogService.error('[PublishPlanRoutes] Generate failed', { error: error.message });
      res.status(500).json({ status: 'error', message: error.message });
    }
  });

  app.get('/api/ypp/plan', async (_req, res) => {
    try {
      const db = DatabaseService.getInstance();
      const rows = db.prepare(`
        SELECT
          id,
          channelId,
          title,
          status,
          scheduledDate,
          scheduledTime,
          scheduledAtUtc,
          youtubeUrl,
          youtubeVideoId,
          youtubeStatus,
          processingStatus,
          uploadProgress,
          commentStatus,
          ownerCommentStatus,
          pinnedCommentStatus,
          ghostCommentStatus,
          preferredPlatform,
          videoPath,
          localVideoPath,
          sourceGeneId,
          genomeSignature,
          learningStatus,
          publishedAt,
          retryCount,
          assetQualityStatus,
          assetQualityJson,
          assetHash,
          errorCategory,
          nextRetryAt,
          growthComplianceStatus,
          growthComplianceNotes,
          experimentId,
          experimentArm,
          learningSampleStatus,
          learningConfidence,
          learningSampleSize,
          learningWindow,
          learningDueAt,
          tags,
          playlists,
          alteredContent,
          metadataContractStatus,
          metadataRepairJson,
          metadataRepairedAt,
          lastError,
          lastUploadError,
          lastCommentError,
          provenance,
          authTimestamp
        FROM manifests
        ORDER BY timestamp DESC
        LIMIT 50
      `).all() as any[];

      const fitnessRows = db.prepare(`
        SELECT geneId, status, failureReasons, selectionScore, retentionScore, lastApv, lastRetentionRate, updatedAt
        FROM gene_fitness
      `).all() as any[];
      const fitnessByGene = new Map(fitnessRows.map(row => [row.geneId, row]));
      const retentionRows = db.prepare(`
        SELECT *
        FROM retention_snapshots
        ORDER BY createdAt DESC
      `).all() as any[];
      const retentionByVideoUrl = new Map<string, any>();
      for (const row of retentionRows) {
        if (row.videoUrl && !retentionByVideoUrl.has(row.videoUrl)) {
          retentionByVideoUrl.set(row.videoUrl, row);
        }
      }

      res.json({
        status: 'success',
        data: rows.map(row => {
          const fitness = row.sourceGeneId ? fitnessByGene.get(row.sourceGeneId) : null;
          const retention = retentionByVideoUrl.get(row.youtubeUrl) || retentionByVideoUrl.get(row.videoPath) || null;
          return {
            ...row,
            videoUrl: row.youtubeUrl,
            assetBytes: fileBytes(row.localVideoPath),
            geneFitnessStatus: fitness?.status || null,
            geneFitness: fitness || null,
            feedbackTelemetry: retention ? {
              telemetrySource: retention.telemetrySource || null,
              firstHourVelocity: retention.firstHourVelocity ?? null,
              shortsFeedShare: retention.shortsFeedShare ?? null,
              rewatchRatio: retention.rewatchRatio ?? null,
              studioMetricConfidence: retention.studioMetricConfidence ?? null,
              retentionRate: retention.retentionRate ?? null,
              avdPercent: retention.avdPercent ?? null,
              first3sHold: retention.first3sHold ?? null,
              completionRate: retention.completionRate ?? null,
              createdAt: retention.createdAt ?? null,
            } : null,
          };
        }),
      });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });

  app.get('/api/ypp/experiments', async (_req, res) => {
    try {
      res.json({
        status: 'success',
        data: new ExperimentAnalyticsService().summarize(),
      });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });

  app.get('/api/ypp/operations', async (_req, res) => {
    try {
      res.json({
        status: 'success',
        data: new OperationalControlService().snapshot(),
      });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });

  app.get('/api/ypp/operations/dashboard', async (_req, res) => {
    try {
      res.json({
        status: 'success',
        data: new OperationalControlService().dashboard(),
      });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });

  app.post('/api/ypp/operations/tick', async (_req, res) => {
    try {
      res.json({
        status: 'success',
        data: new OperationalControlService().queueDueWork(),
      });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });

  app.post('/api/ypp/analytics/analyze', async (req, res) => {
    try {
      const { YPPAnalysisService } = await import('./YPPAnalysisService');
      const result = YPPAnalysisService.analyze(req.body || {});
      res.json({ status: 'success', data: result });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });

  app.get('/api/ypp/analytics/report', async (_req, res) => {
    try {
      const { YPPAnalysisService } = await import('./YPPAnalysisService');
      const result = YPPAnalysisService.analyze({});
      const markdown = YPPAnalysisService.generateMarkdown(result);
      res.json({ status: 'success', data: { analysis: result, markdown } });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });


  app.post('/api/ypp/pivot/assess', async (_req, res) => {
    try {
      const { PivotBroadcaster } = await import('./autoPivotService');
      const event = await PivotBroadcaster.runAssessment('/api/ypp/pivot/assess');
      res.json({ status: 'success', data: event });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });

  app.get('/api/ypp/pivot/status', async (_req, res) => {
    try {
      const { AutoPivotService } = await import('./autoPivotService');
      const result = AutoPivotService.assessPivot();
      res.json({ status: 'success', data: result });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });
  app.post('/api/ypp/metadata/backfill', async (req, res) => {
    try {
      const db = DatabaseService.getInstance();
      const limit = Number(req.body?.limit || 100);
      const dryRun = req.body?.dryRun === true;
      res.json({
        status: 'success',
        data: ShortsMetadataAuditService.backfill(db, { limit, dryRun }),
      });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });

  app.post('/api/ypp/plan/:id/generate', async (req, res) => {
    try {
      const row = requireManifest(String(req.params.id));
      const currentStatus = String(row.status || '').toUpperCase();
      const qualityFailed = String(row.assetQualityStatus || '').toUpperCase() === 'FAILED'
        || String(row.errorCategory || '').toUpperCase() === 'QUALITY_GATE';
      if (['GENERATED_ASSET', 'UPLOADING_DOM', 'SCHEDULED', 'PUBLISH_VERIFYING', 'PUBLISHED'].includes(currentStatus) && !qualityFailed) {
        return res.json({ status: 'success', data: { id: row.id, action: 'already_generated', status: row.status } });
      }

      const db = DatabaseService.getInstance();
      db.prepare(`
        UPDATE manifests
        SET status = 'PLANNED',
            workflowOwner = 'RALPH',
            youtubeStatus = 'PLANNED',
            processingStatus = 'QUEUED_FOR_GENERATION',
            uploadProgress = 0,
            localVideoPath = NULL,
            videoPath = NULL,
            assetQualityStatus = NULL,
            assetQualityJson = NULL,
            assetHash = NULL,
            lastError = NULL,
            lastUploadError = NULL,
            errorCategory = NULL,
            nextRetryAt = NULL,
            retryCount = 0,
            updatedAt = ?
        WHERE id = ?
      `).run(Date.now(), row.id);

      res.json({ status: 'success', data: { id: row.id, action: 'queued_generation', status: 'PLANNED' } });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });

  app.post('/api/ypp/plan/:id/publish', async (req, res) => {
    try {
      const row = requireManifest(String(req.params.id));
      if (!row.localVideoPath || !fs.existsSync(row.localVideoPath)) {
        return res.status(409).json({ status: 'error', message: `Manifest ${row.id} has no local generated asset.` });
      }
      const quality = VideoAssetQualityService.inspect(row.localVideoPath);
      if (quality.status !== 'PASSED') {
        const db = DatabaseService.getInstance();
        db.prepare(`
          UPDATE manifests
          SET assetQualityStatus = ?,
              assetQualityJson = ?,
              assetHash = ?,
              lastError = ?,
              errorCategory = 'QUALITY_GATE',
              updatedAt = ?
          WHERE id = ?
        `).run(
          quality.status,
          JSON.stringify(quality),
          quality.sha256,
          `Generated asset failed quality gate: ${quality.reasons.join(', ')}`,
          Date.now(),
          row.id
        );
        return res.status(409).json({ status: 'error', message: `Generated asset failed quality gate: ${quality.reasons.join(', ')}` });
      }
      if (String(row.status || '').toUpperCase() === 'PUBLISHED') {
        return res.json({ status: 'success', data: { id: row.id, action: 'already_published', status: row.status } });
      }

      const db = DatabaseService.getInstance();
      const repairedRow = repairMetadataForPublish(db, row);
      if (!repairedRow) {
        const metadataContract = ShortsMetadataContractService.validate(row);
        const message = `YouTube Shorts metadata contract failed and could not be repaired: ${metadataContract.reasons.join(', ')}`;
        const db = DatabaseService.getInstance();
        db.prepare(`
          UPDATE manifests
          SET status = 'UPLOAD_FAILED',
              youtubeStatus = 'FAILED',
              processingStatus = 'METADATA_CONTRACT_FAILED',
              lastError = ?,
              lastUploadError = ?,
              errorCategory = 'METADATA_CONTRACT',
              metadataContractStatus = 'FAILED',
              metadataRepairJson = ?,
              nextRetryAt = NULL,
              updatedAt = ?
          WHERE id = ?
        `).run(message, message, JSON.stringify(metadataContract), Date.now(), row.id);
        return res.status(409).json({ status: 'error', message });
      }
      Object.assign(row, repairedRow);

      const duplicate = quality.sha256 ? db.prepare(`
        SELECT id, youtubeUrl
        FROM manifests
        WHERE id != ?
          AND assetHash = ?
          AND status IN ('GENERATED_ASSET', 'UPLOADING_DOM', 'SCHEDULED', 'PUBLISH_VERIFYING', 'PUBLISHED', 'UPLOAD_CONFIRMED', 'STUDIO_PROCESSING')
        ORDER BY updatedAt DESC
        LIMIT 1
      `).get(row.id, quality.sha256) as any : null;
      if (duplicate) {
        db.prepare(`
          UPDATE manifests
          SET assetQualityStatus = ?,
              assetQualityJson = ?,
              assetHash = ?,
              lastError = ?,
              errorCategory = 'QUALITY_GATE',
              updatedAt = ?
          WHERE id = ?
        `).run(
          'FAILED',
          JSON.stringify({ ...quality, status: 'FAILED', reasons: [...quality.reasons, 'duplicate_asset'], duplicateOfManifestId: duplicate.id }),
          quality.sha256,
          `Duplicate generated asset already published or scheduled by ${duplicate.id}.`,
          Date.now(),
          row.id
        );
        return res.status(409).json({ status: 'error', message: `Duplicate generated asset already published or scheduled by ${duplicate.id}.` });
      }

      db.prepare(`
        UPDATE manifests
        SET status = 'GENERATED_ASSET',
            workflowOwner = 'RALPH',
            youtubeStatus = 'PENDING',
            processingStatus = 'QUEUED_FOR_UPLOAD',
            commentStatus = 'PENDING',
            ownerCommentStatus = 'PENDING',
            pinnedCommentStatus = 'PENDING',
            learningStatus = 'PENDING',
            youtubeUrl = NULL,
            youtubeVideoId = NULL,
            publishedAt = NULL,
            assetQualityStatus = ?,
            assetQualityJson = ?,
            assetHash = ?,
            lastError = NULL,
            lastUploadError = NULL,
            lastCommentError = NULL,
            errorCategory = NULL,
            nextRetryAt = NULL,
            retryCount = 0,
            updatedAt = ?
        WHERE id = ?
      `).run(quality.status, JSON.stringify(quality), quality.sha256, Date.now(), row.id);

      res.json({ status: 'success', data: { id: row.id, action: 'queued_publish', status: 'GENERATED_ASSET' } });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });

  app.post('/api/ypp/plan/:id/repair-metadata', async (req, res) => {
    try {
      const row = requireManifest(String(req.params.id));
      const db = DatabaseService.getInstance();
      const repair = ShortsMetadataContractService.repair(row, db);
      if (!repair.validation.passed) {
        return res.status(409).json({
          status: 'error',
          message: `Unable to repair Shorts metadata contract: ${repair.validation.reasons.join(', ')}`,
          data: repair
        });
      }

      db.prepare(`
        UPDATE manifests
        SET title = ?,
            description = ?,
            tags = ?,
            playlists = ?,
            alteredContent = ?,
            scheduledDate = ?,
            scheduledTime = ?,
            scheduledAtUtc = ?,
            status = CASE WHEN status = 'UPLOAD_FAILED' AND localVideoPath IS NOT NULL AND localVideoPath != '' THEN 'GENERATED_ASSET' ELSE status END,
            youtubeStatus = CASE WHEN status = 'UPLOAD_FAILED' AND localVideoPath IS NOT NULL AND localVideoPath != '' THEN 'PENDING' ELSE youtubeStatus END,
            processingStatus = CASE WHEN status = 'UPLOAD_FAILED' AND localVideoPath IS NOT NULL AND localVideoPath != '' THEN 'QUEUED_FOR_UPLOAD_METADATA_REPAIRED' ELSE 'METADATA_REPAIRED' END,
            metadataContractStatus = 'REPAIRED',
            metadataRepairJson = ?,
            metadataRepairedAt = ?,
            lastError = NULL,
            lastUploadError = NULL,
            errorCategory = NULL,
            nextRetryAt = NULL,
            updatedAt = ?
        WHERE id = ?
      `).run(
        repair.repaired.title,
        repair.repaired.description,
        repair.repaired.tags,
        repair.repaired.playlists,
        repair.repaired.alteredContent,
        repair.repaired.scheduledDate,
        repair.repaired.scheduledTime,
        repair.repaired.scheduledAtUtc,
        JSON.stringify({
          changedFields: repair.changedFields,
          validation: repair.validation,
        }),
        Date.now(),
        Date.now(),
        row.id
      );

      res.json({ status: 'success', data: { id: row.id, action: 'metadata_repaired', ...repair } });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });

  app.post('/api/ypp/plan/:id/feedback', async (req, res) => {
    try {
      const row = requireManifest(String(req.params.id));
      if (!row.youtubeUrl) {
        return res.status(409).json({ status: 'error', message: `Manifest ${row.id} has no youtubeUrl.` });
      }
      if (String(row.status || '').toUpperCase() !== 'PUBLISHED' || String(row.youtubeStatus || '').toUpperCase() !== 'PUBLISHED') {
        return res.status(409).json({ status: 'error', message: `Manifest ${row.id} must be publicly verified before feedback can run.` });
      }
      if (!row.youtubeVideoId) {
        return res.status(409).json({ status: 'error', message: `Manifest ${row.id} has no youtubeVideoId.` });
      }

      const db = DatabaseService.getInstance();
      db.prepare(`
        UPDATE manifests
        SET status = 'PUBLISHED',
            workflowOwner = 'RALPH',
            youtubeStatus = 'PUBLISHED',
            processingStatus = 'QUEUED_FOR_FEEDBACK',
            videoPath = COALESCE(NULLIF(videoPath, ''), youtubeUrl),
            ownerCommentStatus = CASE WHEN COALESCE(ownerCommentStatus, 'PENDING') = 'POSTED' THEN ownerCommentStatus ELSE 'PENDING' END,
            commentStatus = CASE WHEN COALESCE(commentStatus, 'PENDING') = 'POSTED' THEN commentStatus ELSE 'PENDING' END,
            pinnedCommentStatus = CASE WHEN COALESCE(pinnedCommentStatus, 'PENDING') = 'POSTED' THEN pinnedCommentStatus ELSE 'PENDING' END,
            learningStatus = 'PENDING',
            learningSampleStatus = NULL,
            learningConfidence = NULL,
            learningSampleSize = NULL,
            learningWindow = NULL,
            learningDueAt = NULL,
            lastError = NULL,
            lastCommentError = NULL,
            errorCategory = NULL,
            nextRetryAt = NULL,
            updatedAt = ?
        WHERE id = ?
      `).run(Date.now(), row.id);

      res.json({ status: 'success', data: { id: row.id, action: 'queued_feedback', status: 'PUBLISHED' } });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });

  app.post('/api/thumbnail/generate', (req, res) => {
    try {
      const { subject, stylePreset, bannerText, laserCircle, cautionStripe } = req.body;
      
      const palette = {
        bg: '#000000',
        neon: '#00ff00',
        warning: '#ffcc00',
        laser: '#ff0055',
        text: '#ffffff'
      };
      
      if (stylePreset === 'neon') {
        palette.neon = '#00ffff';
        palette.laser = '#ff00ff';
      } else if (stylePreset === 'drama') {
        palette.neon = '#ff3300';
        palette.laser = '#ffff00';
      }
      
      res.json({
        status: 'success',
        data: {
          generatedAt: Date.now(),
          palette,
          subject: subject || 'AI vs Karen',
          stylePreset: stylePreset || 'cctv',
          bannerText: bannerText || 'AI SNAPS!',
          laserCircle: !!laserCircle,
          cautionStripe: !!cautionStripe,
          noiseIntensity: stylePreset === 'cctv' ? 0.35 : 0.15,
          scanlineSpacing: 4,
          timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19)
        }
      });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });
}
