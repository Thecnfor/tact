// Generated from packages/core/templates/09-home.json by tools/sync_templates.mjs.
// Do not edit by hand; run `pnpm templates:sync` after template changes.
export const template09Home: unknown = {
  version: 2,
  ruleGroups: [
    {
      id: '09-home-g1',
      accountId: '',
      parentId: null,
      position: 1,
      kind: 'manual',
      name: '装修设计',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '空间设计',
        },
        {
          field: 'tag',
          keyword: '风格搭配',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '09-home-g1-1',
          accountId: '',
          parentId: '09-home-g1',
          position: 1,
          kind: 'manual',
          name: '空间设计',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '设计',
            },
            {
              field: 'tag',
              keyword: '户型',
            },
          ],
          aiPrompt: null,
          fixtures: ['这个户型改造得好巧妙！多少平呀？🏡', '小户型能参考吗？💕', '收藏了，正好在装修～'],
          attachment: null,
          children: [],
        },
        {
          id: '09-home-g1-2',
          accountId: '',
          parentId: '09-home-g1',
          position: 2,
          kind: 'manual',
          name: '风格搭配',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '风格',
            },
            {
              field: 'tag',
              keyword: '搭配',
            },
          ],
          aiPrompt: null,
          fixtures: ['这个风格好温柔！墙面是什么颜色呀？🎨', '预算大概多少能装出来？', '已收藏，慢慢参考✨'],
          attachment: null,
          children: [],
        },
      ],
    },
    {
      id: '09-home-g2',
      accountId: '',
      parentId: null,
      position: 2,
      kind: 'manual',
      name: '家居好物',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '收纳整理',
        },
        {
          field: 'tag',
          keyword: '软装好物',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '09-home-g2-1',
          accountId: '',
          parentId: '09-home-g2',
          position: 1,
          kind: 'manual',
          name: '收纳整理',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '收纳',
            },
            {
              field: 'tag',
              keyword: '整理',
            },
          ],
          aiPrompt: null,
          fixtures: ['这个收纳方法太实用了！在哪买的呀？📦', '小空间也放得下吗？💕', '收藏了，周末就整理～'],
          attachment: null,
          children: [],
        },
        {
          id: '09-home-g2-2',
          accountId: '',
          parentId: '09-home-g2',
          position: 2,
          kind: 'manual',
          name: '软装好物',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '软装',
            },
            {
              field: 'tag',
              keyword: '灯具',
            },
          ],
          aiPrompt: null,
          fixtures: ['这个灯好有氛围感！亮度够吗？💡', '色温是多少呀？', '已收藏，谢谢分享💕'],
          attachment: null,
          children: [],
        },
      ],
    },
  ],
  blockKeywords: ['甲醛', '质量差', '不环保'],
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
