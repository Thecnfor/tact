import { Minus, Square, X } from 'lucide-react';
import type React from 'react';
import { desktopBridge } from '../lib/desktop';

/**
 * Windows / Linux 的自绘窗口按钮。
 *
 * 48px 高的标题栏里每格 44px 宽，整格悬停变色；macOS 保留原生红绿灯，不渲染这组按钮。
 */
export const WindowControls: React.FC<{ className?: string }> = ({ className = '' }) => {
  const bridge = desktopBridge();
  if (!bridge || bridge.platform === 'darwin') return null;

  const buttonBase =
    'inline-flex w-11 items-center justify-center text-[var(--text-secondary)] transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)] focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-[var(--focus-ring)]';

  return (
    <div data-window-control className={`flex h-12 items-stretch [-webkit-app-region:no-drag] ${className}`}>
      <button
        type="button"
        aria-label="最小化"
        title="最小化"
        onClick={() => bridge.minimize()}
        className={buttonBase}
      >
        <Minus className="size-3.5" strokeWidth={1.4} />
      </button>
      <button
        type="button"
        aria-label="最大化"
        title="最大化"
        onClick={() => bridge.maximize()}
        className={buttonBase}
      >
        <Square className="size-3" strokeWidth={1.4} />
      </button>
      <button
        type="button"
        aria-label="关闭窗口"
        title="关闭"
        onClick={() => bridge.close()}
        className="inline-flex w-11 items-center justify-center text-[var(--text-secondary)] transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] hover:bg-[var(--danger-solid)] hover:text-[var(--destructive-foreground)] focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
      >
        <X className="size-4" strokeWidth={1.3} />
      </button>
    </div>
  );
};
