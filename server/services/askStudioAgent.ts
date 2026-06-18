import { WebGhostEngine } from './WebGhostEngine';
import { SysLogService } from './sysLogService';
import { SemanticDomIntrospector, type SemanticDomStrategy } from '../matrix/SemanticDomIntrospector';

/**
 * AskStudioAgent: Specialized implementation for YouTube Studio's "Ask AI" interface.
 * Now extends WebGhostEngine for unified browser management.
 */
export class AskStudioAgent extends WebGhostEngine {
  constructor() {
    super(
      'AskStudio',
      process.env.ASKSTUDIO_RUNTIME_PROFILE || 'askstudio-runtime',
      process.env.ASKSTUDIO_SOURCE_PROFILE || 'profile_KAREN_AI'
    );
  }

  private shouldAllowFallback(): boolean {
    const asBool = (value: any): boolean => value === true || value === 'true' || value === 1 || value === '1';
    const realMode = asBool(process.env.E2E_REAL_MODE);
    const degradedRealMode = asBool(process.env.E2E_REAL_MODE_DEGRADED);
    return !realMode || degradedRealMode;
  }

  /**
   * YouTube Studio specific interaction logic.
   */
  protected async interact(prompt: string): Promise<string> {
    if (!this.page) throw new Error('Page not initialized');

    try {
      if (!this.page.url().includes('studio.youtube.com')) {
        SysLogService.info('[AskStudio] Navigating to YouTube Studio...');
        await this.page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded' });
      }
      await this.handleStudioInterstitials();
    } catch (error: any) {
      SysLogService.error('[AskStudio] Navigation failed', { error: error.message });
      throw error;
    }

    if (await this.isLoginWall()) {
      if (this.shouldAllowFallback()) {
        SysLogService.warn('[AskStudio] Login wall detected; returning controlled fallback plan.');
        return this.buildFallbackPlan(prompt);
      }
      throw new Error('AskStudio login wall detected in strict real mode.');
    }

    const MAX_RETRIES = 3;
    let attempt = 0;

    while (attempt < MAX_RETRIES) {
      try {
        const semantic = this.getSemantic();
        
        // Check for visible pre-execution rate limits/errors in dialog
        const dialogText = await this.readAskStudioDialogText();
        if (/temporarily paused|rate limit|try again later|couldn't create/i.test(dialogText)) {
          SysLogService.warn(`[AskStudio] Pre-execution rate limit/error detected in dialog: "${dialogText}".`);
          throw new Error('RATE_LIMIT_DETECTED');
        }

        const baselineDialogText = await this.readAskStudioDialogText();
        await this.ensureAskAiSurface(semantic);
        await this.injectPromptViaUI(prompt, semantic);

        const rawResponse = await this.waitForAskStudioResponse(prompt, baselineDialogText, semantic);

        if (!rawResponse) {
          throw new Error('Response container found but content was empty.');
        }

        return rawResponse;
      } catch (error: any) {
        attempt++;
        const isRetriable = error.message === 'RATE_LIMIT_DETECTED' || 
          /rate limit|rate-limited|temporarily paused|try again later|transient service error/i.test(error.message);

        if (isRetriable && attempt < MAX_RETRIES) {
          const delaySec = 30 * Math.pow(2, attempt - 1);
          SysLogService.warn(`[AskStudio] Ask Studio rate-limited or transient error encountered (attempt ${attempt}/${MAX_RETRIES}). Waiting ${delaySec}s before retrying...`);
          
          // Try to close dialog first to reset dialog state
          await this.page.evaluate(() => {
            const closeBtn = Array.from(document.querySelectorAll('button, ytcp-icon-button, [role="button"]'))
              .find(b => {
                const label = (b.getAttribute('aria-label') || b.textContent || '').toLowerCase();
                return label.includes('close') || label.includes('dismiss');
              });
            if (closeBtn) (closeBtn as HTMLElement).click();
          }).catch(() => {});
          
          await this.page.waitForTimeout(2000);
          await this.page.waitForTimeout(delaySec * 1000);
          continue; // retry
        }

        if (attempt >= MAX_RETRIES) {
          if (this.shouldAllowFallback()) {
            SysLogService.warn('[AskStudio] Failed to retrieve response from Ask AI after retries, returning structured fallback to unblock', { error: error.message });
            return this.buildFallbackPlan(prompt);
          }
          throw error;
        }
      }
    }

    throw new Error('AskStudio interaction failed without explicit return.');
  }

  /**
   * Multi-strategy semantic prompt injection.
   */
  private async injectPromptViaUI(prompt: string, semantic: SemanticDomIntrospector) {
    if (!this.page) return;

    if (!(await this.hasAskAiSurface())) {
      const bodyText = await this.page.evaluate(() => document.body?.innerText?.slice(0, 2000) || '');
      if (/channel dashboard/i.test(bodyText)) {
        throw new Error('AskStudio dashboard loaded, but Ask AI surface is still unavailable for prompt injection.');
      }
    }

    const inputStrategies: SemanticDomStrategy[] = [
      { kind: 'role', role: 'textbox', name: /ask|ask studio|prompt|input|chat/i },
      { kind: 'label', name: /ask|ask studio|prompt|input|chat/i },
      { kind: 'css', selector: 'div[contenteditable="true"][aria-label*="Ask something" i]' },
      { kind: 'css', selector: 'div[contenteditable="true"][aria-label*="Ask" i]' },
      { kind: 'css', selector: '[placeholder*="Ask something" i]' },
      { kind: 'css', selector: '[placeholder*="Ask" i]' },
      { kind: 'css', selector: 'input[placeholder*="Ask something" i], textarea[placeholder*="Ask something" i]' },
      { kind: 'css', selector: 'input[placeholder*="Ask" i], textarea[placeholder*="Ask" i]' },
      { kind: 'css', selector: '#ask-ai-input' }
    ];
    const sendStrategies: SemanticDomStrategy[] = [
      { kind: 'role', role: 'button', name: /send|submit|ask/i },
      { kind: 'text', text: /send|submit|ask/i },
      { kind: 'css', selector: 'button[aria-label*="Send" i]' },
      { kind: 'css', selector: '.send-button' }
    ];

    try {
      const deepFill = await this.fillPromptViaDeepDom(prompt);
      const geometryFill = deepFill.filled ? { submitted: false, panelFound: true } : await this.fillPromptViaPanelGeometry(prompt);
      if (!deepFill.filled && !geometryFill.submitted) {
        await semantic.fill('Ask AI Prompt Input', prompt, inputStrategies, false);
      }
      if (!geometryFill.submitted) {
        await this.page.keyboard.press('Enter').catch(() => {});
      }
      await this.page.waitForTimeout(1200);

      const draftState = await this.clickDeepSendButton(prompt);

      if (!draftState.clicked && draftState.draftText.includes(prompt.slice(0, Math.min(prompt.length, 16)))) {
        try {
          await semantic.click('Ask AI Send Button', sendStrategies);
        } catch {
          await this.page.keyboard.press('Enter').catch(() => {});
        }
      }
      SysLogService.info('[AskStudio] Prompt injected via semantic DOM introspection.');
    } catch (error: any) {
      SysLogService.error('[AskStudio] Semantic prompt injection failed', { error: error.message });
      throw error;
    }
  }

  private async fillPromptViaPanelGeometry(prompt: string): Promise<{ submitted: boolean; panelFound: boolean }> {
    if (!this.page) return { submitted: false, panelFound: false };
    const rect = await this.page.evaluate(() => {
      const candidates = Array.from(document.querySelectorAll('#creator-chat-dialog,[role="dialog"],ytcp-dialog,tp-yt-paper-dialog')) as HTMLElement[];
      for (const el of candidates) {
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        const text = (el.innerText || el.textContent || '').toLowerCase();
        if (
          box.width > 250 &&
          box.height > 250 &&
          style.visibility !== 'hidden' &&
          style.display !== 'none' &&
          /ask|studio|help|suggestion|something/.test(text)
        ) {
          return { x: box.x, y: box.y, width: box.width, height: box.height };
        }
      }
      return null;
    }).catch(() => null);

    if (!rect) return { submitted: false, panelFound: false };
    const inputX = Math.round(rect.x + Math.min(96, rect.width * 0.22));
    const inputY = Math.round(rect.y + rect.height - 62);
    const sendX = Math.round(rect.x + rect.width - 44);
    const sendCandidates = [
      Math.round(rect.y + rect.height - 62),
      Math.round(rect.y + rect.height - 42)
    ];
    await this.page.mouse.click(inputX, inputY).catch(() => {});
    await this.page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A').catch(() => {});
    await this.page.keyboard.press('Backspace').catch(() => {});
    await this.page.keyboard.type(prompt, { delay: 2 }).catch(() => {});
    await this.page.waitForTimeout(300);
    for (const sendY of sendCandidates) {
      await this.page.mouse.click(sendX, sendY).catch(() => {});
      await this.page.waitForTimeout(350);
    }
    SysLogService.info(`[AskStudio] Submitted prompt via visible panel geometry: ${JSON.stringify({ inputX, inputY, sendX, sendCandidates })}`);
    return { submitted: true, panelFound: true };
  }

  private async fillPromptViaDeepDom(prompt: string): Promise<{ filled: boolean; targetFound: boolean; targetTag?: string }> {
    if (!this.page) return { filled: false, targetFound: false };
    return await this.page.evaluate((value) => {
      const elements: Element[] = [];
      const visit = (root: Document | ShadowRoot | Element) => {
        const children = root instanceof Element
          ? Array.from(root.children)
          : Array.from(root.querySelectorAll(':scope > *'));
        for (const child of children) {
          elements.push(child);
          const shadowRoot = (child as HTMLElement).shadowRoot;
          if (shadowRoot) visit(shadowRoot);
          visit(child);
        }
      };
      visit(document);

      const candidate = elements.find((el) => {
        const html = el as HTMLElement;
        const label = [
          html.getAttribute('aria-label'),
          html.getAttribute('placeholder'),
          html.getAttribute('role'),
          html.id,
          html.className
        ].filter(Boolean).join(' ');
        return (
          el instanceof HTMLTextAreaElement ||
          el instanceof HTMLInputElement ||
          html.isContentEditable ||
          html.getAttribute('contenteditable') === 'true' ||
          html.getAttribute('role') === 'textbox'
        ) && /ask|prompt|message|input/i.test(label);
      }) as HTMLElement | undefined;

      if (!candidate) return { filled: false, targetFound: false };
      candidate.focus();
      if (candidate instanceof HTMLInputElement || candidate instanceof HTMLTextAreaElement) {
        candidate.value = value;
        candidate.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
        candidate.dispatchEvent(new Event('change', { bubbles: true }));
        return { filled: candidate.value.includes(value.slice(0, 16)), targetFound: true, targetTag: candidate.tagName };
      }

      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(candidate);
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.execCommand('insertText', false, value);
      candidate.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
      return {
        filled: (candidate.textContent || '').includes(value.slice(0, 16)),
        targetFound: true,
        targetTag: candidate.tagName
      };
    }, prompt).catch(() => ({ filled: false, targetFound: false }));
  }

  private async clickDeepSendButton(prompt: string): Promise<{ draftText: string; clicked: boolean; sendFound: boolean }> {
    if (!this.page) return { draftText: '', clicked: false, sendFound: false };
    return await this.page.evaluate((expectedPrompt) => {
      const elements: Element[] = [];
      const visit = (root: Document | ShadowRoot | Element) => {
        const children = root instanceof Element
          ? Array.from(root.children)
          : Array.from(root.querySelectorAll(':scope > *'));
        for (const child of children) {
          elements.push(child);
          const shadowRoot = (child as HTMLElement).shadowRoot;
          if (shadowRoot) visit(shadowRoot);
          visit(child);
        }
      };
      visit(document);

      const textOf = (el: Element | null): string => {
        if (!el) return '';
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return el.value || '';
        return el.textContent || '';
      };

      const draftEl = elements.find((el) => {
        const html = el as HTMLElement;
        const aria = html.getAttribute('aria-label') || '';
        const placeholder = html.getAttribute('placeholder') || '';
        const editable = html.getAttribute('contenteditable') === 'true';
        return (
          editable ||
          el instanceof HTMLTextAreaElement ||
          el instanceof HTMLInputElement
        ) && /ask|prompt|message/i.test(`${aria} ${placeholder}`);
      }) as HTMLElement | undefined;

      const draftText = textOf(draftEl).trim();
      const promptProbe = expectedPrompt.slice(0, Math.min(expectedPrompt.length, 16));
      const hasDraft = draftText.includes(promptProbe);
      const sendEl = elements.find((el) => {
        const html = el as HTMLElement;
        const label = [
          html.id,
          html.getAttribute('aria-label'),
          html.getAttribute('title'),
          html.getAttribute('role'),
          html.textContent
        ].filter(Boolean).join(' ');
        const disabled = html.getAttribute('aria-disabled') === 'true' || html.hasAttribute('disabled');
        return !disabled && /action-button|send|submit/i.test(label);
      }) as HTMLElement | undefined;

      if (hasDraft && sendEl) {
        sendEl.click();
        return { draftText, clicked: true, sendFound: true };
      }

      return { draftText, clicked: false, sendFound: Boolean(sendEl) };
    }, prompt).catch(() => ({ draftText: '', clicked: false, sendFound: false }));
  }

  private getSemantic(): SemanticDomIntrospector {
    if (!this.page) throw new Error('Page not initialized');
    return new SemanticDomIntrospector(this.page, {
      moduleName: 'AskStudio',
      maxRetries: 3
    });
  }

  private async waitForAskStudioResponse(
    prompt: string,
    baselineDialogText: string,
    semantic: SemanticDomIntrospector
  ): Promise<string> {
    if (!this.page) throw new Error('Page not initialized');

    for (let attempt = 0; attempt < 20; attempt++) {
      const errorState = await this.page.locator('text=/something went wrong|try again later/i').first().isVisible().catch(() => false);
      if (errorState) {
        throw new Error('AskStudio accepted the prompt but returned a transient service error.');
      }

      const currentDialogText = await this.readAskStudioDialogText();
      
      // Cancellation detection & auto-recovery
      const isCancelled = /canceled this response|cancelled this response|you canceled|you cancelled/i.test(currentDialogText);
      if (isCancelled) {
        SysLogService.warn('[AskStudio] Response was cancelled; simulating click on Send button...');
        await this.page.evaluate(() => {
          const sendBtn = Array.from(document.querySelectorAll('button, ytcp-icon-button, [role="button"]'))
            .find(b => {
              const label = (b.id || b.getAttribute('aria-label') || b.textContent || '').toLowerCase();
              return /send|submit/i.test(label) && !b.hasAttribute('disabled');
            });
          if (sendBtn) (sendBtn as HTMLElement).click();
        }).catch(() => {});
        await this.page.waitForTimeout(3000);
        continue;
      }

      // Rate limit or pause detection during generation
      const isRateLimited = /temporarily paused|rate limit|try again later|couldn't create/i.test(currentDialogText);
      if (isRateLimited) {
        throw new Error('AskStudio was rate-limited or paused during generation.');
      }

      // Direct JSON extraction failsafe (mirrors target project's failsafe)
      if (attempt > 8) {
        const keyIndex = currentDialogText.lastIndexOf('"algorithmStage"');
        if (keyIndex !== -1) {
          const firstBrace = currentDialogText.lastIndexOf('{', keyIndex);
          const endBrace = currentDialogText.indexOf('}', keyIndex);
          const lastBraceToUse = endBrace !== -1 ? endBrace : currentDialogText.lastIndexOf('}');
          if (firstBrace !== -1 && lastBraceToUse !== -1 && lastBraceToUse > firstBrace) {
            const possibleJson = currentDialogText.substring(firstBrace, lastBraceToUse + 1);
            if (possibleJson.length > 200 && !possibleJson.includes('YYYY')) {
              SysLogService.info('[AskStudio] Response resolved via direct JSON detection failsafe.');
              return possibleJson;
            }
          }
        }
      }

      const extracted = this.extractResponseFromDialog(currentDialogText, baselineDialogText, prompt);
      if (extracted) {
        return extracted;
      }

      const containerResponse =
        await this.page.textContent('ytcp-ask-ai-response .content-body').catch(() => null) ||
        await this.page.textContent('[data-testid="ask-ai-response"]').catch(() => null);
      if (containerResponse?.trim()) {
        return containerResponse.trim();
      }

      await this.page.waitForTimeout(3000);
    }

    await semantic.waitVisible('Ask AI Response Container', [
      { kind: 'css', selector: 'ytcp-ask-ai-response .content-body' },
      { kind: 'css', selector: '[data-testid="ask-ai-response"]' },
      { kind: 'text', text: /something went wrong|try again later/i }
    ]);

    const fallbackResponse =
      await this.page.textContent('ytcp-ask-ai-response .content-body').catch(() => null) ||
      await this.page.textContent('[data-testid="ask-ai-response"]').catch(() => null);
    if (fallbackResponse?.trim()) {
      return fallbackResponse.trim();
    }

    throw new Error('AskStudio response did not stabilize into a readable DOM payload.');
  }

  private async readAskStudioDialogText(): Promise<string> {
    if (!this.page) return '';
    return await this.page.evaluate(() => {
      const dialog =
        (document.querySelector('#creator-chat-dialog') as HTMLElement | null) ||
        (document.querySelector('[aria-label="Ask Studio dialog"]') as HTMLElement | null);
      return (dialog?.innerText || dialog?.textContent || '').replace(/\s+/g, ' ').trim();
    }).catch(() => '');
  }

  private extractResponseFromDialog(currentText: string, baselineText: string, prompt: string): string | null {
    const sanitize = (value: string): string =>
      value
        .replace(/Help panel header selected\.[\s\S]*?drop\./gi, ' ')
        .replace(/Ask Studio/gi, ' ')
        .replace(/Hello,\s*Mark Bobl \| Karen vs AI/gi, ' ')
        .replace(/How can I help you\?/gi, ' ')
        .replace(/How can Ask Studio help me\?/gi, ' ')
        .replace(/Summarize comments/gi, ' ')
        .replace(/Suggest new video ideas/gi, ' ')
        .replace(/Summarize my channel performance/gi, ' ')
        .replace(/More suggestions/gi, ' ')
        .replace(/AI can make mistakes\.[\s\S]*$/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const baseline = sanitize(baselineText);
    let current = sanitize(currentText);
    if (!current || current.length <= baseline.length + 20) {
      return null;
    }

    if (baseline && current.startsWith(baseline)) {
      current = current.slice(baseline.length).trim();
    } else if (baseline) {
      current = current.replace(baseline, '').trim();
    }

    current = current.replace(prompt, '').trim();
    const promptTail = prompt.slice(Math.max(0, prompt.length - 18)).trim();
    if (promptTail) {
      const tailIndex = current.indexOf(promptTail);
      if (tailIndex >= 0 && tailIndex < 40) {
        current = current.slice(tailIndex + promptTail.length).trim();
      }
    }

    return current.length >= 60 ? current : null;
  }

  private async ensureAskAiSurface(semantic: SemanticDomIntrospector): Promise<void> {
    if (!this.page) return;

    if (await this.hasAskAiSurface()) {
      return;
    }

    await this.page.waitForTimeout(1500);
    if (await this.hasAskAiSurface()) {
      return;
    }

    const hostClicked = await this.page.evaluate(() => {
      const hosts = [
        document.querySelector('ytcp-creator-chat-trigger') as HTMLElement | null,
        document.querySelector('ytcp-sam-chat') as HTMLElement | null
      ].filter(Boolean) as HTMLElement[];

      for (const host of hosts) {
        try {
          const innerButton =
            (host.querySelector('ytcp-icon-button, button, [role="button"]') as HTMLElement | null) ||
            (host.shadowRoot?.querySelector('button, ytcp-icon-button, [role="button"]') as HTMLElement | null);
          (innerButton || host).click();
          return host.tagName;
        } catch {
          // try next candidate
        }
      }
      return null;
    });

    if (hostClicked) {
      SysLogService.info(`[AskStudio] Triggered ${hostClicked} host click while probing Ask AI surface.`);
      await this.page.waitForTimeout(3000);
      if (await this.hasAskAiSurface()) {
        return;
      }
    }

    const coordProbe = await this.page.evaluate(() => {
      const creatorChatHost = document.querySelector('ytcp-creator-chat-trigger') as HTMLElement | null;
      const samHost = document.querySelector('ytcp-sam-chat') as HTMLElement | null;
      const helpHost = document.querySelector('ytcp-help') as HTMLElement | null;
      const inboxHost = document.querySelector('ytcp-inbox-trigger') as HTMLElement | null;
      const clickHost = creatorChatHost || samHost || helpHost;
      if (!clickHost) return null;

      const clickRect = clickHost.getBoundingClientRect();
      const y = Math.round(clickRect.top + clickRect.height / 2);
      const x = Math.round(clickRect.left + Math.max(clickRect.width, 40) / 2);
      const target = document.elementFromPoint(x, y) as HTMLElement | null;
      return {
        x,
        y,
        tag: target?.tagName || null,
        aria: target?.getAttribute?.('aria-label') || null,
        className: target?.className || null,
        hasInboxHost: Boolean(inboxHost),
        clickHostTag: clickHost.tagName
      };
    });

    if (coordProbe) {
      const probePoints = [
        { x: coordProbe.x, y: coordProbe.y },
        { x: coordProbe.x - 8, y: coordProbe.y },
        { x: coordProbe.x + 8, y: coordProbe.y }
      ];

      for (const point of probePoints) {
        await this.page.mouse.click(point.x, point.y).catch(() => {});
        SysLogService.info(`[AskStudio] Triggered mouse probe near Ask Studio icon: ${JSON.stringify({ ...coordProbe, ...point })}`);
        await this.page.waitForTimeout(2500);
        if (await this.hasAskAiSurface()) {
          return;
        }
      }
    }

    const studioState = await this.page.evaluate(() => {
      const bodyText = document.body?.innerText?.slice(0, 2000) || '';
      const creatorChatHost = document.querySelector('ytcp-creator-chat-trigger') as HTMLElement | null;
      const samHost = document.querySelector('ytcp-sam-chat') as HTMLElement | null;
      const helpHost = document.querySelector('ytcp-help') as HTMLElement | null;
      const creatorChatRect = creatorChatHost?.getBoundingClientRect();
      const samRect = samHost?.getBoundingClientRect();
      const helpRect = helpHost?.getBoundingClientRect();
      return {
        bodyText,
        hasCreatorChatHost: Boolean(creatorChatHost),
        creatorChatRect: creatorChatRect ? { x: creatorChatRect.x, y: creatorChatRect.y, width: creatorChatRect.width, height: creatorChatRect.height } : null,
        hasSamHost: Boolean(samHost),
        samRect: samRect ? { x: samRect.x, y: samRect.y, width: samRect.width, height: samRect.height } : null,
        hasHelpHost: Boolean(helpHost),
        helpRect: helpRect ? { x: helpRect.x, y: helpRect.y, width: helpRect.width, height: helpRect.height } : null
      };
    });

    await semantic.waitVisible('Ask AI Surface', [
      { kind: 'text', text: /how can i help you/i },
      { kind: 'text', text: /more suggestions/i },
      { kind: 'role', role: 'textbox', name: /ask studio|ask ai|ask|prompt/i },
      { kind: 'label', name: /ask studio|ask ai|ask|prompt/i },
      { kind: 'css', selector: 'div[contenteditable="true"][aria-label*="Ask something" i]' },
      { kind: 'css', selector: 'div[contenteditable="true"][aria-label*="Ask" i]' },
      { kind: 'css', selector: '[placeholder*="Ask something" i]' },
      { kind: 'css', selector: '[placeholder*="Ask" i]' },
      { kind: 'css', selector: '#ask-ai-input' },
      { kind: 'css', selector: 'ytcp-ask-ai-response .content-body' },
      { kind: 'css', selector: '[data-testid="ask-ai-response"]' }
    ]).catch((error: any) => {
      const body = String(studioState.bodyText || '');
      const looksLikeDashboard = /channel dashboard/i.test(body);
      const samSummary = studioState.hasSamHost
        ? `samHost=${JSON.stringify(studioState.samRect)}`
        : 'samHost=missing';
      const creatorChatSummary = studioState.hasCreatorChatHost
        ? `creatorChatHost=${JSON.stringify(studioState.creatorChatRect)}`
        : 'creatorChatHost=missing';
      const helpSummary = studioState.hasHelpHost
        ? `helpHost=${JSON.stringify(studioState.helpRect)}`
        : 'helpHost=missing';
      throw new Error(
        looksLikeDashboard
          ? `AskStudio Ask AI surface did not appear. Studio dashboard loaded, but no Ask AI input became available. ${creatorChatSummary}; ${samSummary}; ${helpSummary}; rootError=${error.message}`
          : `AskStudio Ask AI surface did not appear after navigation. ${creatorChatSummary}; ${samSummary}; ${helpSummary}; rootError=${error.message}`
      );
    });
  }

  private async hasAskAiSurface(): Promise<boolean> {
    if (!this.page) return false;
    const selectors = [
      'text=/How can I help you\\?/i',
      'text=/More suggestions/i',
      'div[contenteditable="true"][aria-label*="Ask something" i]',
      'div[contenteditable="true"][aria-label*="Ask" i]',
      '[placeholder*="Ask something" i]',
      '[placeholder*="Ask" i]',
      '#ask-ai-input',
      'ytcp-ask-ai-response .content-body',
      '[data-testid="ask-ai-response"]'
    ];

    for (const selector of selectors) {
      const visible = await this.page.locator(selector).first().isVisible().catch(() => false);
      if (visible) {
        return true;
      }
    }

    return false;
  }

  private async isLoginWall(): Promise<boolean> {
    if (!this.page) return false;
    const currentUrl = this.page.url();
    if (/accounts\.google\.com|signin|ServiceLogin/i.test(currentUrl)) return true;

    try {
      const bodyText = await this.page.evaluate(() => document.body?.innerText?.slice(0, 3000) || '');
      return /continue to youtube|email or phone|登录|邮箱|password|忘记/i.test(bodyText);
    } catch {
      return false;
    }
  }

  private async handleStudioInterstitials(): Promise<void> {
    if (!this.page) return;
    const skipLink = this.page.locator('text=/SKIP TO YOUTUBE STUDIO/i').first();
    if (await skipLink.isVisible().catch(() => false)) {
      SysLogService.info('[AskStudio] Bypassing "Improve your experience" interstitial...');
      await skipLink.click({ timeout: 5000 }).catch(() => {});
      await this.page.waitForTimeout(2000);
    }

    const nextButton = this.page.locator('button:has-text("Next"), button:has-text("CONTINUE")').first();
    if (await nextButton.isVisible().catch(() => false)) {
      const text = await nextButton.innerText().catch(() => '');
      if (/next|continue/i.test(text)) {
        SysLogService.info(`[AskStudio] Bypassing Studio welcome/interstitial: ${text}`);
        await nextButton.click({ timeout: 5000 }).catch(() => {});
        await this.page.waitForTimeout(1500);
      }
    }
  }

  private buildFallbackPlan(prompt: string): string {
    const now = new Date();
    const payload = {
      title: 'Wait! The checkout machine answered instantly',
      description: 'Safe fallback plan generated because Ask Studio UI was unavailable.',
      pinnedComment: 'Wait! Did the ending loop catch you?',
      scheduledDate: null,
      scheduledTime: null,
      preferredPlatform: 'geminigen',
      videoPrompt: [
        'CCTV footage of a generic adult shopper rudely tapping an unbranded self-checkout machine.',
        'At 0.0s the adult shopper taps the screen too hard.',
        'At 1.2s the machine screen flashes red with a harmless warning beep.',
        'Between 4.5s and 7.5s the machine sprays harmless foam onto the shopper jacket as slapstick instant karma.',
        'Photorealistic grainy low-fi vertical recording.',
        'No text, no logos, no brands, no injuries.',
        'Final frame matches the opening frame for a seamless loop.'
      ].join(' '),
      viralProtocol: {
        hookWindowSeconds: 0.8,
        patternInterruptSecond: 1.2,
        maxShotDurationSeconds: 2.5,
        payoffStartSecond: 4.5,
        payoffEndSecond: 7.5,
        totalDurationSeconds: 8.9,
        loopClosure: true,
        requiredAesthetic: 'CCTV footage',
        conflictType: 'Human vs Smart Device'
      },
      viralData: `AskStudio fallback @ ${now.toISOString()}`
    };
    return JSON.stringify(payload);
  }
}
