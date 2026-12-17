// Generated from packages/core/templates/03-fitness.json by tools/sync_templates.mjs.
// Do not edit by hand; run `pnpm templates:sync` after template changes.
export const template03Fitness: unknown = {
  version: 2,
  ruleGroups: [
    {
      id: '03-fitness-g1',
      accountId: '',
      parentId: null,
      position: 1,
      kind: 'manual',
      name: '健身教学',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '力量训练',
        },
        {
          field: 'tag',
          keyword: '有氧燃脂',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '03-fitness-g1-1',
          accountId: '',
          parentId: '03-fitness-g1',
          position: 1,
          kind: 'manual',
          name: '力量训练',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '力量',
            },
            {
              field: 'tag',
              keyword: '增肌',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '动作讲解好细致！新手从几组开始合适？💪',
            '这个发力点讲得很清楚，学到了～💕',
            '收藏了，今晚就去练！',
          ],
          attachment: null,
          children: [],
        },
        {
          id: '03-fitness-g1-2',
          accountId: '',
          parentId: '03-fitness-g1',
          position: 2,
          kind: 'manual',
          name: '有氧燃脂',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '有氧',
            },
            {
              field: 'tag',
              keyword: '燃脂',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '这个燃脂操强度大吗？膝盖不好能做吗？🔥',
            '跟着做了十分钟就出汗了，太有效了！',
            '已收藏，明天继续打卡🏃',
          ],
          attachment: null,
          children: [],
        },
      ],
    },
    {
      id: '03-fitness-g2',
      accountId: '',
      parentId: null,
      position: 2,
      kind: 'manual',
      name: '减肥瘦身',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '饮食控制',
        },
        {
          field: 'tag',
          keyword: '身材管理',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '03-fitness-g2-1',
          accountId: '',
          parentId: '03-fitness-g2',
          position: 1,
          kind: 'manual',
          name: '饮食控制',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '减脂餐',
            },
            {
              field: 'tag',
              keyword: '饮食',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '这个减脂餐看着好好吃！热量大概多少呀？🥗',
            '这样搭配真的能吃饱吗？💕',
            '收藏了，明天就照着做～',
          ],
          attachment: null,
          children: [],
        },
        {
          id: '03-fitness-g2-2',
          accountId: '',
          parentId: '03-fitness-g2',
          position: 2,
          kind: 'manual',
          name: '身材管理',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '塑形',
            },
            {
              field: 'tag',
              keyword: '体态',
            },
          ],
          aiPrompt: null,
          fixtures: ['体态改善真的有用吗？每天练多久呀？🧘', '坚持一个月能看到变化吗？', '已收藏，慢慢来💕'],
          attachment: null,
          children: [],
        },
      ],
    },
  ],
  blockKeywords: ['减肥药', '代餐', '节食'],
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
