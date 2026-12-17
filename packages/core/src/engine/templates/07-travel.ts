// Generated from packages/core/templates/07-travel.json by tools/sync_templates.mjs.
// Do not edit by hand; run `pnpm templates:sync` after template changes.
export const template07Travel: unknown = {
  version: 2,
  ruleGroups: [
    {
      id: '07-travel-g1',
      accountId: '',
      parentId: null,
      position: 1,
      kind: 'manual',
      name: '旅游攻略',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '城市攻略',
        },
        {
          field: 'tag',
          keyword: '小众目的地',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '07-travel-g1-1',
          accountId: '',
          parentId: '07-travel-g1',
          position: 1,
          kind: 'manual',
          name: '城市攻略',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '攻略',
            },
            {
              field: 'tag',
              keyword: '城市',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '这个路线安排得好合理！几天合适呀？🗺️',
            '旺季人多吗，需要提前预约吗？💕',
            '收藏了，下个月就去～',
          ],
          attachment: null,
          children: [],
        },
        {
          id: '07-travel-g1-2',
          accountId: '',
          parentId: '07-travel-g1',
          position: 2,
          kind: 'manual',
          name: '小众目的地',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '小众',
            },
            {
              field: 'tag',
              keyword: '秘境',
            },
          ],
          aiPrompt: null,
          fixtures: ['这个地方人少吗？怎么过去方便呀？⛰️', '适合带老人小孩吗？', '已收藏，太想去看看了✨'],
          attachment: null,
          children: [],
        },
      ],
    },
    {
      id: '07-travel-g2',
      accountId: '',
      parentId: null,
      position: 2,
      kind: 'manual',
      name: '景点推荐',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '自然风光',
        },
        {
          field: 'tag',
          keyword: '人文体验',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '07-travel-g2-1',
          accountId: '',
          parentId: '07-travel-g2',
          position: 1,
          kind: 'manual',
          name: '自然风光',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '风景',
            },
            {
              field: 'tag',
              keyword: '海边',
            },
          ],
          aiPrompt: null,
          fixtures: ['这个景色也太美了！几月份去最好呀？🌊', '拍照需要早起吗？💕', '收藏了，列入清单～'],
          attachment: null,
          children: [],
        },
        {
          id: '07-travel-g2-2',
          accountId: '',
          parentId: '07-travel-g2',
          position: 2,
          kind: 'manual',
          name: '人文体验',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '古镇',
            },
            {
              field: 'tag',
              keyword: '人文',
            },
          ],
          aiPrompt: null,
          fixtures: ['古镇商业化严重吗？🏮', '有什么本地小吃推荐吗？', '已收藏，慢慢逛💕'],
          attachment: null,
          children: [],
        },
      ],
    },
  ],
  blockKeywords: ['被坑', '宰客', '不推荐'],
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
