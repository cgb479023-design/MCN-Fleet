import { SysLogService } from './sysLogService';
import { sshWrapper } from '../utils/sshWrapper';
import { WebGhostEngine } from './WebGhostEngine';
import { ArenaGhostService } from './ArenaGhostService';
import { GeminiGhostService } from './GeminiGhostService';
import { AskStudioAgent } from './askStudioAgent';


/**
 * AIProviderFactory: Manages AI provider instances and implements failover logic.
 */
export class AIProviderFactory {
    private static providers: Map<string, WebGhostEngine> = new Map();
    public static readonly providerTypes = ['Arena', 'Gemini', 'AskStudio'] as const;

    /**
     * Returns a specific provider instance, creating it if necessary.
     */
    public static getProvider(type: 'Arena' | 'Gemini' | 'AskStudio'): WebGhostEngine {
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
            }
        }
        return this.providers.get(type)!;
    }

    /**
     * Executes a prompt with a Failover Strategy: Arena -> Gemini -> AskStudio.
     */
    public static async executeWithFailover(prompt: string, requestedSequence?: Array<'Arena' | 'Gemini' | 'AskStudio'>): Promise<string> {
        const seqRaw = (process.env.AI_PROVIDER_SEQUENCE || '').trim().toLowerCase();
        const fromEnv = seqRaw
            .split(',')
            .map(s => s.trim())
            .filter(Boolean)
            .map((s): 'Arena' | 'Gemini' | 'AskStudio' | null => {
                if (s === 'arena') return 'Arena';
                if (s === 'gemini') return 'Gemini';
                if (s === 'askstudio' || s === 'ask_studio' || s === 'ask') return 'AskStudio';
                return null;
            })
            .filter((v): v is 'Arena' | 'Gemini' | 'AskStudio' => !!v);

        const sequence: ('Arena' | 'Gemini' | 'AskStudio')[] = requestedSequence && requestedSequence.length > 0
            ? requestedSequence
            : fromEnv.length > 0 ? fromEnv : ['Arena', 'Gemini', 'AskStudio'];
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
