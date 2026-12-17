// Generated from packages/core/templates/02-beauty.json by tools/sync_templates.mjs.
// Do not edit by hand; run `pnpm templates:sync` after template changes.
export const template02Beauty: unknown = {
  version: 2,
  ruleGroups: [
    {
      id: '02-beauty-g1',
      accountId: '',
      parentId: null,
      position: 1,
      kind: 'manual',
      name: '美妆教程',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '底妆遮瑕',
        },
        {
          field: 'tag',
          keyword: '眼妆唇妆',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '02-beauty-g1-1',
          accountId: '',
          parentId: '02-beauty-g1',
          position: 1,
          kind: 'manual',
          name: '底妆遮瑕',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '底妆',
            },
            {
              field: 'tag',
              keyword: '遮瑕',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '这个底妆好自然！用的什么色号呀？💄',
            '遮瑕效果看着不错，干皮能用吗？',
            '收藏了！明天就照着试试✨',
          ],
          attachment: null,
          children: [],
        },
        {
          id: '02-beauty-g1-2',
          accountId: '',
          parentId: '02-beauty-g1',
          position: 2,
          kind: 'manual',
          name: '眼妆唇妆',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '眼妆',
            },
            {
              field: 'tag',
              keyword: '口红',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '眼影配色好温柔！是哪个系列呀？👀',
            '这个唇色太显白了，求个链接～',
            '已收藏，下次出门就照这个画💋',
          ],
          attachment: null,
          children: [],
        },
      ],
    },
    {
      id: '02-beauty-g2',
      accountId: '',
      parentId: null,
      position: 2,
      kind: 'manual',
      name: '护肤分享',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '精华面霜',
        },
        {
          field: 'tag',
          keyword: '清洁防晒',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '02-beauty-g2-1',
          accountId: '',
          parentId: '02-beauty-g2',
          position: 1,
          kind: 'manual',
          name: '精华面霜',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '精华',
            },
            {
              field: 'tag',
              keyword: '面霜',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '这个精华质地看着好清爽，油皮能用吗？🧴',
            '面霜保湿效果怎么样呀？💕',
            '收藏了，换季正好需要～',
          ],
          attachment: null,
          children: [],
        },
        {
          id: '02-beauty-g2-2',
          accountId: '',
          parentId: '02-beauty-g2',
          position: 2,
          kind: 'manual',
          name: '清洁防晒',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '清洁',
            },
            {
              field: 'tag',
              keyword: '防晒',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '这个洗面奶洗完会紧绷吗？🫧',
            '防晒是物理还是化学的呀？夏天正好需要☀️',
            '已收藏，谢谢分享～',
          ],
          attachment: null,
          children: [],
        },
      ],
    },
  ],
  blockKeywords: ['代购', '假货', '三无'],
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
