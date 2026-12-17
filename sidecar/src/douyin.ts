/**
 * The one target-specific configuration module.
 *
 * Every URL, selector, key and timing constant of the Douyin feed engine lives
 * here so the execution code (`workflow.ts`, `dom.ts`, `interceptor.ts`,
 * `browser.ts`) stays readable and greppable. Nothing below is a "plan": the
 * engine is Douyin-specific by design, and this file is its only data.
 *
 * Selector policy: semantic attributes first (`data-e2e`, `aria-label`,
 * `title`, icon class), and no positional paths (`nth-child`, index chains).
 */

export const DOUYIN_ORIGIN = "https://www.douyin.com";
export const DOUYIN_HOME = "https://www.douyin.com/?recommend=1";

/** The three XHR endpoints the engine depends on. */
export const NETWORK = {
  /** Feed page payload: `aweme_list[]` carries per-video metadata. */
  feed: "/aweme/v1/web/tab/feed/",
  /** Comment page payload: `comments[]` carries `create_time` (unix seconds). */
  comments: "/aweme/v1/web/comment/list/",
  /** Publish payload: `status_code === 0` is the ONLY success signal. */
  publish: "/aweme/v1/web/comment/publish",
} as const;

export const SELECTORS = {
  /** Currently playing video; carries `data-e2e-vid`. */
  activeVideo: ['[data-e2e="feed-active-video"]'],
  /** Comment panel side card; `clientWidth > 0` means it is open. */
  commentPanel: "#videoSideCard",
  /** The `x` key toggles the comment panel; this button is the fallback. */
  commentIcon: ['[data-e2e="feed-comment-icon"]'],
  /** The click target that focuses the comment composer. */
  commentInput: [".comment-input-inner-container"],
  /**
   * The editable itself. Clicking the container is not enough: its centre can
   * land on a toolbar button, so focus is verified and, if needed, moved here.
   */
  commentEditor: [
    ".comment-input-inner-container [contenteditable=\"true\"]",
    ".comment-input-inner-container textarea",
    ".public-DraftEditor-content",
    ".comment-input-inner-container [data-e2e=\"comment-input\"]",
  ],
  /** Human-verification overlay (`.second-verify-panel`). */
  verifyPanel: [".second-verify-panel"],
  /**
   * The full-page captcha interstitial Douyin serves before the feed when it
   * distrusts the client. It is an iframe from the verification centre, so the
   * engine hands the window to the human instead of spinning.
   */
  captchaFrame: ['iframe[src*="verifycenter"]', 'iframe[src*="rmc.bytedance.com"]'],
  /** Login overlay: present while the user is signing in. */
  loginPanel: "#login-panel-new",

  /** Author name, scoped to the active video. */
  author: [
    '[data-e2e="video-author"]',
    '[data-e2e="feed-video-author"]',
    '[data-e2e="feed-video-nickname"]',
    '[data-e2e="video-desc"] [data-e2e="video-author"]',
    ".author-name",
  ],
  /** Video description, scoped to the active video. */
  desc: ['[data-e2e="feed-video-desc"]', '[data-e2e="video-desc"]', '[data-e2e="video-desc-text"]'],
  /** Topic tags, scoped to the active video. */
  tags: ['[data-e2e="feed-video-tag"] a', '[data-e2e="video-tag"]', 'a[href*="/search/"]'],

  /**
   * Image-upload trigger inside the composer. Ordered most-semantic first; the
   * icon-class entries are the downgrade path when Douyin renames the button.
   * Never `span:nth-child(2)`.
   */
  imageTrigger: [
    '[data-e2e="comment-image-btn"]',
    '.commentInput-right-ct [aria-label*="图片"]',
    '.commentInput-right-ct [title*="图片"]',
    '.commentInput-right-ct [aria-label*="image" i]',
    '.commentInput-right-ct svg[data-icon*="image"]',
    '.commentInput-right-ct [class*="image"]',
    '[class*="commentInput"] [class*="image"]',
  ],
  /** A real file input, preferred over driving the picker. */
  imageInput: ['.commentInput-right-ct input[type="file"]', 'input[type="file"]'],
} as const;

/** Every timing from the reference specification, in milliseconds. */
export const TIMING = {
  loginPanelAppearMs: 6_000,
  loginPanelGoneMs: 180_000,
  loginPollMs: 500,

  firstVideoMs: 15_000,
  activeVideoMs: 5_000,
  nextVideoMs: 5_000,

  commentListMs: 10_000,
  openPanelSettleMs: 1_000,

  browseMinMs: 2_000,
  browseMaxMs: 4_000,

  inputWaitMs: 5_000,
  afterInputClickMs: 1_000,

  typeMinMs: 100,
  typeMaxMs: 300,
  typePauseChance: 0.1,
  typePauseMinMs: 300,
  typePauseMaxMs: 800,

  afterTypeMinMs: 1_000,
  afterTypeMaxMs: 3_000,

  uploadChooserMs: 5_000,
  uploadPreviewMs: 2_000,

  beforeSubmitMinMs: 500,
  beforeSubmitMaxMs: 1_000,

  publishMs: 5_000,
  verifyMs: 60_000,
  verifyPollMs: 500,

  afterCommentMinMs: 1_000,
  afterCommentMaxMs: 3_000,
  afterCloseMinMs: 1_000,
  afterCloseMaxMs: 2_000,

  roundEndMinMs: 500,
  roundEndMaxMs: 3_000,
  fastSkipMinMs: 500,
  fastSkipMaxMs: 1_500,
} as const;

/** `data-e2e-vid` — the attribute that identifies the active video. */
export const VIDEO_ID_ATTR = "data-e2e-vid";
