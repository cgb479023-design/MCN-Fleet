import { WebGhostEngine } from './WebGhostEngine';
import { ArenaGhostService } from './ArenaGhostService';
import { GeminiGhostService } from './GeminiGhostService';
import { AskStudioAgent } from './askStudioAgent';
import { SysLogService } from './sysLogService';

/**
 * AIProviderFactory: Manages AI provider instances and implements failover logic.
 */
export class AIProviderFactory {
    private static providers: Map<string, WebGhostEngine> = new Map();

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
    public static async executeWithFailover(prompt: string): Promise<string> {
        const sequence: ('Arena' | 'Gemini' | 'AskStudio')[] = ['Arena', 'Gemini', 'AskStudio'];
        let lastError: any = null;

        for (const type of sequence) {
            try {
                SysLogService.info(`[AIProviderFactory] Attempting content generation via ${type}...`);
                const provider = this.getProvider(type);
                const response = await provider.executePrompt(prompt);

                // Basic check for error responses from the provider
                if (!response || response.includes('"error"')) {
                    throw new Error(`Provider ${type} returned an invalid or error response.`);
                }

                SysLogService.info(`[AIProviderFactory] Content successfully generated via ${type}.`);
                return response;
            } catch (error: any) {
                lastError = error;
                SysLogService.warn(`[AIProviderFactory] Provider ${type} failed: ${error.message}. Sequential fallback engaged.`);
            }
        }

        throw new Error(`[AIProviderFactory] All providers failed. Final error: ${lastError?.message}`);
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
