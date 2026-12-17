import {
  createLibrary,
  defineComponent,
  Renderer,
  type RendererProps,
  useIsStreaming,
  useRenderNode,
} from '@openuidev/react-lang';
import { AlertTriangle, ArrowRight, CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import type React from 'react';
import { createContext, Fragment, useContext } from 'react';
import { Streamdown } from 'streamdown';
import { z } from 'zod';
import { Badge, Button, Divider, Metric, riskMeta, Spinner, Surface } from '../components.js';
import { Alert } from '../ui/feedback.js';
import { type EvidenceResolver, resolveNumericField } from './ref-guard.js';

export * from './ref-guard.js';

export interface A2uiRuntimeContextValue {
  busyAction: string | null;
  onAction: (actionId: string, idempotencyKey?: string) => void;
  resolveEvidence?: EvidenceResolver;
  onInspectEvidence?: (evidenceId: string) => void;
}

const A2uiRuntimeContext = createContext<A2uiRuntimeContextValue>({
  busyAction: null,
  onAction: () => undefined,
});

function useChildren(children: unknown[] | undefined) {
  const renderNode = useRenderNode();
  return (children ?? []).map((child, index) => <Fragment key={index}>{renderNode(child)}</Fragment>);
}

const Answer = defineComponent({
  name: 'Answer',
  description: '回答的结构化容器；root 必须使用它',
  props: z.object({ children: z.array(z.any()).optional(), title: z.string().optional() }),
  component: ({ props }) => {
    const children = useChildren(props.children);
    return (
      <div className="space-y-2.5">
        {props.title ? (
          <div className="text-dense font-medium text-[var(--text-primary)]">{props.title}</div>
        ) : null}
        {children}
      </div>
    );
  },
});

const Section = defineComponent({
  name: 'Section',
  description: '带标题的分组',
  props: z.object({ title: z.string(), children: z.array(z.any()).optional(), hint: z.string().optional() }),
  component: ({ props }) => {
    const children = useChildren(props.children);
    return (
      <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-base)]">
        <div className="flex items-baseline justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
          <h3 className="text-dense font-medium text-[var(--text-primary)]">{props.title}</h3>
          {props.hint ? (
            <span className="shrink-0 text-meta text-[var(--text-tertiary)]">{props.hint}</span>
          ) : null}
        </div>
        <div className="space-y-2 px-3 py-2.5">{children}</div>
      </section>
    );
  },
});

const Column = defineComponent({
  name: 'Column',
  description: '垂直布局容器',
  props: z.object({ children: z.array(z.any()).optional() }),
  component: ({ props }) => <div className="flex flex-col gap-2.5">{useChildren(props.children)}</div>,
});

const Row = defineComponent({
  name: 'Row',
  description: '三列水平容器',
  props: z.object({ children: z.array(z.any()).optional() }),
  component: ({ props }) => (
    <div className="@container">
      <div className="grid grid-cols-1 gap-2.5 @lg:grid-cols-3">{useChildren(props.children)}</div>
    </div>
  ),
});

const Grid = defineComponent({
  name: 'Grid',
  description: '网格容器',
  props: z.object({ cols: z.number().min(1).max(4).optional(), children: z.array(z.any()).optional() }),
  component: ({ props }) => {
    const colClass =
      props.cols === 1
        ? 'grid-cols-1'
        : props.cols === 2
          ? 'grid-cols-1 @md:grid-cols-2'
          : props.cols === 4
            ? 'grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-4'
            : 'grid-cols-1 @lg:grid-cols-3';
    return (
      <div className="@container">
        <div className={`grid gap-2.5 ${colClass}`}>{useChildren(props.children)}</div>
      </div>
    );
  },
});

const Card = defineComponent({
  name: 'Card',
  description: '结构化卡片',
  props: z.object({
    title: z.string().optional(),
    subtitle: z.string().optional(),
    children: z.array(z.any()).optional(),
  }),
  component: ({ props }) => (
    <Surface padding="sm" className="space-y-2">
      {props.title ? (
        <div className="text-dense font-medium text-[var(--text-primary)]">{props.title}</div>
      ) : null}
      {props.subtitle ? <div className="text-meta text-[var(--text-tertiary)]">{props.subtitle}</div> : null}
      {useChildren(props.children)}
    </Surface>
  ),
});

const DividerComp = defineComponent({
  name: 'Divider',
  description: '分割线',
  props: z.object({}),
  component: () => <Divider />,
});

const MetricCard = defineComponent({
  name: 'MetricCard',
  description: '带证据引用校验的指标卡',
  props: z.object({
    label: z.string(),
    value: z.union([z.string(), z.number()]),
    subtext: z.string().optional(),
  }),
  component: ({ props }) => {
    const rt = useContext(A2uiRuntimeContext);
    const streaming = useIsStreaming();
    const resolved = resolveNumericField(props.value, rt.resolveEvidence, streaming);
    return (
      <div className="flex items-baseline justify-between gap-3 border-b border-[var(--border-subtle)] py-1 last:border-b-0">
        <span className="min-w-0 truncate text-dense text-[var(--text-secondary)]">{props.label}</span>
        <span className="flex shrink-0 items-baseline gap-1.5">
          <span
            className={`font-mono-code text-dense tabular-nums ${
              resolved.unverified ? 'text-[var(--text-tertiary)]' : 'text-[var(--text-primary)]'
            }`}
          >
            {resolved.text}
          </span>
          {props.subtext ? (
            <span className="text-meta text-[var(--text-tertiary)]">{props.subtext}</span>
          ) : null}
        </span>
      </div>
    );
  },
});

const RiskBadgeComp = defineComponent({
  name: 'RiskBadge',
  description: '风险等级徽章',
  props: z.object({ level: z.enum(['low', 'medium', 'high', 'critical']), label: z.string().optional() }),
  component: ({ props }) => {
    const meta = riskMeta(props.level);
    return <Badge tone={meta.tone}>{props.label ?? meta.label}</Badge>;
  },
});

const EvidenceCard = defineComponent({
  name: 'EvidenceCard',
  description: '证据条目卡',
  props: z.object({
    evidence_id: z.string(),
    title: z.string(),
    excerpt: z.string().optional(),
    as_of: z.string().optional(),
  }),
  component: ({ props }) => {
    const rt = useContext(A2uiRuntimeContext);
    return (
      <Surface padding="sm" className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => rt.onInspectEvidence?.(props.evidence_id)}
            className="text-left text-dense font-medium text-[var(--text-primary)] hover:underline"
          >
            {props.title}
          </button>
          {props.as_of ? (
            <span className="font-mono-code text-meta text-[var(--text-tertiary)]">{props.as_of}</span>
          ) : null}
        </div>
        {props.excerpt ? <p className="text-meta text-[var(--text-secondary)]">{props.excerpt}</p> : null}
      </Surface>
    );
  },
});

const ConflictCard = defineComponent({
  name: 'ConflictCard',
  description: '单条分歧卡',
  props: z.object({ kind: z.string(), topic: z.string(), resolution_note: z.string() }),
  component: ({ props }) => (
    <Surface padding="sm" className="space-y-1">
      <div className="flex items-center gap-2">
        <Badge tone="warn">{props.kind}</Badge>
        <span className="text-dense font-medium text-[var(--text-primary)]">{props.topic}</span>
      </div>
      <p className="text-meta text-[var(--text-secondary)]">{props.resolution_note}</p>
    </Surface>
  ),
});

const TransmissionChain = defineComponent({
  name: 'TransmissionChain',
  description: '风险传导链',
  props: z.object({ nodes: z.array(z.string()) }),
  component: ({ props }) => (
    <div className="flex flex-wrap items-center gap-1.5">
      {props.nodes.map((node, i) => (
        <Fragment key={i}>
          <Badge tone="neutral">{node}</Badge>
          {i < props.nodes.length - 1 ? <ArrowRight className="size-3 text-[var(--text-tertiary)]" /> : null}
        </Fragment>
      ))}
    </div>
  ),
});

const ConfirmActionCard = defineComponent({
  name: 'ConfirmActionCard',
  description: '人工审批动作卡',
  props: z.object({
    title: z.string(),
    description: z.string(),
    risk_level: z.enum(['L1', 'L2']),
    action_id: z.string(),
    idempotency_key: z.string(),
  }),
  component: ({ props }) => {
    const rt = useContext(A2uiRuntimeContext);
    const busy = rt.busyAction === props.action_id;
    return (
      <Surface padding="sm" className="space-y-2 border-[var(--warn-border)]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-dense font-medium text-[var(--text-primary)]">{props.title}</span>
          <Badge tone={props.risk_level === 'L2' ? 'danger' : 'warn'}>{props.risk_level}</Badge>
        </div>
        <p className="text-meta text-[var(--text-secondary)]">{props.description}</p>
        <Button
          size="sm"
          variant="primary"
          disabled={rt.busyAction !== null}
          onClick={() => rt.onAction(props.action_id, props.idempotency_key)}
        >
          {busy ? <Spinner className="size-3" /> : <CheckCircle2 className="size-3.5" />}
          确认执行
        </Button>
      </Surface>
    );
  },
});

const MarkdownProse = defineComponent({
  name: 'MarkdownProse',
  description: 'Markdown 段落',
  props: z.object({ content: z.string() }),
  component: ({ props }) => (
    <Streamdown mode="static" className="ai-prose text-dense text-[var(--text-secondary)]">
      {props.content}
    </Streamdown>
  ),
});

const ProbabilityLadder = defineComponent({
  name: 'ProbabilityLadder',
  description: '5/10/20日预警概率梯',
  props: z.object({
    title: z.string().optional(),
    as_of: z.string().optional(),
    horizons: z.array(
      z.object({ label: z.string(), value: z.union([z.string(), z.null()]), note: z.string().optional() }),
    ),
  }),
  component: ({ props }) => {
    const rt = useContext(A2uiRuntimeContext);
    const streaming = useIsStreaming();
    return (
      <Surface padding="sm" className="space-y-2">
        {props.title ? (
          <div className="text-dense font-medium text-[var(--text-primary)]">{props.title}</div>
        ) : null}
        <div className="grid grid-cols-3 gap-2">
          {props.horizons.map((h, i) => {
            const val =
              h.value === null
                ? { text: '未接入', unverified: true }
                : resolveNumericField(h.value, rt.resolveEvidence, streaming);
            return <Metric key={i} label={h.label} value={val.text} />;
          })}
        </div>
      </Surface>
    );
  },
});

const ActorCard = defineComponent({
  name: 'ActorCard',
  description: '三主体风险卡',
  props: z.object({
    role: z.enum(['regulator', 'investor', 'financing', 'institution']),
    role_label: z.string(),
    level: z.enum(['low', 'medium', 'high', 'critical']).optional(),
    action: z.string(),
    reason: z.string(),
    loss_basis: z.string().optional(),
    as_of: z.string().optional(),
    stale: z.boolean().optional(),
  }),
  component: ({ props }) => (
    <Surface padding="sm" className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-dense font-medium text-[var(--text-primary)]">{props.role_label}</span>
        {props.level ? (
          <Badge tone={riskMeta(props.level).tone}>{props.action}</Badge>
        ) : (
          <Badge tone="neutral">{props.action}</Badge>
        )}
      </div>
      <p className="text-meta text-[var(--text-secondary)]">{props.reason}</p>
    </Surface>
  ),
});

const ConflictMatrix = defineComponent({
  name: 'ConflictMatrix',
  description: '跨主体分歧矩阵',
  props: z.object({
    title: z.string().optional(),
    conflicts: z.array(
      z.object({
        kind: z.enum(['fact', 'directional', 'preference', 'modality_conflict']),
        topic: z.string(),
        roles_involved: z.array(z.string()),
        positions: z.record(z.string(), z.string()),
        resolved: z.boolean(),
        resolution_note: z.string(),
      }),
    ),
  }),
  component: ({ props }) => (
    <Surface padding="sm" className="space-y-2">
      {props.title ? (
        <div className="text-dense font-medium text-[var(--text-primary)]">{props.title}</div>
      ) : null}
      {props.conflicts.map((c, i) => (
        <div key={i} className="border-b border-[var(--border-subtle)] pb-1.5 last:border-b-0">
          <div className="flex items-center gap-2">
            <Badge tone={c.resolved ? 'ok' : 'warn'}>{c.kind}</Badge>
            <span className="text-dense text-[var(--text-primary)]">{c.topic}</span>
          </div>
          <div className="text-meta text-[var(--text-tertiary)]">{c.resolution_note}</div>
        </div>
      ))}
    </Surface>
  ),
});

const MetricWithCI = defineComponent({
  name: 'MetricWithCI',
  description: '带置信区间的指标',
  props: z.object({
    label: z.string(),
    value: z.union([z.string(), z.null()]),
    ci_low: z.union([z.string(), z.null()]).optional(),
    ci_high: z.union([z.string(), z.null()]).optional(),
    p_value: z.union([z.string(), z.null()]).optional(),
    n: z.number().nullable().optional(),
    significant: z.boolean().optional(),
    unit: z.string().optional(),
  }),
  component: ({ props }) => {
    const rt = useContext(A2uiRuntimeContext);
    const streaming = useIsStreaming();
    const val =
      props.value === null
        ? { text: '未接入' }
        : resolveNumericField(props.value, rt.resolveEvidence, streaming);
    return <Metric label={props.label} value={val.text} />;
  },
});

const Callout = defineComponent({
  name: 'Callout',
  description: '提示或风险说明',
  props: z.object({
    tone: z.enum(['info', 'warn', 'warning', 'danger', 'critical']),
    title: z.string(),
    body: z.string(),
  }),
  component: ({ props }) => {
    const normalized = props.tone === 'warning' ? 'warn' : props.tone === 'critical' ? 'danger' : props.tone;
    const Icon = normalized === 'danger' ? ShieldAlert : normalized === 'warn' ? AlertTriangle : Info;
    return (
      <Alert
        tone={normalized as 'info' | 'warn' | 'danger'}
        icon={<Icon className="size-3.5 shrink-0" strokeWidth={1.8} />}
      >
        <div className="font-medium">{props.title}</div>
        <div className="text-meta text-[var(--text-secondary)]">{props.body}</div>
      </Alert>
    );
  },
});

const Bullets = defineComponent({
  name: 'Bullets',
  description: '要点列表',
  props: z.object({ items: z.array(z.string()) }),
  component: ({ props }) => (
    <ul className="space-y-1">
      {props.items.map((item, i) => (
        <li key={i} className="flex gap-2 text-dense text-[var(--text-secondary)]">
          <span aria-hidden className="mt-[7px] size-1 shrink-0 rounded-full bg-[var(--text-tertiary)]" />
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ul>
  ),
});

const Sources = defineComponent({
  name: 'Sources',
  description: '证据或资料来源',
  props: z.object({
    items: z.array(
      z.union([
        z.string(),
        z.object({
          title: z.string(),
          kind: z.string().optional(),
          detail: z.string().optional(),
          uri: z.string().optional(),
        }),
      ]),
    ),
  }),
  component: ({ props }) => (
    <div className="space-y-1">
      {props.items.map((item, i) => (
        <div key={i} className="flex items-start gap-2 text-dense text-[var(--text-primary)]">
          <Badge tone="neutral">来源</Badge>
          <span>{typeof item === 'string' ? item : item.title}</span>
        </div>
      ))}
    </div>
  ),
});

const Steps = defineComponent({
  name: 'Steps',
  description: '按顺序执行的步骤',
  props: z.object({ items: z.array(z.object({ label: z.string(), detail: z.string().optional() })) }),
  component: ({ props }) => (
    <ol className="space-y-2">
      {props.items.map((item, i) => (
        <li key={i} className="flex gap-2 text-dense">
          <span className="font-mono-code text-meta text-[var(--text-tertiary)]">{i + 1}.</span>
          <div>
            <div className="text-[var(--text-primary)]">{item.label}</div>
            {item.detail ? <div className="text-meta text-[var(--text-tertiary)]">{item.detail}</div> : null}
          </div>
        </li>
      ))}
    </ol>
  ),
});

const Actions = defineComponent({
  name: 'Actions',
  description: '可执行的下一步动作',
  props: z.object({
    items: z.array(z.object({ label: z.string(), action: z.string(), note: z.string().optional() })),
  }),
  component: ({ props }) => {
    const rt = useContext(A2uiRuntimeContext);
    const streaming = useIsStreaming();
    return (
      <div className="flex flex-wrap gap-1.5">
        {props.items.map((item, i) => (
          <Button
            key={i}
            variant="secondary"
            size="sm"
            disabled={rt.busyAction !== null || streaming}
            onClick={() => rt.onAction(item.action)}
            title={item.note}
          >
            {rt.busyAction === item.action ? <Spinner className="size-3" /> : null}
            {item.label}
          </Button>
        ))}
      </div>
    );
  },
});

export const openUiA2uiLibrary = createLibrary({
  components: [
    Answer,
    Section,
    Column,
    Row,
    Grid,
    Card,
    DividerComp,
    MetricCard,
    RiskBadgeComp,
    EvidenceCard,
    ConflictCard,
    TransmissionChain,
    ConfirmActionCard,
    MarkdownProse,
    ProbabilityLadder,
    ActorCard,
    ConflictMatrix,
    MetricWithCI,
    Callout,
    Bullets,
    Sources,
    Steps,
    Actions,
  ],
  root: 'Answer',
});

export const OpenUiBlock: React.FC<{
  code: string;
  streaming: boolean;
  onAction: (action: string, idempotencyKey?: string) => void;
  busyAction: string | null;
  resolveEvidence?: EvidenceResolver;
  onInspectEvidence?: (evidenceId: string) => void;
  onValidate?: (invalid: boolean) => void;
}> = ({ code, streaming, onAction, busyAction, resolveEvidence, onInspectEvidence, onValidate }) => {
  const props: RendererProps = {
    response: code,
    library: openUiA2uiLibrary,
    isStreaming: streaming,
    onError: (errors) => onValidate?.(errors.length > 0),
  };
  return (
    <A2uiRuntimeContext.Provider value={{ busyAction, onAction, resolveEvidence, onInspectEvidence }}>
      <Renderer {...props} />
    </A2uiRuntimeContext.Provider>
  );
};
