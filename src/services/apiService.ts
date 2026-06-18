export class ApiService {
  private static readonly defaultTimeoutMs = 90_000;

  /**
   * Core request wrapper handling fetch and global error broadcasting.
   */
  static async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), this.defaultTimeoutMs);
    try {
      const response = await fetch(endpoint, {
        ...options,
        signal: options.signal || controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...options.headers,
        },
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.message || data.error || `HTTP Error: ${response.status}`);
      }

      return data as T;
    } catch (error: any) {
      console.error(`[Neural Engine] API Error at ${endpoint}:`, error);
      // Global Error Notification: Broadcast to the Nervous System UI
      window.dispatchEvent(new CustomEvent('neural-engine-error', { 
        detail: { message: error.message, endpoint } 
      }));
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  static async post<T>(endpoint: string, body: any): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  static async get<T>(endpoint: string): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'GET',
    });
  }
}
