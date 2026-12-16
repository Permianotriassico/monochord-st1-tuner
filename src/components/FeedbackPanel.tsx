import { memo } from 'react';
import { BellIcon, SunIcon } from './Icons';
import { ModuleHeader } from './ModuleHeader';
import { Toggle } from './Toggle';

interface FeedbackPanelProps {
  lockChimeEnabled: boolean;
  onLockChimeChange: (next: boolean) => void;
  wakeSupported: boolean;
  wakeActive: boolean;
  wakeFailed: boolean;
  tuningActive: boolean;
}

export const FeedbackPanel = memo(function FeedbackPanel({
  lockChimeEnabled,
  onLockChimeChange,
  wakeSupported,
  wakeActive,
  wakeFailed,
  tuningActive,
}: FeedbackPanelProps) {
  let wakeSubtitle: string;
  let wakeBadge: string;
  if (wakeActive) {
    wakeSubtitle = '已开启 · 切后台自动释放，回前台自动重新获取';
    wakeBadge = 'ON';
  } else if (!wakeSupported) {
    wakeSubtitle = '当前浏览器不支持 Wake Lock';
    wakeBadge = 'N/A';
  } else if (wakeFailed && tuningActive) {
    wakeSubtitle = '浏览器未授予屏幕常亮权限';
    wakeBadge = 'N/A';
  } else if (tuningActive) {
    wakeSubtitle = '正在请求屏幕常亮…';
    wakeBadge = 'AUTO';
  } else {
    wakeSubtitle = '开启调音时自动启用';
    wakeBadge = 'AUTO';
  }

  return (
    <section className="module feedback-module" aria-label="反馈与屏幕常亮">
      <ModuleHeader index="03" title="反馈与常亮" en="FEEDBACK / WAKE" />

      <div className="feedback-list">
        <div className="feedback-row">
          <span className="fb-icon" data-on={lockChimeEnabled ? 'true' : 'false'} aria-hidden="true">
            <BellIcon width={17} height={17} />
          </span>
          <div className="fb-copy">
            <span className="fb-title">锁定提示音</span>
            <span className="fb-sub">±3¢ 稳定 0.6s 后轻响 · 默认静音</span>
          </div>
          <Toggle checked={lockChimeEnabled} onChange={onLockChimeChange} label="锁定提示音" />
        </div>

        <div className="feedback-row">
          <span className="fb-icon" data-on={wakeActive ? 'true' : 'false'} aria-hidden="true">
            <SunIcon width={17} height={17} />
          </span>
          <div className="fb-copy">
            <span className="fb-title">屏幕常亮</span>
            <span className="fb-sub">{wakeSubtitle}</span>
          </div>
          <span className="fb-badge" data-on={wakeActive ? 'true' : 'false'}>
            {wakeBadge}
          </span>
        </div>
      </div>
    </section>
  );
});
