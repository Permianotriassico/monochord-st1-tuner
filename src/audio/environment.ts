/**
 * Microphone environment diagnostics for mobile browsers.
 *
 * The single-file build is often opened from a phone's file manager, a
 * `content://` URI or an in-app WebView (WeChat, QQ, …). Those contexts are
 * not allowed to prompt for microphone access, and the browser reports a
 * generic `NotAllowedError` without ever showing a permission dialog. The
 * helpers here detect that up front and turn every failure into actionable,
 * platform-specific guidance for iOS Safari / Android Chrome.
 */

export type MicIssue =
  | 'local-file'
  | 'in-app-browser'
  | 'insecure-context'
  | 'unsupported-api'
  | null;

export interface MicEnvironment {
  protocol: string;
  secureContext: boolean;
  hasUserMediaApi: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isStandalone: boolean;
  isLocalFile: boolean;
  inAppName: string | null;
  browserName: string;
  issue: MicIssue;
}

/** In-app WebViews / embedded browsers that do not expose a microphone prompt. */
const IN_APP_PATTERNS: Array<[RegExp, string]> = [
  [/MicroMessenger/i, '微信'],
  [/\bQQ\//i, 'QQ'],
  [/Weibo/i, '微博'],
  [/DingTalk/i, '钉钉'],
  [/AlipayClient/i, '支付宝'],
  [/\bLine\//i, 'LINE'],
  [/FBAN|FBAV|FB_IAB|Messenger/i, 'Facebook / Messenger'],
  [/Instagram/i, 'Instagram'],
  [/Twitter/i, 'X / Twitter'],
  [/Snapchat/i, 'Snapchat'],
  [/BytedanceWebview|Aweme|TikTok|musical_ly|Bytedance/i, '抖音 / TikTok'],
  [/Telegram/i, 'Telegram'],
  [/baiduboxapp/i, '百度'],
];

function detectInApp(userAgent: string): string | null {
  for (const [pattern, name] of IN_APP_PATTERNS) {
    if (pattern.test(userAgent)) return name;
  }
  return null;
}

function detectBrowser(userAgent: string, isIOS: boolean, isAndroid: boolean): string {
  if (/EdgiOS|EdgA\//i.test(userAgent)) return 'Edge';
  if (/FxiOS|Firefox\//i.test(userAgent)) return 'Firefox';
  if (/CriOS/i.test(userAgent)) return 'Chrome';
  if (/SamsungBrowser/i.test(userAgent)) return '三星浏览器';
  if (/OPR\//i.test(userAgent)) return 'Opera';
  if (isIOS && /Safari\//i.test(userAgent)) return 'Safari';
  if (/Chrome\//i.test(userAgent)) return 'Chrome';
  if (isAndroid) return '浏览器';
  if (/Safari\//i.test(userAgent)) return 'Safari';
  return '浏览器';
}

/** Inspect the current page and browser without touching any permission API. */
export function detectMicEnvironment(): MicEnvironment {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      protocol: '',
      secureContext: false,
      hasUserMediaApi: false,
      isIOS: false,
      isAndroid: false,
      isStandalone: false,
      isLocalFile: false,
      inAppName: null,
      browserName: '浏览器',
      issue: 'unsupported-api',
    };
  }

  const userAgent = navigator.userAgent || '';
  const protocol = typeof location !== 'undefined' ? location.protocol : '';
  const touchPoints = typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;
  const isIOS =
    /iP(hone|ad|od)/i.test(userAgent) ||
    (/Macintosh/i.test(userAgent) && touchPoints > 1);
  const isAndroid = /Android/i.test(userAgent);
  const inAppName = detectInApp(userAgent);
  const browserName = detectBrowser(userAgent, isIOS, isAndroid);
  const isStandalone =
    (typeof navigator !== 'undefined' &&
      (navigator as Navigator & { standalone?: boolean }).standalone === true) ||
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches);
  const secureContext = typeof window.isSecureContext === 'boolean' ? window.isSecureContext : false;
  const hasUserMediaApi = Boolean(
    navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function',
  );
  const isLocalFile = protocol === 'file:' || protocol === 'content:' || protocol === 'blob:';

  let issue: MicIssue = null;
  if (isLocalFile) issue = 'local-file';
  else if (inAppName) issue = 'in-app-browser';
  else if (!secureContext) issue = 'insecure-context';
  else if (!hasUserMediaApi) issue = 'unsupported-api';

  return {
    protocol,
    secureContext,
    hasUserMediaApi,
    isIOS,
    isAndroid,
    isStandalone,
    isLocalFile,
    inAppName,
    browserName,
    issue,
  };
}

/** Short, one-glance advisory shown in the input module before pressing start. */
export function micIssueHeadline(env: MicEnvironment): string {
  switch (env.issue) {
    case 'local-file':
      return '本地文件页面无法弹出麦克风授权。请改用 HTTPS 在线版打开；当前仍可使用内置测试信号源。';
    case 'in-app-browser':
      return `${env.inAppName ?? '当前 App'} 内置浏览器无法弹出麦克风授权。请点右上角 ··· 选择“在浏览器中打开”，或复制链接到 Safari / Chrome。`;
    case 'insecure-context':
      return '当前不是 HTTPS 安全连接，浏览器不会弹出麦克风授权。请改用 https:// 开头的网址打开。';
    case 'unsupported-api':
      return '当前浏览器不支持网页麦克风采集。请使用最新版 Safari / Chrome，并避免在微信 / QQ 等内置浏览器中打开。';
    default:
      return '';
  }
}

/** Detailed message used when starting the tuner fails because of the environment. */
export function micEnvironmentMessage(env: MicEnvironment): string {
  switch (env.issue) {
    case 'local-file':
      return '当前页面是从本地文件打开的（file:// 或聊天 App 里的本地文件），手机浏览器不会为本地文件弹出麦克风授权，所以并不是你拒绝了权限。请改用 HTTPS 网址打开在线版（例如 GitHub Pages），或先使用“内置测试信号源”。';
    case 'in-app-browser':
      return `当前处于${env.inAppName ?? ' App '}内置浏览器，它不会弹出麦克风授权，所以浏览器里看不到申请记录。请点击右上角“···”选择“在浏览器中打开”（iPhone 用 Safari，Android 用 Chrome），再点击“开始调音”。`;
    case 'insecure-context':
      return `当前页面不是 HTTPS 安全连接（${env.protocol || 'http:'}//…），浏览器不会弹出麦克风授权。请改用 https:// 开头的网址（GitHub Pages 默认为 HTTPS），或先使用“内置测试信号源”。`;
    case 'unsupported-api':
      return '当前浏览器不支持网页麦克风采集（getUserMedia）。请升级到最新版 Safari / Chrome；若是在微信 / QQ 等 App 内打开，请改用系统浏览器。';
    default:
      return '当前环境无法使用麦克风采集。请改用 HTTPS 在 Safari / Chrome 中打开，或使用“内置测试信号源”。';
  }
}

async function queryMicPermission(): Promise<PermissionState | null> {
  try {
    const permissions = typeof navigator !== 'undefined' ? navigator.permissions : undefined;
    if (!permissions || typeof permissions.query !== 'function') return null;
    const status = await permissions.query({ name: 'microphone' as PermissionName });
    return status.state;
  } catch {
    return null;
  }
}

function errorName(error: unknown): string {
  if (error && typeof error === 'object' && 'name' in error) {
    return String((error as { name?: unknown }).name ?? '');
  }
  return '';
}

function permissionDeniedMessage(env: MicEnvironment, permissionState: PermissionState | null): string {
  const prefix =
    permissionState === 'denied'
      ? '麦克风权限已被系统或浏览器禁止。'
      : '没有弹出麦克风授权框（或授权被取消）。';
  if (env.isIOS) {
    return `${prefix}请依次检查：① iPhone“设置 → Safari 浏览器 → 麦克风”设为“询问”或“允许”；② 若用 Chrome / Edge，在“设置 → ${env.browserName} → 麦克风”中开启；③ 回到页面刷新后重新点击“开始调音”，首次会弹出“允许使用麦克风”。若仍无弹窗，请确认是用 Safari / Chrome 打开 https:// 网址，而不是微信 / QQ 内置浏览器；也可先用“内置测试信号源”。`;
  }
  if (env.isAndroid) {
    return `${prefix}请依次检查：① 点击地址栏左侧的锁形 / 设置图标 → 权限 → 麦克风 → 允许；② 手机“设置 → 应用 → ${env.browserName === '浏览器' ? '浏览器' : env.browserName} → 权限 → 麦克风”设为允许；③ 关闭其他占用麦克风的应用后刷新页面，再点“开始调音”。若在微信 / QQ 中打开，请改用 Chrome；也可先用“内置测试信号源”。`;
  }
  return `${prefix}请点击地址栏左侧的站点信息图标 → 麦克风 → 允许，然后刷新页面重试；或先使用“内置测试信号源”。`;
}

/**
 * Turn a getUserMedia rejection into a Chinese, platform-aware explanation.
 * Always prefers environment guidance when the page itself cannot prompt.
 */
export async function describeMicFailure(
  error: unknown,
  env: MicEnvironment = detectMicEnvironment(),
): Promise<string> {
  if (env.issue) return micEnvironmentMessage(env);

  const name = errorName(error);
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError': {
      const permissionState = await queryMicPermission();
      return permissionDeniedMessage(env, permissionState);
    }
    case 'SecurityError':
      return '浏览器以安全原因阻止了麦克风访问（SecurityError）。请确认地址是 https://，并在 Safari / Chrome 中打开，而不是 App 内置浏览器。';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return '未找到可用的音频输入设备。请确认手机麦克风未被占用，或连接外置麦克风 / 音频接口后重试。';
    case 'NotReadableError':
    case 'TrackStartError':
      return '麦克风无法读取，可能正被通话、录音或其他应用占用。请关闭占用麦克风的应用后重试。';
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return '所选输入设备不可用。请切换到“系统默认输入”后重试。';
    case 'AbortError':
      return '麦克风启动被系统中断，请重新点击“开始调音”。';
    default:
      break;
  }
  if (error instanceof Error && error.message) return error.message;
  return '麦克风启动失败。请刷新页面后重试，或改用“内置测试信号源”。';
}
