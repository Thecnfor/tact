// Generated from packages/core/templates/05-education.json by tools/sync_templates.mjs.
// Do not edit by hand; run `pnpm templates:sync` after template changes.
export const template05Education: unknown = {
  version: 2,
  ruleGroups: [
    {
      id: '05-education-g1',
      accountId: '',
      parentId: null,
      position: 1,
      kind: 'manual',
      name: '学习方法',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '备考技巧',
        },
        {
          field: 'tag',
          keyword: '学习习惯',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '05-education-g1-1',
          accountId: '',
          parentId: '05-education-g1',
          position: 1,
          kind: 'manual',
          name: '备考技巧',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '备考',
            },
            {
              field: 'tag',
              keyword: '考试',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '这个方法好实用！适合基础差的人吗？📚',
            '时间怎么分配比较合理呀？💕',
            '收藏了，正好在备考～',
          ],
          attachment: null,
          children: [],
        },
        {
          id: '05-education-g1-2',
          accountId: '',
          parentId: '05-education-g1',
          position: 2,
          kind: 'manual',
          name: '学习习惯',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '笔记',
            },
            {
              field: 'tag',
              keyword: '习惯',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '笔记方法讲得好清楚！用什么本子呀？✏️',
            '每天坚持多久比较合适？',
            '已收藏，从今天开始试试✨',
          ],
          attachment: null,
          children: [],
        },
      ],
    },
    {
      id: '05-education-g2',
      accountId: '',
      parentId: null,
      position: 2,
      kind: 'manual',
      name: '技能提升',
      relation: 'or',
      matchers: [
        {
          field: 'tag',
          keyword: '办公技能',
        },
        {
          field: 'tag',
          keyword: '语言学习',
        },
      ],
      aiPrompt: null,
      fixtures: [],
      attachment: null,
      children: [
        {
          id: '05-education-g2-1',
          accountId: '',
          parentId: '05-education-g2',
          position: 1,
          kind: 'manual',
          name: '办公技能',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '办公',
            },
            {
              field: 'tag',
              keyword: 'Excel',
            },
          ],
          aiPrompt: null,
          fixtures: [
            '这个技巧太省时间了！有进阶教程吗？💻',
            '函数那部分能再讲细一点吗？💕',
            '收藏了，明天上班就用～',
          ],
          attachment: null,
          children: [],
        },
        {
          id: '05-education-g2-2',
          accountId: '',
          parentId: '05-education-g2',
          position: 2,
          kind: 'manual',
          name: '语言学习',
          relation: 'or',
          matchers: [
            {
              field: 'tag',
              keyword: '英语',
            },
            {
              field: 'tag',
              keyword: '口语',
            },
          ],
          aiPrompt: null,
          fixtures: ['口语练习有什么好方法吗？🗣️', '每天练多久能看到效果呀？', '已收藏，坚持打卡💪'],
          attachment: null,
          children: [],
        },
      ],
    },
  ],
  blockKeywords: ['骗子', '交钱', '割韭菜'],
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
