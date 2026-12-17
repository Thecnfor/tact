// Generated from packages/core/templates/10-digital.json by tools/sync_templates.mjs.
// Do not edit by hand; run `pnpm templates:sync` after template changes.
export const template10Digital: unknown = {
  version: 2,
  ruleGroups: [
    {
      id: '10-digital-g1',
      accountId: '',
      parentId: null,
      position: 1,
      kind: 'manual',
      name: '数码评测',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '手机平板',
        },
        {
          field: 'tag',
          keyword: '电脑外设',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '10-digital-g1-1',
          accountId: '',
          parentId: '10-digital-g1',
          position: 1,
          kind: 'manual',
          name: '手机平板',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '手机',
            },
            {
              field: 'tag',
              keyword: '平板',
            },
          ],
          aiPrompt: null,
          fixtures: ['这个评测好详细！续航实际怎么样呀？📱', '发热控制得好吗？💕', '收藏了，正好想换机～'],
          attachment: null,
          children: [],
        },
        {
          id: '10-digital-g1-2',
          accountId: '',
          parentId: '10-digital-g1',
          position: 2,
          kind: 'manual',
          name: '电脑外设',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '电脑',
            },
            {
              field: 'tag',
              keyword: '键盘',
            },
          ],
          aiPrompt: null,
          fixtures: ['这套配置性价比高吗？💻', '键盘手感怎么样呀？💕', '已收藏，装机时参考～'],
          attachment: null,
          children: [],
        },
      ],
    },
    {
      id: '10-digital-g2',
      accountId: '',
      parentId: null,
      position: 2,
      kind: 'manual',
      name: '科技资讯',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '新品发布',
        },
        {
          field: 'tag',
          keyword: '使用技巧',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '10-digital-g2-1',
          accountId: '',
          parentId: '10-digital-g2',
          position: 1,
          kind: 'manual',
          name: '新品发布',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '新品',
            },
            {
              field: 'tag',
              keyword: '发布',
            },
          ],
          aiPrompt: null,
          fixtures: ['这个新品看着不错！什么时候开卖呀？🚀', '相比上一代提升大吗？💕', '收藏了，等首发～'],
          attachment: null,
          children: [],
        },
        {
          id: '10-digital-g2-2',
          accountId: '',
          parentId: '10-digital-g2',
          position: 2,
          kind: 'manual',
          name: '使用技巧',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '技巧',
            },
            {
              field: 'tag',
              keyword: '教程',
            },
          ],
          aiPrompt: null,
          fixtures: ['这个技巧太实用了，学到了！⚙️', '旧设备也支持吗？', '已收藏，回去就试✨'],
          attachment: null,
          children: [],
        },
      ],
    },
  ],
  blockKeywords: ['翻车', '不推荐', '智商税'],
  authorBlockKeywords: [],
  dwell: {
    enabled: false,
    minSeconds: 5,
    maxSeconds: 15,
  },
  activity: {
    enabled: false,
    richMinRecent: 2,
    richWindowHours: 48,
    sparseMinRecent: 1,
    sparseWindowHours: 24,
  },
  limits: {
    maxActions: 10,
    maxDurationSeconds: 1800,
    consecutiveFailureLimit: 5,
  },
  fixtureCooldownMs: 1800000,
  plan: null,
};
