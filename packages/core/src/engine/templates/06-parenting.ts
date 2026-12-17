// Generated from packages/core/templates/06-parenting.json by tools/sync_templates.mjs.
// Do not edit by hand; run `pnpm templates:sync` after template changes.
export const template06Parenting: unknown = {
  version: 2,
  ruleGroups: [
    {
      id: '06-parenting-g1',
      accountId: '',
      parentId: null,
      position: 1,
      kind: 'manual',
      name: '育儿知识',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '喂养护理',
        },
        {
          field: 'tag',
          keyword: '早教启蒙',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '06-parenting-g1-1',
          accountId: '',
          parentId: '06-parenting-g1',
          position: 1,
          kind: 'manual',
          name: '喂养护理',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '喂养',
            },
            {
              field: 'tag',
              keyword: '辅食',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '这个辅食做法好简单！几个月可以吃呀？🍼',
            '宝宝不爱吃怎么办？💕',
            '收藏了，明天就试试～',
          ],
          attachment: null,
          children: [],
        },
        {
          id: '06-parenting-g1-2',
          accountId: '',
          parentId: '06-parenting-g1',
          position: 2,
          kind: 'manual',
          name: '早教启蒙',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '早教',
            },
            {
              field: 'tag',
              keyword: '绘本',
            },
          ],
          aiPrompt: null,
          fixtures: ['这本绘本适合几岁看呀？📖', '每天读多久比较合适呢？', '已收藏，正好想给娃买书💕'],
          attachment: null,
          children: [],
        },
      ],
    },
    {
      id: '06-parenting-g2',
      accountId: '',
      parentId: null,
      position: 2,
      kind: 'manual',
      name: '母婴好物',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '出行用品',
        },
        {
          field: 'tag',
          keyword: '居家用品',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '06-parenting-g2-1',
          accountId: '',
          parentId: '06-parenting-g2',
          position: 1,
          kind: 'manual',
          name: '出行用品',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '推车',
            },
            {
              field: 'tag',
              keyword: '出行',
            },
          ],
          aiPrompt: null,
          fixtures: ['这个推车收起来方便吗？🚼', '一个人带娃出门好操作吗？💕', '收藏了，正好在挑推车～'],
          attachment: null,
          children: [],
        },
        {
          id: '06-parenting-g2-2',
          accountId: '',
          parentId: '06-parenting-g2',
          position: 2,
          kind: 'manual',
          name: '居家用品',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '婴儿床',
            },
            {
              field: 'tag',
              keyword: '用品',
            },
          ],
          aiPrompt: null,
          fixtures: ['这个材质安全吗？有检测报告吗？🧸', '用到几岁比较合适呀？', '已收藏，谢谢分享✨'],
          attachment: null,
          children: [],
        },
      ],
    },
  ],
  blockKeywords: ['三无', '不合格', '有毒'],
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
