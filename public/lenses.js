import { isEnglish, t } from './i18n.js';
import { terms, sources } from './vocabulary-en.js';
import { additionalGuides, categories, contextLabel, contextHint, contextPresets } from './vocabulary.js';

// Groups and cards use the same reference vocabulary.
const compositionBook = '阿恩海姆《中心的力量》';

const guides = new Map([
  ['构图', {
    instruction: '找出视线先落在哪里，又被引向哪里。用主体与画框的比例、元素之间的间距和留白，描述换个画幅仍能成立的布局关系。',
    source: { title: compositionBook, note: '形状的位置和大小会改变整幅画面的视觉重心。' },
  }],
  ['光线', {
    instruction: '从亮面、暗面和投影判断来光方向与光线软硬，找出决定主体轮廓或空间层次的明暗关系。',
  }],
  ['配色', {
    instruction: '结合颜色的面积和位置，辨认哪些颜色定下整体基调，哪些颜色借局部对比吸引视线。把关键颜色和它在画面中承担的作用一起提取。',
  }],
  ['空间关系', {
    instruction: '依据遮挡、接触、相对大小和间距判断元素的位置，把关键的前后、远近或相邻关系说清楚。',
  }],
  ['角色', {
    instruction: '从剪影、身体比例、姿态或装束中，找出最能辨认角色的特征，概括这些特征怎样共同构成角色造型。',
  }],
  ['特效', {
    instruction: '辨认特效的形态、边缘和作用范围。画面中有方向或运动线索时，说明它们如何表现力量或变化。',
  }],
  ['视觉张力', {
    instruction: '找出画面中彼此牵制的要素。设想移开或减弱其中一项，判断紧张感会怎样变化，据此提炼换掉具体内容后仍能成立的关系。',
    source: { title: compositionBook, note: '形状偏离平衡位置时，即使静止，也可能让人感到一股拉力。' },
  }],
  ['语境关系', {
    instruction: '结合元素通常的用途或含义，分析它与当前场合、周围事物的组合怎样强化或改变了它的意味。',
  }],
  ['表达态度', {
    instruction: '从画面强调或淡化的细节，判断作品以怎样的口吻呈现题材。设想同一题材换一种口吻，指出哪些处理必须随之改变。区分这种叙述姿态与观者的情绪反应。',
  }],
  ['空间逻辑', {
    instruction: '沿可见的边界、开口和连续表面，归纳空间怎样分隔或连通。指出支撑这条规则的具体位置。',
    source: { title: '埃利亚松《Riverbed》', note: '建筑划出的边界和脚下的地形，可以分别引导人怎样穿过同一空间。' },
  }],
  ['行为逻辑', {
    instruction: '依据可见的动作、朝向和注意对象，判断主体怎样回应彼此或周围环境，提炼其中的行为关系。',
  }],
  ['材料与物性', {
    instruction: '从纹理、反光、接触或形变处，选出最能显出质地的局部。描述其中可见的特征，以及特征的尺度或强弱怎样传达软硬、粗细或重量感。',
  }],
  ['时间结构', {
    instruction: '从动作、痕迹或重复出现的形态中提取时间线索，说明画面怎样呈现停顿、延续或先后关系。',
  }],
  ['观看方式', {
    instruction: '从视点、取景边界和遮挡判断观者与场景的位置关系，说明这个位置让哪些信息显露、哪些信息隐去。',
  }],
  ['媒介语言', {
    instruction: '指出制作或呈现方式留下的一处可见痕迹。设想同样的内容改用另一种方式呈现，辨认会随之消失的观感，再描述形成这种观感的条件。',
  }],
].map(([aspect, guide]) => {
  if (!isEnglish) return [aspect, guide];
  const translated = { instruction: terms.get(aspect)[1] };
  if (guide.source) translated.source = sources.get(aspect);
  return [aspect, translated];
}));

export const commonAspects = [...guides.keys()];
export const allAspects = categories.flatMap(category => category.aspects);
export function isPreset(aspect) { return guides.has(aspect) || additionalGuides.has(aspect); }
export function aspectGuide(aspect, contexts = []) {
  const guide = guides.get(aspect) ?? additionalGuides.get(aspect);
  if (!guide || !contexts.length) return guide;
  const extra = contexts.flatMap(name => {
    const hint = contextHint(aspect, name);
    return hint ? [contextLabel(name) + t('　', ' — ') + hint] : [];
  });
  return extra.length ? { ...guide, instruction: [guide.instruction, ...extra].join('\n') } : guide;
}

export function vocabularyOf(board) {
  return board?.vocabulary ?? { contexts: [], favorites: [...commonAspects], custom: [] };
}

export function suggestedAspects(contexts) {
  if (!contexts.length) return [...commonAspects];
  const included = new Set(contextPresets.filter(c => contexts.includes(c.name)).flatMap(c => c.aspects));
  return allAspects.filter(word => included.has(word));
}

export function guideAttribution(guide) {
  return guide?.source ? guide.source.note + t('（', ' (') + guide.source.title + t('）', ')') : '';
}

const aspectLabels = new Map([['角色', '角色设计'], ['特效', '特效表现']]);
const existingDisplayNames = new Set(aspectLabels.values());

const englishKeys = new Map(Array.from(terms, ([key, [label]]) => [label.toLowerCase(), key]));

export function canonicalLabel(aspect) {
  // Legacy custom dimensions can have the same raw name as a newer display label.
  if (existingDisplayNames.has(aspect)) return '自定·' + aspect;
  return aspectLabels.get(aspect) ?? aspect;
}

export function aspectLabel(aspect) {
  if (!isEnglish) return canonicalLabel(aspect);
  if (terms.has(aspect)) return terms.get(aspect)[0];
  if (existingDisplayNames.has(aspect) || englishKeys.has(aspect?.toLowerCase())) return 'Custom · ' + aspect;
  return aspect;
}

export function objectAspects(item, vocabulary) {
  return [...new Set([
    ...(vocabulary?.favorites ?? commonAspects),
    ...(item.customAspects ?? []).filter(word => !isPreset(word)),
    ...(item.decisions ?? []).map(decision => decision.aspect),
  ])];
}

export function groupedAspects(words) {
  const remaining = new Set(words);
  const sections = [];
  for (const { name, short, aspects } of categories) {
    const present = aspects.filter(word => remaining.delete(word));
    if (present.length) sections.push({ name, short, aspects: present });
  }
  if (remaining.size) sections.push({ name: t('自定义', 'Custom tags'), short: t('自定', 'Custom'), aspects: [...remaining] });
  return sections;
}

export function boardCustomAspects(board) {
  const names = new Set(board.vocabulary?.custom);
  for (const item of [...board.cards, ...board.pools.map(pool => pool.referenceTags).filter(Boolean)]) {
    for (const aspect of item.customAspects ?? []) names.add(aspect);
    for (const { aspect } of item.decisions ?? []) names.add(aspect);
  }
  return [...names].filter(aspect => !isPreset(aspect));
}

// Walk from the object's parent upwards so the nearest explicit choice wins.
export function inheritedAspects(pools, parentId) {
  const byId = new Map(pools.map(pool => [pool.id, pool]));
  const result = new Map(), seen = new Set();
  let group = byId.get(parentId);
  while (group && !seen.has(group.id)) {
    seen.add(group.id);
    for (const decision of group.referenceTags?.decisions ?? []) {
      if (!result.has(decision.aspect) && (decision.mode === 'take' || decision.mode === 'avoid')) {
        result.set(decision.aspect, { group, decision });
      }
    }
    group = byId.get(group.parentId);
  }
  return result;
}

export function resolveAspectInput(item, input) {
  const name = input.trim();
  return objectAspects(item).find(aspect => aspectLabel(aspect) === name) ??
    (isEnglish ? englishKeys.get(name.toLowerCase()) : undefined) ?? name;
}

export function cardObservationTags(card) {
  const choices = new Set((card.decisions ?? []).map(choice => choice.aspect));
  return [...new Set(card.tags ?? [])].filter(tag => !choices.has(tag));
}
