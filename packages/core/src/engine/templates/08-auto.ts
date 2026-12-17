// Generated from packages/core/templates/08-auto.json by tools/sync_templates.mjs.
// Do not edit by hand; run `pnpm templates:sync` after template changes.
export const template08Auto: unknown = {
  version: 2,
  ruleGroups: [
    {
      id: '08-auto-g1',
      accountId: '',
      parentId: null,
      position: 1,
      kind: 'manual',
      name: '汽车评测',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '新车测评',
        },
        {
          field: 'tag',
          keyword: '用车体验',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '08-auto-g1-1',
          accountId: '',
          parentId: '08-auto-g1',
          position: 1,
          kind: 'manual',
          name: '新车测评',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '测评',
            },
            {
              field: 'tag',
              keyword: '新车',
            },
          ],
          aiPrompt: null,
          fixtures: ['这个评测讲得好客观！落地价大概多少呀？🚗', '保养成本高吗？💕', '收藏了，正好在选车～'],
          attachment: null,
          children: [],
        },
        {
          id: '08-auto-g1-2',
          accountId: '',
          parentId: '08-auto-g1',
          position: 2,
          kind: 'manual',
          name: '用车体验',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '用车',
            },
            {
              field: 'tag',
              keyword: '油耗',
            },
          ],
          aiPrompt: null,
          fixtures: ['实际油耗多少呀？市区通勤合适吗？⛽', '开起来噪音大吗？💕', '已收藏，谢谢分享～'],
          attachment: null,
          children: [],
        },
      ],
    },
    {
      id: '08-auto-g2',
      accountId: '',
      parentId: null,
      position: 2,
      kind: 'manual',
      name: '用车技巧',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '养护技巧',
        },
        {
          field: 'tag',
          keyword: '驾驶安全',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '08-auto-g2-1',
          accountId: '',
          parentId: '08-auto-g2',
          position: 1,
          kind: 'manual',
          name: '养护技巧',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '保养',
            },
            {
              field: 'tag',
              keyword: '养护',
            },
          ],
          aiPrompt: null,
          fixtures: ['这个保养技巧实用！多久做一次呀？🔧', '自己动手难吗？💕', '收藏了，下次保养试试～'],
          attachment: null,
          children: [],
        },
        {
          id: '08-auto-g2-2',
          accountId: '',
          parentId: '08-auto-g2',
          position: 2,
          kind: 'manual',
          name: '驾驶安全',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '驾驶',
            },
            {
              field: 'tag',
              keyword: '安全',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '这个安全细节很多人忽略，学到了！🛡️',
            '雨天开车有什么要注意的吗？',
            '已收藏，转给家人看看💕',
          ],
          attachment: null,
          children: [],
        },
      ],
    },
  ],
  blockKeywords: ['事故车', '问题车', '召回'],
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
