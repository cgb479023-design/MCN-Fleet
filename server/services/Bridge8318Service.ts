import { SysLogService } from './sysLogService';

/**
 * Bridge8318Service: Adapter for the local 8318 Bridge API.
 * This provider bypasses browser-based automation and talks directly to the 
 * OpenAI-compatible local bridge for maximum stability and speed.
 */
export class Bridge8318Service {
    private readonly providerName = 'Bridge8318';
    private readonly endpoint = process.env.BRIDGE_8318_ENDPOINT || 'http://127.0.0.1:8318/v1/chat/completions';
    private readonly model = process.env.BRIDGE_8318_MODEL || 'meta-llama/Llama-3-70b-instruct';

    public async executePrompt(prompt: string): Promise<string> {
        SysLogService.info(`[${this.providerName}] Routing request to local bridge at ${this.endpoint}...`);
        
        try {
            const response = await fetch(this.endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${process.env.BRIDGE_8318_API_KEY || 'sk-bridge-8318'}`
                },
                body: JSON.stringify({
                    model: this.model,
                    messages: [
                        { role: 'system', content: 'You are an AI Content Strategist. Your ONLY output must be a valid JSON object.' },
                        { role: 'user', content: prompt }
                    ],
                    temperature: 0.7,
                    response_format: { type: 'json_object' }
                })
            });

            if (!response.ok) {
                const errorText = await response.text();
                throw new Error(`Bridge API returned ${response.status}: ${errorText}`);
            }

            const data = await response.json();
            const content = data.choices?.[0]?.message?.content;
            
            if (!content) {
                throw new Error('Bridge API returned empty content.');
            }

            // Return raw content to be parsed by ResponseParser
            return content;
        } catch (error: any) {
            SysLogService.error(`[${this.providerName}] Bridge execution failed`, { error: error.message });
            throw error;
        }
    }

    public async cleanup(): Promise<void> {
        // Stateless API, nothing to cleanup
        return Promise.resolve();
    }
}
