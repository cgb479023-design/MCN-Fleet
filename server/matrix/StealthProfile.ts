import { SysLogService } from '../services/sysLogService';
import crypto from 'crypto';

/**
 * 🛡️ L2 反检测层：浏览器指纹随机化引擎
 * 
 * 为每个 Profile 生成唯一的、确定性的浏览器指纹参数，
 * 使 YouTube/Google 无法通过 Canvas、WebGL、字体枚举等
 * 将不同 Profile 关联为同一台物理机器。
 * 
 * 指纹基于 profileId 的 Hash 生成，确保同一 Profile 
 * 每次启动都有一致的指纹（避免频繁变化触发异常检测）。
 */

// 真实世界常见的 User-Agent 池
const USER_AGENT_POOL = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7_1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7_1) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Safari/605.1.15',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7_1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36',
];

// 常见屏幕分辨率
const VIEWPORT_POOL = [
    { width: 1920, height: 1080 },
    { width: 1366, height: 768 },
    { width: 1536, height: 864 },
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
    { width: 1600, height: 900 },
    { width: 2560, height: 1440 },
    { width: 1280, height: 800 },
];

// 常见时区
const TIMEZONE_POOL = [
    'America/New_York',
    'America/Chicago',
    'America/Los_Angeles',
    'Europe/London',
    'Europe/Paris',
    'Asia/Tokyo',
    'Asia/Singapore',
    'Australia/Sydney',
];

// 常见语言
const LOCALE_POOL = [
    'en-US', 'en-GB', 'en-AU', 'en-CA', 'fr-FR', 'de-DE', 'ja-JP', 'es-ES',
];

export interface StealthFingerprint {
    profileId: string;
    userAgent: string;
    viewport: { width: number; height: number };
    locale: string;
    timezone: string;
    /** WebGL renderer string to spoof */
    webglVendor: string;
    webglRenderer: string;
    /** Canvas noise seed (injected per-profile) */
    canvasNoiseSeed: number;
    /** Number of spoof fonts to add/remove */
    fontNoiseSeed: number;
    /** Hardware concurrency (CPU cores) */
    hardwareConcurrency: number;
    /** Device memory (GB) */
    deviceMemory: number;
    /** Platform string */
    platform: string;
}

// WebGL renderer variations
const WEBGL_RENDERERS = [
    { vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 630, OpenGL 4.5)' },
    { vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 Ti, OpenGL 4.5)' },
    { vendor: 'Google Inc. (AMD)', renderer: 'ANGLE (AMD, AMD Radeon RX 580, OpenGL 4.5)' },
    { vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics, OpenGL 4.5)' },
    { vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060, OpenGL 4.5)' },
    { vendor: 'Google Inc. (AMD)', renderer: 'ANGLE (AMD, AMD Radeon RX 6600 XT, OpenGL 4.5)' },
    { vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, Intel(R) HD Graphics 620, OpenGL 4.5)' },
    { vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070, OpenGL 4.5)' },
];

const PLATFORMS = ['Win32', 'MacIntel', 'Linux x86_64'];

export class StealthProfile {
    /**
     * 基于 profileId 的 Hash 确定性地选择指纹参数
     * 同一 profileId 每次调用都会返回完全相同的指纹
     */
    public static generate(profileId: string): StealthFingerprint {
        const hash = crypto.createHash('sha256').update(profileId).digest();

        const uaIndex = hash[0] % USER_AGENT_POOL.length;
        const vpIndex = hash[1] % VIEWPORT_POOL.length;
        const tzIndex = hash[2] % TIMEZONE_POOL.length;
        const lcIndex = hash[3] % LOCALE_POOL.length;
        const glIndex = hash[4] % WEBGL_RENDERERS.length;
        const pfIndex = hash[5] % PLATFORMS.length;

        const isKarenAi = String(profileId || '').toUpperCase() === 'KAREN_AI';
        const fingerprint: StealthFingerprint = {
            profileId,
            userAgent: USER_AGENT_POOL[uaIndex],
            viewport: VIEWPORT_POOL[vpIndex],
            locale: isKarenAi ? 'en-US' : LOCALE_POOL[lcIndex],
            timezone: isKarenAi ? 'America/New_York' : TIMEZONE_POOL[tzIndex],
            webglVendor: WEBGL_RENDERERS[glIndex].vendor,
            webglRenderer: WEBGL_RENDERERS[glIndex].renderer,
            canvasNoiseSeed: hash.readUInt16BE(6),
            fontNoiseSeed: hash[8] % 5,
            hardwareConcurrency: [2, 4, 6, 8, 12, 16][hash[9] % 6],
            deviceMemory: [2, 4, 8, 16][hash[10] % 4],
            platform: PLATFORMS[pfIndex],
        };

        SysLogService.info(`[StealthProfile] 🛡️ Generated fingerprint for ${profileId}: UA=${uaIndex}, VP=${vpIndex}x, GL=${WEBGL_RENDERERS[glIndex].renderer.substring(0, 30)}...`);
        return fingerprint;
    }

    /**
     * 生成 Playwright 注入脚本：在页面加载前覆盖浏览器指纹 API
     * 注入到 context.addInitScript() 中
     */
    public static getInjectionScript(fp: StealthFingerprint): string {
        return `
      // ========== STEALTH INJECTION V1.0 ==========

      // 1. Navigator 属性覆盖
      Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => ${fp.hardwareConcurrency} });
      Object.defineProperty(navigator, 'deviceMemory', { get: () => ${fp.deviceMemory} });
      Object.defineProperty(navigator, 'platform', { get: () => '${fp.platform}' });
      Object.defineProperty(navigator, 'languages', { get: () => ['${fp.locale}', 'en'] });

      // 2. WebGL 指纹覆盖
      const getParameterProxy = new Proxy(WebGLRenderingContext.prototype.getParameter, {
        apply(target, thisArg, args) {
          const param = args[0];
          // UNMASKED_VENDOR_WEBGL
          if (param === 0x9245) return '${fp.webglVendor}';
          // UNMASKED_RENDERER_WEBGL
          if (param === 0x9246) return '${fp.webglRenderer}';
          return Reflect.apply(target, thisArg, args);
        }
      });
      WebGLRenderingContext.prototype.getParameter = getParameterProxy;

      // Also override WebGL2
      if (typeof WebGL2RenderingContext !== 'undefined') {
        WebGL2RenderingContext.prototype.getParameter = getParameterProxy;
      }

      // 3. Canvas 指纹噪声注入
      const NOISE_SEED = ${fp.canvasNoiseSeed};
      const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
      HTMLCanvasElement.prototype.toDataURL = function(type) {
        const ctx = this.getContext('2d');
        if (ctx && this.width > 0 && this.height > 0) {
          // 在不可见像素区域注入微噪声
          const imageData = ctx.getImageData(0, 0, Math.min(this.width, 2), Math.min(this.height, 2));
          for (let i = 0; i < imageData.data.length; i += 4) {
            // 微调 RGB 通道 ± 1, 基于 seed 确定性
            imageData.data[i] = Math.max(0, Math.min(255, imageData.data[i] + ((NOISE_SEED + i) % 3) - 1));
          }
          ctx.putImageData(imageData, 0, 0);
        }
        return origToDataURL.apply(this, arguments as any);
      };

      // 4. 隐藏 Playwright/自动化痕迹
      Object.defineProperty(navigator, 'webdriver', { get: () => false });
      delete (window as any).cdc_adoQpoasnfa76pfcZLmcfl_Array;
      delete (window as any).cdc_adoQpoasnfa76pfcZLmcfl_Promise;
      delete (window as any).cdc_adoQpoasnfa76pfcZLmcfl_Symbol;

      // 5. Chrome Runtime 伪造 (使页面认为是正常 Chrome)
      if (!window.chrome) {
        (window as any).chrome = { runtime: {}, loadTimes: () => ({}) };
      }

      // 6. Permission 查询伪造
      const origQuery = Permissions.prototype.query;
      Permissions.prototype.query = function(parameters: any) {
        if (parameters.name === 'notifications') {
          return Promise.resolve({ state: Notification.permission } as PermissionStatus);
        }
        return origQuery.apply(this, arguments as any);
      };

      console.log('[STEALTH] Fingerprint injection complete. Seed: ${fp.canvasNoiseSeed}');
    `;
    }
}
