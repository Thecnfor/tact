import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  notify,
  Textarea,
} from '@tact/design-system';
import { Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { desktopBridge } from '../../lib/desktop';

interface TransferDialogProps {
  mode: 'export' | 'import';
  text: string;
  busy?: boolean;
  onClose: () => void;
  onImport: (text: string) => void;
}

/**
 * 配置导入/导出。复制走 Electron 主进程剪贴板（浏览器剪贴板权限被默认拒绝）；
 * 浏览器预览环境退化为 `navigator.clipboard`。
 */
export function TransferDialog({ mode, text, busy = false, onClose, onImport }: TransferDialogProps) {
  const [value, setValue] = useState(text);

  useEffect(() => {
    setValue(text);
  }, [text]);

  async function copy() {
    const bridge = desktopBridge();
    try {
      if (bridge?.copyText) {
        const ok = await bridge.copyText(value);
        if (!ok) throw new Error('剪贴板不可用');
      } else {
        await navigator.clipboard.writeText(value);
      }
      notify('已复制到剪贴板', { tone: 'ok' });
    } catch {
      notify('复制失败', { description: '请手动选中文本复制', tone: 'danger' });
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent width="max-w-2xl" ariaLabel={mode === 'export' ? '导出配置' : '导入配置'}>
        <div className="flex flex-col gap-3 p-5">
          <div className="flex flex-col gap-1">
            <DialogTitle>{mode === 'export' ? '导出配置' : '导入配置'}</DialogTitle>
            <DialogDescription>
              {mode === 'export'
                ? '复制下面的 JSON 保存到文件。'
                : '粘贴此前导出的 JSON，导入会覆盖当前配置。'}
            </DialogDescription>
          </div>

          <Textarea
            aria-label={mode === 'export' ? '导出的配置 JSON' : '待导入的配置 JSON'}
            value={value}
            readOnly={mode === 'export'}
            spellCheck={false}
            className="h-[320px] resize-none font-mono-code text-dense"
            onChange={(event) => setValue(event.target.value)}
          />

          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="ghost">关闭</Button>
            </DialogClose>
            {mode === 'export' ? (
              <Button variant="primary" onClick={() => void copy()}>
                <Copy className="size-4" strokeWidth={1.8} />
                复制
              </Button>
            ) : (
              <Button
                variant="primary"
                loading={busy}
                disabled={value.trim().length === 0}
                onClick={() => onImport(value)}
              >
                导入
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
