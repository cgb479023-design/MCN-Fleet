// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MatrixUploader } from '../../server/matrix/MatrixUploader';

function createUploader() {
  const uploader = new MatrixUploader('KAREN_AI') as any;
  uploader.scrollUploadDialogForAdvancedMetadata = vi.fn(async () => undefined);
  uploader.checkAccountVerification = vi.fn(async () => undefined);
  uploader.captureUploadDebug = vi.fn(async () => undefined);
  uploader.page = {
    evaluate: vi.fn(async (fn: (arg?: unknown) => unknown, arg?: unknown) => fn(arg)),
    waitForTimeout: vi.fn(async () => undefined)
  };
  return uploader;
}

function createLocatorStub(options: {
  count?: number;
  click?: () => Promise<void> | void;
  innerText?: (() => Promise<string> | string) | string;
} = {}) {
  return {
    first() {
      return this;
    },
    filter() {
      return this;
    },
    count: vi.fn(async () => options.count ?? 0),
    click: vi.fn(async () => {
      await options.click?.();
    }),
    innerText: vi.fn(async () => {
      if (typeof options.innerText === 'function') {
        return await options.innerText();
      }
      return options.innerText ?? '';
    })
  };
}

describe('MatrixUploader metadata helpers', () => {
  beforeEach(() => {
    Object.assign(globalThis, {
      InputEvent: window.InputEvent,
      MouseEvent: window.MouseEvent,
      KeyboardEvent: window.KeyboardEvent,
      Event: window.Event
    });
    Object.defineProperty(HTMLElement.prototype, 'innerText', {
      configurable: true,
      get() {
        return this.textContent || '';
      },
      set(value: string) {
        this.textContent = value;
      }
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
      width: 320,
      height: 32,
      top: 0,
      left: 0,
      right: 320,
      bottom: 32,
      x: 0,
      y: 0,
      toJSON: () => ({})
    }) as DOMRect);
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('applies tags through role textbox metadata widgets', async () => {
    document.body.innerHTML = `
      <ytcp-form-input-container>
        <div>Tags</div>
        <div>Enter a comma after each tag</div>
        <div id="tags-box" role="textbox" aria-label="Tags"></div>
      </ytcp-form-input-container>
    `;

    const uploader = createUploader();
    const applied = await uploader.applyTags(['Karen vs AI', 'instant karma']);

    expect(applied).toBe(true);
    expect(document.getElementById('tags-box')?.textContent).toBe('Karen vs AI, instant karma');
  });

  it('reveals the tags editor after clicking the tags container', async () => {
    document.body.innerHTML = `
      <ytcp-form-input-container id="tags-container">
        <div>Tags</div>
        <div>Enter a comma after each tag</div>
        <div id="host">
          <div id="hidden-tags-box" role="textbox" aria-label="Tags" style="display:none"></div>
        </div>
      </ytcp-form-input-container>
    `;

    const tagsContainer = document.getElementById('tags-container') as HTMLElement;
    const hiddenEditor = document.getElementById('hidden-tags-box') as HTMLElement;
    tagsContainer.addEventListener('click', () => {
      hiddenEditor.style.display = 'block';
    });

    const uploader = createUploader();
    const applied = await uploader.applyTags(['cctv footage', 'self checkout']);

    expect(applied).toBe(true);
    expect(hiddenEditor.textContent).toBe('cctv footage, self checkout');
  });

  it('accepts tags already materialized in the tags container even when the input value is empty', async () => {
    document.body.innerHTML = `
      <ytcp-form-input-container>
        <div>Tags</div>
        <div>Tags can be useful if content in your video is commonly misspelled.</div>
        <input id="text-input" aria-label="Tags" value="" />
        <div id="chips">Karen vs AI instant karma cctv footage AI fails funny shorts justice self checkout</div>
        <div>Enter a comma after each tag 289/500</div>
      </ytcp-form-input-container>
    `;

    const uploader = createUploader();
    uploader.applyTagsViaKeyboard = vi.fn(async () => false);

    const applied = await uploader.applyTags([
      'Karen vs AI',
      'instant karma',
      'cctv footage',
      'AI fails',
      'funny shorts',
      'justice',
      'self checkout'
    ]);

    expect(applied).toBe(true);
  });

  it('accepts the new AI use disclosure section as altered-content YES', async () => {
    document.body.innerHTML = `
      <div id="ai-use-heading">AI use</div>
      <div id="ai-use-question">Was AI used to generate or edit your content in any of the following ways?</div>
      <div id="ai-use-choices">
        <div class="choice"><ytcp-radio-button id="yes-option">Yes</ytcp-radio-button></div>
        <div class="choice"><ytcp-radio-button>No</ytcp-radio-button></div>
      </div>
    `;

    const yesOption = document.getElementById('yes-option') as HTMLElement;
    yesOption.addEventListener('click', () => {
      yesOption.setAttribute('data-clicked', 'true');
    });

    const uploader = createUploader();
    const result = await uploader.applyAlteredContentYes();

    expect(result).toBe('clicked');
    expect(yesOption.getAttribute('data-clicked')).toBe('true');
  });

  it('advances the Google account chooser before failing studio authorization', async () => {
    const state = {
      url: 'https://accounts.google.com/v3/signin/accountchooser',
      body: 'Choose an account Mark Bobl bat08738@gmail.com Signed out'
    };
    const advance = vi.fn(async () => {
      state.url = 'https://studio.youtube.com/channel/UC123456789/videos/upload?d=ud';
      state.body = 'Channel dashboard';
    });

    const chooserLocator = createLocatorStub({ count: 1, click: advance });
    const emptyLocator = createLocatorStub();
    const page = {
      url: vi.fn(() => state.url),
      locator: vi.fn((selector: string) => {
        if (selector === 'body') {
          return createLocatorStub({ innerText: async () => state.body });
        }
        if (selector === '[data-identifier="bat08738@gmail.com"]' || selector === '[role="button"], [role="link"]') {
          return chooserLocator;
        }
        return emptyLocator;
      }),
      getByText: vi.fn((pattern: RegExp) => pattern.test(state.body) ? chooserLocator : emptyLocator),
      waitForTimeout: vi.fn(async () => undefined),
      keyboard: {
        press: vi.fn(async () => undefined)
      }
    };

    const uploader = new MatrixUploader('KAREN_AI') as any;
    uploader.page = page;
    uploader.captureUploadDebug = vi.fn(async () => undefined);
    uploader.dismissUnsupportedBrowserInterstitial = vi.fn(async () => undefined);

    await expect(uploader.assertStudioAuthorized('studio home')).resolves.toBeUndefined();
    expect(advance).toHaveBeenCalled();
    expect(uploader.captureUploadDebug).toHaveBeenCalledWith('account-chooser-studio-home');
  });

  it('waits for manual completion on Google password challenge pages', async () => {
    const page = {
      url: vi.fn(() => 'https://accounts.google.com/v3/signin/challenge/pwd'),
      locator: vi.fn((selector: string) => {
        if (selector === 'body') {
          return createLocatorStub({
            innerText: async () => 'Welcome bat08738@gmail.com Enter your password Show password Next Try another way'
          });
        }
        return createLocatorStub();
      }),
      waitForTimeout: vi.fn(async () => undefined)
    };

    const uploader = new MatrixUploader('KAREN_AI') as any;
    uploader.page = page;
    uploader.captureUploadDebug = vi.fn(async () => undefined);
    uploader.tryAdvanceAccountChooser = vi.fn(async () => false);
    uploader.isHeadlessMode = vi.fn(() => false);
    uploader.waitForManualAccountVerification = vi.fn(async () => undefined);

    await expect(uploader.checkAccountVerification()).resolves.toBeUndefined();
    expect(uploader.captureUploadDebug).toHaveBeenCalledWith('google-auth-challenge');
    expect(uploader.waitForManualAccountVerification).toHaveBeenCalled();
  });
});
