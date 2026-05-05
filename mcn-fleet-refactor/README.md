# MCN Fleet publish-pipeline refactor pack

This pack contains replacement files and patches for a safer, more observable V2 pipeline:

- DOM remains the write path for Studio upload + scheduling.
- YouTube Data API is used only for low-cost readback of processing / scheduled / published state.
- `manifests` becomes the single source of truth for plan, asset, upload, and owner-comment status.
- `RalphLoopOrchestrator` is the only writer for publish-plan lifecycle state.

## Files included

- `server/services/databaseService.ts`
- `server/services/RalphLoopOrchestrator.ts`
- `server/services/VideoGenerationService.ts`
- `server/services/YouTubeSyncWorker.ts`
- `server/services/registerPublishPlanRoutes.ts`
- `server/matrix/MatrixUploader.ts`
- `src/components/PublishPlan.tsx`
- `src/components/IgnitePanel.tsx`
- `patches/manifests_v2.sql`
- `patches/server_index.patch`

## Manual steps

1. Replace the matching files in the repository.
2. Apply `patches/server_index.patch` manually if `git apply` does not cleanly match your branch.
3. Ensure `googleapis` is installed if it is not already:
   - `npm install googleapis`
4. Set `YOUTUBE_ACCESS_TOKEN` for `YouTubeSyncWorker`.
5. Restart the server and verify:
   - `/api/ypp/generate`
   - `/api/ypp/plan`
   - Ralph starts
   - YouTubeSyncWorker starts

## Known non-implemented items

- No multi-account or "vest" comment automation.
- No automatic bypass of YouTube content-check dialogs.
- No end-to-end live verification was possible here because no browser login state or API credentials were available.
