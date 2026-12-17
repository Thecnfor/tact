import type { TemplateSummary } from '@tact/contracts';
import { Alert, Button, IconButton } from '@tact/design-system';
import { Smile, X } from 'lucide-react';

interface TemplateQuickStartProps {
  templates: TemplateSummary[];
  disabled?: boolean;
  onPick: (template: TemplateSummary) => void;
  onDismiss: () => void;
}

/** 首次进入配置页的模板快速体验提示；关闭后写入本地持久化标记。 */
export function TemplateQuickStart({
  templates,
  disabled = false,
  onPick,
  onDismiss,
}: TemplateQuickStartProps) {
  return (
    <Alert
      tone="warn"
      icon={<Smile className="size-4" strokeWidth={1.8} />}
      title="快速体验“自动评论引流”功能"
      action={
        <IconButton label="关闭模板提示" onClick={onDismiss}>
          <X className="size-3.5" strokeWidth={1.8} />
        </IconButton>
      }
    >
      <p className="text-dense text-[var(--text-tertiary)]">
        以下是我们使用AI生成的一些简易模版，方便您快速体验功能，而非各个行业的最佳实践，请您根据实际需求自行调整规则。
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {templates.map((template) => (
          <Button
            key={template.id}
            variant="subtle"
            size="sm"
            disabled={disabled}
            title={template.description}
            onClick={() => onPick(template)}
          >
            {template.name}
          </Button>
        ))}
      </div>
    </Alert>
  );
}
