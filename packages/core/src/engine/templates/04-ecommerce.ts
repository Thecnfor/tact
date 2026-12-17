// Generated from packages/core/templates/04-ecommerce.json by tools/sync_templates.mjs.
// Do not edit by hand; run `pnpm templates:sync` after template changes.
export const template04Ecommerce: unknown = {
  version: 2,
  ruleGroups: [
    {
      id: '04-ecommerce-g1',
      accountId: '',
      parentId: null,
      position: 1,
      kind: 'manual',
      name: '服装穿搭',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '日常穿搭',
        },
        {
          field: 'tag',
          keyword: '鞋包配饰',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '04-ecommerce-g1-1',
          accountId: '',
          parentId: '04-ecommerce-g1',
          position: 1,
          kind: 'manual',
          name: '日常穿搭',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '穿搭',
            },
            {
              field: 'tag',
              keyword: '日常',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '这套搭配好显气质！请问外套是什么版型呀？👗',
            '颜色好温柔，小个子能穿吗？💕',
            '收藏了，换季正好参考～',
          ],
          attachment: null,
          children: [],
        },
        {
          id: '04-ecommerce-g1-2',
          accountId: '',
          parentId: '04-ecommerce-g1',
          position: 2,
          kind: 'manual',
          name: '鞋包配饰',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '鞋',
            },
            {
              field: 'tag',
              keyword: '包',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '这双鞋看着好百搭！码数偏大吗？👟',
            '包包容量怎么样呀，日常够用吗？',
            '已收藏，等发工资就买✨',
          ],
          attachment: null,
          children: [],
        },
      ],
    },
    {
      id: '04-ecommerce-g2',
      accountId: '',
      parentId: null,
      position: 2,
      kind: 'manual',
      name: '好物分享',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '家居好物',
        },
        {
          field: 'tag',
          keyword: '数码配件',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '04-ecommerce-g2-1',
          accountId: '',
          parentId: '04-ecommerce-g2',
          position: 1,
          kind: 'manual',
          name: '家居好物',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '家居',
            },
            {
              field: 'tag',
              keyword: '好物',
            },
          ],
          aiPrompt: null,
          fixtures: ['这个好物太实用了！在哪买的呀？🏠', '用久了会掉色吗？💕', '收藏了，正好需要这个～'],
          attachment: null,
          children: [],
        },
        {
          id: '04-ecommerce-g2-2',
          accountId: '',
          parentId: '04-ecommerce-g2',
          position: 2,
          kind: 'manual',
          name: '数码配件',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '配件',
            },
            {
              field: 'tag',
              keyword: '数码',
            },
          ],
          aiPrompt: null,
          fixtures: ['这个配件兼容性怎么样呀？🔌', '续航能用多久呢？💕', '已收藏，谢谢分享～'],
          attachment: null,
          children: [],
        },
      ],
    },
  ],
  blockKeywords: ['假货', '退货', '质量差'],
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
