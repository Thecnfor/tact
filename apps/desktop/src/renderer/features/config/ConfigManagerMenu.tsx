import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@tact/design-system';
import { ChevronDown } from 'lucide-react';

export type ConfigManagerAction = 'import' | 'export' | 'clear' | 'templates';

interface ConfigManagerMenuProps {
  disabled?: boolean;
  onAction: (action: ConfigManagerAction) => void;
}

/** 「配置管理」菜单：导入/导出/清空与恢复模板入口，与参考产品一致。 */
export function ConfigManagerMenu({ disabled = false, onAction }: ConfigManagerMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" disabled={disabled}>
          配置管理
          <ChevronDown className="size-3.5" strokeWidth={1.8} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => onAction('import')}>导入配置</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction('export')}>导出配置</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction('clear')} destructive>
          清空配置
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction('templates')}>配置模版</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
