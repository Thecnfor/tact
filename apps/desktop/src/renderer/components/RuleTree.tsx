import type { RuleGroupNode } from '@tact/contracts';
import {
  Button,
  notify,
  Surface,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@tact/design-system';
import { ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cloneGroupTree, createGroup, insertChild, mapGroup, removeGroup } from '../lib/rule-tree';
import { leafIsConfigured } from '../lib/validation';
import { CommentContentModal, type CommentContentValue } from './CommentContentModal';
import { ConfirmDialog } from './ConfirmDialog';
import { type RuleGroupFormValue, RuleGroupModal } from './RuleGroupModal';

interface RuleTreeProps {
  accountId: string;
  groups: RuleGroupNode[];
  onChange: (next: RuleGroupNode[]) => void;
  disabled?: boolean;
}

type ModalState =
  { mode: 'add-root' } | { mode: 'add-child'; parentId: string } | { mode: 'edit'; node: RuleGroupNode };

type ConfirmState =
  | { kind: 'delete'; id: string; name: string; childCount: number }
  | { kind: 'add-child'; id: string; name: string };

interface FlatRow {
  node: RuleGroupNode;
  depth: number;
  parentId: string | null;
}

function flattenRows(
  nodes: RuleGroupNode[],
  depth: number,
  parentId: string | null,
  collapsed: Record<string, boolean>,
  out: FlatRow[],
): void {
  for (const node of nodes) {
    out.push({ node, depth, parentId });
    if (node.children.length > 0 && collapsed[node.id] !== true) {
      flattenRows(node.children, depth + 1, node.id, collapsed, out);
    }
  }
}

function applyForm(node: RuleGroupNode, value: RuleGroupFormValue): RuleGroupNode {
  if (value.kind === 'ai') {
    return { ...node, kind: 'ai', name: value.name, aiPrompt: value.aiPrompt };
  }
  return {
    ...node,
    kind: 'manual',
    name: value.name,
    relation: value.relation,
    matchers: value.matchers.map((matcher) => ({ ...matcher })),
  };
}

function carriesCommentConfig(node: RuleGroupNode): boolean {
  return node.fixtures.length > 0 || (node.attachment?.path.trim().length ?? 0) > 0;
}

export function RuleTree({ accountId, groups, onChange, disabled = false }: RuleTreeProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [modal, setModal] = useState<ModalState | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [commentTarget, setCommentTarget] = useState<RuleGroupNode | null>(null);

  const rows = useMemo(() => {
    const out: FlatRow[] = [];
    flattenRows(groups, 0, null, collapsed, out);
    return out;
  }, [groups, collapsed]);

  function openAddChild(node: RuleGroupNode) {
    if (carriesCommentConfig(node)) {
      setConfirm({ kind: 'add-child', id: node.id, name: node.name });
      return;
    }
    setModal({ mode: 'add-child', parentId: node.id });
  }

  function handleCopy(node: RuleGroupNode, parentId: string | null) {
    const cloned = cloneGroupTree(node, parentId);
    onChange(insertChild(groups, parentId, cloned));
    notify('规则组复制成功', { tone: 'ok' });
  }

  function handleDelete(id: string) {
    onChange(removeGroup(groups, id));
    notify('规则组删除成功', { tone: 'ok' });
  }

  function handleConfirm() {
    if (!confirm) return;
    if (confirm.kind === 'delete') {
      handleDelete(confirm.id);
      setConfirm(null);
      return;
    }
    const parentId = confirm.id;
    onChange(mapGroup(groups, parentId, (group) => ({ ...group, fixtures: [], attachment: null })));
    setCollapsed((current) => ({ ...current, [parentId]: false }));
    setConfirm(null);
    setModal({ mode: 'add-child', parentId });
  }

  function handleModalConfirm(value: RuleGroupFormValue) {
    if (!modal) return;
    if (modal.mode === 'edit') {
      onChange(mapGroup(groups, modal.node.id, (group) => applyForm(group, value)));
    } else if (modal.mode === 'add-root') {
      const base = createGroup(accountId, null, groups.length);
      onChange(insertChild(groups, null, applyForm(base, value)));
    } else {
      const { parentId } = modal;
      const base = createGroup(accountId, parentId, 0);
      onChange(insertChild(groups, parentId, applyForm(base, value)));
      setCollapsed((current) => ({ ...current, [parentId]: false }));
    }
    setModal(null);
  }

  function handleCommentConfirm(value: CommentContentValue) {
    if (!commentTarget) return;
    onChange(
      mapGroup(groups, commentTarget.id, (group) => ({
        ...group,
        fixtures: value.fixtures,
        attachment: value.attachment,
      })),
    );
    setCommentTarget(null);
  }

  const modalTitle =
    modal?.mode === 'edit' ? '编辑规则组' : modal?.mode === 'add-child' ? '新增子规则组' : '新增规则组';
  const modalInitial = modal?.mode === 'edit' ? modal.node : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <span className="text-dense font-medium text-[var(--text-secondary)]">规则配置：</span>
        <div className="flex items-center justify-between gap-3">
          <h4 className="text-meta font-bold text-[var(--text-tertiary)]">
            只有配置了评论内容系统才会发布评论哦～
          </h4>
          <Button
            variant="secondary"
            size="sm"
            disabled={disabled}
            onClick={() => setModal({ mode: 'add-root' })}
          >
            新增规则组
          </Button>
        </div>
      </div>

      <Surface padding="none" className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>规则组名称</TableHead>
              <TableHead>类型</TableHead>
              <TableHead>评论内容</TableHead>
              <TableHead>操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <td colSpan={4} className="px-3 py-8 text-center text-dense text-[var(--text-tertiary)]">
                  暂无规则组
                </td>
              </TableRow>
            ) : (
              rows.map(({ node, depth, parentId }) => {
                const open = collapsed[node.id] !== true;
                const hasChildren = node.children.length > 0;
                const configured = leafIsConfigured(node);
                const imageOnly = node.fixtures.length === 0;
                const preview = imageOnly ? '[图片评论]' : node.fixtures[0];
                return (
                  <TableRow key={node.id}>
                    <TableCell className="max-w-[260px]">
                      <div className="flex min-w-0 items-center gap-1" style={{ paddingLeft: depth * 18 }}>
                        {hasChildren ? (
                          <button
                            type="button"
                            aria-label={open ? '收起子规则组' : '展开子规则组'}
                            onClick={() => setCollapsed((current) => ({ ...current, [node.id]: open }))}
                            className="grid size-5 shrink-0 place-items-center rounded-sm text-[var(--text-tertiary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
                          >
                            <ChevronRight
                              className={
                                open
                                  ? 'size-3.5 rotate-90 transition-transform duration-[var(--dur-base)]'
                                  : 'size-3.5 transition-transform duration-[var(--dur-base)]'
                              }
                              strokeWidth={1.8}
                            />
                          </button>
                        ) : (
                          <span className="size-5 shrink-0" aria-hidden />
                        )}
                        <span
                          className="truncate text-dense font-medium text-[var(--text-primary)]"
                          title={node.name}
                        >
                          {node.name || '未命名规则组'}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-dense text-[var(--text-secondary)]">
                      {node.kind === 'ai' ? 'AI判断' : '手动配置规则'}
                    </TableCell>
                    <TableCell className="max-w-[240px]">
                      {hasChildren ? (
                        <span className="text-dense text-[var(--text-tertiary)]">/</span>
                      ) : !configured ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={disabled}
                          className="h-6 px-1.5 text-[var(--info-ink)] hover:bg-[var(--info-tint)] hover:text-[var(--info-ink)]"
                          onClick={() => setCommentTarget(node)}
                        >
                          配置评论内容
                        </Button>
                      ) : (
                        <button
                          type="button"
                          disabled={disabled}
                          title={preview}
                          onClick={() => setCommentTarget(node)}
                          className="flex max-w-full items-center text-left text-dense text-[var(--info-ink)] hover:underline disabled:opacity-45"
                        >
                          <span className="truncate">{preview}</span>
                          {!imageOnly && node.fixtures.length > 1 ? (
                            <span className="shrink-0">(+{node.fixtures.length - 1})</span>
                          ) : null}
                        </button>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="flex items-center gap-0.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={disabled}
                          className="h-7 px-1.5 text-[var(--info-ink)] hover:text-[var(--info-ink)]"
                          onClick={() => setModal({ mode: 'edit', node })}
                        >
                          编辑
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={disabled}
                          className="h-7 px-1.5 text-[var(--info-ink)] hover:text-[var(--info-ink)]"
                          onClick={() => handleCopy(node, parentId)}
                        >
                          复制
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={disabled}
                          className="h-7 px-1.5 text-[var(--info-ink)] hover:text-[var(--info-ink)]"
                          onClick={() =>
                            setConfirm({
                              kind: 'delete',
                              id: node.id,
                              name: node.name,
                              childCount: node.children.length,
                            })
                          }
                        >
                          删除
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={disabled}
                          className="h-7 px-1.5 text-[var(--info-ink)] hover:text-[var(--info-ink)]"
                          onClick={() => openAddChild(node)}
                        >
                          新增子规则组
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Surface>

      <RuleGroupModal
        open={modal !== null}
        title={modalTitle}
        initial={modalInitial}
        disabled={disabled}
        onOpenChange={(open) => {
          if (!open) setModal(null);
        }}
        onConfirm={handleModalConfirm}
      />

      <CommentContentModal
        open={commentTarget !== null}
        group={commentTarget}
        disabled={disabled}
        onOpenChange={(open) => {
          if (!open) setCommentTarget(null);
        }}
        onConfirm={handleCommentConfirm}
      />

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.kind === 'delete' ? '确认删除' : '确认操作'}
        description={
          confirm?.kind === 'delete'
            ? confirm.childCount > 0
              ? '确认删除后子规则组将会一起移除并且不可恢复，是否继续？'
              : '删除后不可恢复，是否继续？'
            : '新增子规则组将会清空当前规则组配置的评论内容，是否继续？'
        }
        confirmLabel="确认"
        cancelLabel="取消"
        tone={confirm?.kind === 'delete' ? 'danger' : 'default'}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        onConfirm={handleConfirm}
      />
    </div>
  );
}
