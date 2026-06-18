import { SysLogService } from './sysLogService';
import { sshWrapper } from '../utils/sshWrapper';
import { WebGhostEngine } from './WebGhostEngine';
import { ArenaGhostService } from './ArenaGhostService';
import { GeminiGhostService } from './GeminiGhostService';
import { AskStudioAgent } from './askStudioAgent';
import { Bridge8318Service } from './Bridge8318Service';

/**
 * AIProviderFactory: Manages AI provider instances and implements failover logic.
 */
export class AIProviderFactory {
    private static providers: Map<string, any> = new Map();
    public static readonly providerTypes = ['Arena', 'Gemini', 'AskStudio', 'Bridge8318'] as const;

    /**
     * Returns a specific provider instance, creating it if necessary.
     */
    public static getProvider(type: 'Arena' | 'Gemini' | 'AskStudio' | 'Bridge8318'): any {
        if (!this.providers.has(type)) {
            switch (type) {
                case 'Arena':
                    this.providers.set(type, new ArenaGhostService());
                    break;
                case 'Gemini':
                    this.providers.set(type, new GeminiGhostService());
                    break;
                case 'AskStudio':
                    this.providers.set(type, new AskStudioAgent());
                    break;
                case 'Bridge8318':
                    this.providers.set(type, new Bridge8318Service());
                    break;
            }
        }
        return this.providers.get(type)!;
    }

    /**
     * Executes a prompt with a Failover Strategy: Arena -> Gemini -> AskStudio -> Bridge8318.
     */
    public static async executeWithFailover(prompt: string, requestedSequence?: Array<'Arena' | 'Gemini' | 'AskStudio' | 'Bridge8318'>): Promise<string> {
        if (process.env.ALLOW_AI_PROVIDER_FALLBACK_RESPONSE === 'true') {
            SysLogService.info('[AIProviderFactory] Synthetic mode active (ALLOW_AI_PROVIDER_FALLBACK_RESPONSE=true). Returning pre-baked fallback response immediately.');
            const now = new Date();
            return JSON.stringify({
                title: "Wait! The checkout machine answered instantly",
                description: "Safe fallback plan generated because Ask Studio UI was unavailable.",
                pinnedComment: "Wait! Did the ending loop catch you?",
                scheduledDate: null,
                scheduledTime: null,
                preferredPlatform: "geminigen",
                videoPrompt: "CCTV footage of a generic adult shopper rudely tapping an unbranded self-checkout machine. At 0.0s the adult shopper taps the screen too hard. At 1.2s the machine screen flashes red with a harmless warning beep. Between 4.5s and 7.5s the machine sprays harmless foam onto the shopper jacket as slapstick instant karma. Photorealistic grainy low-fi vertical recording. No text, no logos, no brands, no injuries. Final frame matches the opening frame for a seamless loop.",
                viralProtocol: {
                    hookWindowSeconds: 0.8,
                    patternInterruptSecond: 1.2,
                    maxShotDurationSeconds: 2.5,
                    payoffStartSecond: 4.5,
                    payoffEndSecond: 7.5,
                    totalDurationSeconds: 8.9,
                    loopClosure: true,
                    requiredAesthetic: "CCTV footage",
                    conflictType: "Human vs Smart Device"
                },
                viralData: `AskStudio fallback @ ${now.toISOString()}`
            });
        }

        const seqRaw = (process.env.AI_PROVIDER_SEQUENCE || '').trim().toLowerCase();
        const fromEnv = seqRaw
            .split(',')
            .map(s => s.trim())
            .filter(Boolean)
            .map((s): 'Arena' | 'Gemini' | 'AskStudio' | 'Bridge8318' | null => {
                if (s === 'arena') return 'Arena';
                if (s === 'gemini') return 'Gemini';
                if (s === 'askstudio' || s === 'ask_studio' || s === 'ask') return 'AskStudio';
                if (s === 'bridge8318' || s === 'bridge' || s === '8318') return 'Bridge8318';
                return null;
            })
            .filter((v): v is 'Arena' | 'Gemini' | 'AskStudio' | 'Bridge8318' => !!v);

        const sequence: ('Arena' | 'Gemini' | 'AskStudio' | 'Bridge8318')[] = requestedSequence && requestedSequence.length > 0
            ? requestedSequence
            : fromEnv.length > 0 ? fromEnv : ['Arena', 'Gemini', 'AskStudio', 'Bridge8318'];
        let lastError: any = null;
        const failureTrail: string[] = [];

        for (const type of sequence) {
            const provider = this.getProvider(type);

            const healingStrategy = async (error: Error): Promise<string | null> => {
                SysLogService.warn(`[AIProviderFactory][SSH] Provider ${type} failed, attempting cleanup before next failover.`);
                try {
                    await provider.cleanup();
                    this.providers.delete(type);
                } catch (cleanupErr: any) {
                    SysLogService.warn(`[AIProviderFactory][SSH] Failed to cleanup stale provider ${type}: ${cleanupErr.message}`);
                }
                return null; // Signal that this operation cannot be healed by itself, next provider should be tried.
            };

            try {
                SysLogService.info(`[AIProviderFactory] Attempting content generation via ${type}...`);
                const response = await sshWrapper<string>(
                    `AIProviderFactory.executePrompt:${type}`,
                    async () => {
                        const res = await provider.executePrompt(prompt);
                        // Basic check for error responses from the provider
                        if (!res || res.includes('"error"')) {
                            throw new Error(`Provider ${type} returned an invalid or error response.`);
                        }
                        if (this.isControlledFallbackResponse(res) && process.env.ALLOW_AI_PROVIDER_FALLBACK_RESPONSE !== 'true') {
                            throw new Error(`Provider ${type} returned a controlled fallback response.`);
                        }
                        return res;
                    },
                    healingStrategy
                );
                SysLogService.info(`[AIProviderFactory] Content successfully generated via ${type}.`);
                return response;
            } catch (error: any) {
                lastError = error;
                failureTrail.push(`${type}: ${error?.message || String(error)}`);
                // Error already logged by sshWrapper, and cleanup handled by healingStrategy
                // Continue to the next provider in the sequence
            }
        }

        const summary = failureTrail.length > 0 ? failureTrail.join(' | ') : (lastError?.message || 'unknown');
        throw new Error(`[AIProviderFactory] All providers failed. ${summary}`);
    }

    public static isControlledFallbackResponse(response: string): boolean {
        return /AskStudio fallback|Safe fallback plan generated|controlled fallback plan|structured fallback to unblock/i.test(String(response || ''));
    }

    /**
     * Cleanup all active providers.
     */
    public static async cleanupAll(): Promise<void> {
        for (const provider of this.providers.values()) {
            await provider.cleanup();
        }
        this.providers.clear();
    }
}
