// Generated from packages/core/templates/01-food.json by tools/sync_templates.mjs.
// Do not edit by hand; run `pnpm templates:sync` after template changes.
export const template01Food: unknown = {
  version: 2,
  ruleGroups: [
    {
      id: '01-food-g1',
      accountId: '',
      parentId: null,
      position: 1,
      kind: 'manual',
      name: '餐厅探店',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '火锅烧烤',
        },
        {
          field: 'tag',
          keyword: '甜品饮品',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '01-food-g1-1',
          accountId: '',
          parentId: '01-food-g1',
          position: 1,
          kind: 'manual',
          name: '火锅烧烤',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '火锅',
            },
            {
              field: 'tag',
              keyword: '烧烤',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '这个火锅看着太诱人了🍲请问锅底是什么口味的？',
            '烧烤看着就很香！这家店排队吗？',
            '收藏了！下次聚餐就来这家💕',
          ],
          attachment: null,
          children: [],
        },
        {
          id: '01-food-g1-2',
          accountId: '',
          parentId: '01-food-g1',
          position: 2,
          kind: 'manual',
          name: '甜品饮品',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '甜品',
            },
            {
              field: 'tag',
              keyword: '奶茶',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '这家甜品颜值也太高了吧🍰在哪家店呀？',
            '奶茶看起来好好喝！是招牌款吗？',
            '已收藏～周末就去打卡✨',
          ],
          attachment: null,
          children: [],
        },
      ],
    },
    {
      id: '01-food-g2',
      accountId: '',
      parentId: null,
      position: 2,
      kind: 'manual',
      name: '烹饪教学',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '家常菜',
        },
        {
          field: 'tag',
          keyword: '烘焙面点',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '01-food-g2-1',
          accountId: '',
          parentId: '01-food-g2',
          position: 1,
          kind: 'manual',
          name: '家常菜',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '家常菜',
            },
            {
              field: 'title',
              keyword: '做法',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '步骤讲得好清楚！新手也能跟着做吗？🍳',
            '这个火候掌握得真好，学到了～',
            '收藏了，今晚就试试！👩‍🍳',
          ],
          attachment: null,
          children: [],
        },
        {
          id: '01-food-g2-2',
          accountId: '',
          parentId: '01-food-g2',
          position: 2,
          kind: 'manual',
          name: '烘焙面点',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '烘焙',
            },
            {
              field: 'tag',
              keyword: '面包',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '面团发酵到什么程度才算好呀？🍞',
            '看着就好松软！烤箱温度多少合适？',
            '已收藏，周末做给家人吃💕',
          ],
          attachment: null,
          children: [],
        },
      ],
    },
  ],
  blockKeywords: ['广告', '推广', '加微信'],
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
