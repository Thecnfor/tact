import type { Attachment, AttachmentKind, RuleGroupNode } from '@tact/contracts';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  EmptyState,
  Field,
  IconButton,
  Label,
  notify,
} from '@tact/design-system';
import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { desktopBridge } from '../lib/desktop';
import { errorMessage } from '../lib/utils';
import { RadioGroup } from './RadioGroup';

const IMAGE_TYPE_OPTIONS: ReadonlyArray<{ value: AttachmentKind; label: string }> = [
  { value: 'folder', label: '文件夹' },
  { value: 'file', label: '单文件' },
];

export interface CommentContentValue {
  fixtures: string[];
  attachment: Attachment | null;
}

interface CommentContentModalProps {
  open: boolean;
  group: RuleGroupNode | null;
  disabled?: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (value: CommentContentValue) => void;
}

export function CommentContentModal({
  open,
  group,
  disabled = false,
  onOpenChange,
  onConfirm,
}: CommentContentModalProps) {
  const [texts, setTexts] = useState<string[]>([]);
  const [imageType, setImageType] = useState<AttachmentKind>('folder');
  const [imagePath, setImagePath] = useState('');

  useEffect(() => {
    if (!open || !group) return;
    setTexts([...group.fixtures]);
    setImageType(group.attachment?.kind ?? 'folder');
    setImagePath(group.attachment?.path ?? '');
  }, [open, group]);

  const addText = () => setTexts((current) => [...current, '']);
  const removeText = (index: number) => setTexts((current) => current.filter((_, i) => i !== index));
  const updateText = (index: number, value: string) =>
    setTexts((current) => current.map((item, i) => (i === index ? value : item)));

  async function pickImage() {
    const bridge = desktopBridge();
    if (!bridge?.pickPath) {
      notify('当前环境不支持系统文件选择器', { tone: 'danger' });
      return;
    }
    try {
      const selected = await bridge.pickPath(imageType);
      if (selected) setImagePath(selected);
    } catch (err) {
      notify('选择图片路径失败', { description: errorMessage(err), tone: 'danger' });
    }
  }

  function handleConfirm() {
    const trimmed = imagePath.trim();
    const attachment: Attachment | null = trimmed
      ? {
          kind: imageType,
          path: trimmed,
          extensions: group?.attachment?.extensions ?? [],
        }
      : null;
    onConfirm({ fixtures: [...texts], attachment });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent width="max-w-[600px]" ariaLabel="配置评论内容">
        <div className="flex flex-col gap-5 p-5">
          <DialogTitle>配置评论内容</DialogTitle>

          <div className="flex flex-col gap-1.5">
            <Label>评论内容：</Label>

            <div className="flex flex-col gap-2">
              <div>
                <div className="text-dense font-medium text-[var(--text-primary)]">
                  <span className="mr-0.5 text-[var(--danger-ink)]">*</span>评论文案
                </div>
                <div className="text-meta text-[var(--text-tertiary)]">若配置多个文案则随机抽取一个评论</div>
              </div>

              {texts.length === 0 ? (
                <EmptyState
                  title="暂无评论文案"
                  className="rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--surface-inset)] py-6"
                  action={
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <Button variant="secondary" size="sm" disabled={disabled} onClick={addText}>
                        添加文案
                      </Button>
                      <Button variant="secondary" size="sm" disabled>
                        AI自动评论（敬请期待）
                      </Button>
                    </div>
                  }
                />
              ) : (
                <div className="flex flex-col gap-2">
                  {texts.map((text, index) => (
                    <div key={index} className="flex items-center gap-2">
                      <Field
                        value={text}
                        disabled={disabled}
                        placeholder="输入评论文案"
                        onChange={(event) => updateText(index, event.target.value)}
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        className="shrink-0 text-[var(--danger-ink)] hover:bg-[var(--danger-tint)] hover:text-[var(--danger-ink)]"
                        onClick={() => removeText(index)}
                      >
                        删除
                      </Button>
                    </div>
                  ))}
                  <div>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={disabled}
                      className="text-[var(--info-ink)] hover:bg-[var(--info-tint)] hover:text-[var(--info-ink)]"
                      onClick={addText}
                    >
                      添加文案
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-col gap-2">
              <div>
                <div className="text-dense font-medium text-[var(--text-primary)]">评论图片（可选）</div>
                <div className="text-meta text-[var(--text-tertiary)]">
                  若选择文件夹则会从文件夹中随机抽取图片评论
                </div>
              </div>
              <RadioGroup
                name="comment-image-type"
                value={imageType}
                onChange={setImageType}
                options={IMAGE_TYPE_OPTIONS}
                disabled={disabled}
              />
              <div className="flex items-center gap-2">
                <Field
                  value={imagePath}
                  readOnly
                  disabled={disabled}
                  placeholder="点击右侧选择文件或文件夹，不选择则不评论图片"
                  title={imagePath || undefined}
                />
                {imagePath ? (
                  <IconButton label="清除评论图片" disabled={disabled} onClick={() => setImagePath('')}>
                    <X className="size-3.5" strokeWidth={1.8} />
                  </IconButton>
                ) : null}
                <Button variant="secondary" disabled={disabled} onClick={() => void pickImage()}>
                  选择
                </Button>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="ghost" disabled={disabled}>
                取消
              </Button>
            </DialogClose>
            <Button variant="primary" disabled={disabled} onClick={handleConfirm}>
              确定
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
