import { SETTINGS_VERSION, type Settings, SettingsSchema, type TemplateSummary } from '@tact/contracts';
import { AppError } from '../errors.js';
import { TEMPLATE_DOCUMENTS } from './templates-data.js';

/**
 * Built-in industry presets: ten industries, each a `Settings` document frozen
 * in `packages/core/templates/*.json`. Every preset has the same shape:
 * 2 top-level manual groups × 2 child leaves × 3 fixtures = 12 fixtures
 * (120 total), plus the industry's 3 block keywords.
 */

interface TemplateMeta {
  id: string;
  name: string;
  industry: string;
  description: string;
}

export const TEMPLATE_METADATA: readonly TemplateMeta[] = [
  {
    id: '01-food',
    name: '美食餐饮',
    industry: '美食餐饮',
    description: '餐厅探店 / 烹饪教学：火锅烧烤、甜品饮品、家常菜、烘焙面点各 3 条评论文案。',
  },
  {
    id: '02-beauty',
    name: '美妆护肤',
    industry: '美妆护肤',
    description: '美妆教程 / 护肤分享：底妆遮瑕、眼妆唇妆、精华面霜、清洁防晒各 3 条评论文案。',
  },
  {
    id: '03-fitness',
    name: '健身运动',
    industry: '健身运动',
    description: '健身教学 / 减肥瘦身：力量训练、有氧燃脂、饮食控制、身材管理各 3 条评论文案。',
  },
  {
    id: '04-ecommerce',
    name: '电商带货',
    industry: '电商带货',
    description: '服装穿搭 / 好物分享：日常穿搭、鞋包配饰、家居好物、数码配件各 3 条评论文案。',
  },
  {
    id: '05-education',
    name: '教育培训',
    industry: '教育培训',
    description: '学习方法 / 技能提升：备考技巧、学习习惯、办公技能、语言学习各 3 条评论文案。',
  },
  {
    id: '06-parenting',
    name: '母婴育儿',
    industry: '母婴育儿',
    description: '育儿知识 / 母婴好物：喂养护理、早教启蒙、出行用品、居家用品各 3 条评论文案。',
  },
  {
    id: '07-travel',
    name: '旅游出行',
    industry: '旅游出行',
    description: '旅游攻略 / 景点推荐：城市攻略、小众目的地、自然风光、人文体验各 3 条评论文案。',
  },
  {
    id: '08-auto',
    name: '汽车行业',
    industry: '汽车行业',
    description: '汽车评测 / 用车技巧：新车测评、用车体验、养护技巧、驾驶安全各 3 条评论文案。',
  },
  {
    id: '09-home',
    name: '家居装修',
    industry: '家居装修',
    description: '装修设计 / 家居好物：空间设计、风格搭配、收纳整理、软装好物各 3 条评论文案。',
  },
  {
    id: '10-digital',
    name: '数码科技',
    industry: '数码科技',
    description: '数码评测 / 科技资讯：手机平板、电脑外设、新品发布、使用技巧各 3 条评论文案。',
  },
];

function parseTemplate(meta: TemplateMeta): Settings | null {
  const doc = TEMPLATE_DOCUMENTS[meta.id];
  if (doc === undefined) return null;
  const parsed = SettingsSchema.safeParse(doc);
  if (!parsed.success) {
    console.error(`[tact] 内置模板解析失败 template=${meta.id}: ${parsed.error.message}`);
    return null;
  }
  return { ...parsed.data, version: SETTINGS_VERSION };
}

/** Catalog for the picker UI, in display order. */
export function seedTemplates(): TemplateSummary[] {
  return TEMPLATE_METADATA.map((meta) => {
    const settings = parseTemplate(meta);
    return {
      id: meta.id,
      name: meta.name,
      industry: meta.industry,
      description: meta.description,
      blockKeywords: settings?.blockKeywords ?? [],
    };
  });
}

/** Fully materialised preset, ready to be copied onto an account. */
export function loadTemplate(id: string): Settings {
  const meta = TEMPLATE_METADATA.find((entry) => entry.id === id);
  if (!meta) throw AppError.notFound(`模板不存在: ${id}`);
  const settings = parseTemplate(meta);
  if (!settings) throw AppError.invalid(`内置模板损坏: ${meta.id}`);
  return settings;
}

/** Every preset paired with its id; used for validation and tests. */
export function allTemplates(): Array<[string, Settings]> {
  const out: Array<[string, Settings]> = [];
  for (const meta of TEMPLATE_METADATA) {
    const settings = parseTemplate(meta);
    if (settings) out.push([meta.id, settings]);
  }
  return out;
}
