import { t } from './i18n.js';
import { allAspects, aspectGuide, aspectLabel, inheritedAspects, vocabularyOf } from './lenses.js';
import { categories, contextHint, contextPresets, contextLabel } from './vocabulary.js';
import { annotationLabels } from './reference-files.js';

// Keep each placement of a shared original separate. A group hit, unlike a
// card hit, names the source of a choice, never each descendant of that source.
export function referencesForWord(board, word) {
  const choice = decisions => decisions?.find(d =>
    d.aspect === word && (d.mode === 'take' || d.mode === 'avoid'));
  const pools = [], cards = [], inherited = new Map();
  for (const pool of board.pools) {
    const explicit = choice(pool.referenceTags?.decisions);
    if (explicit) pools.push({ pool, mode: explicit.mode });
  }
  for (const card of board.cards) {
    const explicit = choice(card.decisions);
    if (explicit) {
      cards.push({ card, mode: explicit.mode, sourcePoolId: null });
      continue;
    }
    if (!inherited.has(card.poolId)) {
      inherited.set(card.poolId, inheritedAspects(board.pools, card.poolId).get(word));
    }
    const source = inherited.get(card.poolId);
    if (source) cards.push({ card, mode: source.decision.mode, sourcePoolId: source.group.id });
  }
  return { cards, pools };
}

// Cross-references follow useful changes of viewpoint, including connections
// across categories. Revisiting an entry must not depend on active favorites.
const related = new Map(Object.entries({
  形态语言: ['轮廓与剪影', '结构关系', '图形语言'],
  轮廓与剪影: ['形态语言', '明暗关系', '识别特征'],
  比例尺度: ['结构关系', '尺度感', '视觉张力'],
  结构关系: ['比例尺度', '模块关系', '制作工艺'],
  细节密度: ['视觉层级', '疏密与留白', '完成度'],

  构图: ['视觉层级', '空间关系', '视觉张力'],
  版式: ['文字编排', '疏密与留白', '模块关系'],
  视觉层级: ['明暗关系', '细节密度', '阅读路径'],
  节奏与重复: ['疏密与留白', '时间结构', '规则与变体'],
  疏密与留白: ['节奏与重复', '版式', '细节密度'],
  视觉张力: ['构图', '比例尺度', '语境关系'],

  配色: ['明暗关系', '光线', '情绪基调'],
  光线: ['明暗关系', '空间氛围', '材料与物性'],
  明暗关系: ['光线', '视觉层级', '轮廓与剪影'],
  材料与物性: ['表面质感', '制作工艺', '使用痕迹'],
  表面质感: ['材料与物性', '成像特征', '笔触与线条'],
  空间氛围: ['光线', '尺度感', '情绪基调'],

  字体语言: ['文字编排', '笔触与线条', '识别特征'],
  文字编排: ['字体语言', '版式', '阅读路径'],
  图文关系: ['文字编排', '阅读路径', '构图'],
  图形语言: ['形态语言', '符号系统', '笔触与线条'],
  符号系统: ['图形语言', '信息组织', '象征与隐喻'],
  信息组织: ['视觉层级', '阅读路径', '模块关系'],
  阅读路径: ['视觉层级', '图文关系', '观看方式'],

  空间关系: ['空间逻辑', '比例尺度', '构图'],
  空间逻辑: ['空间关系', '空间序列', '行为逻辑'],
  尺度感: ['比例尺度', '观看方式', '空间氛围'],
  空间序列: ['空间逻辑', '节奏与重复', '观看方式'],
  场所特征: ['使用痕迹', '语境关系', '空间氛围'],
  观看方式: ['空间序列', '构图', '媒介语言'],

  时间结构: ['节奏与重复', '状态变化', '叙事方式'],
  行为逻辑: ['空间逻辑', '运动语言', '语境关系'],
  运动语言: ['时间结构', '行为逻辑', '特效'],
  状态变化: ['时间结构', '交互反馈', '规则与变体'],
  交互反馈: ['状态变化', '运动语言', '符号系统'],
  使用痕迹: ['材料与物性', '行为逻辑', '叙事方式'],

  媒介语言: ['成像特征', '制作工艺', '表面质感', '完成度'],
  制作工艺: ['材料与物性', '结构关系', '媒介语言'],
  笔触与线条: ['图形语言', '表面质感', '完成度'],
  成像特征: ['媒介语言', '光线', '表面质感'],
  完成度: ['细节密度', '笔触与线条', '表达态度'],

  语境关系: ['场所特征', '行为逻辑', '概念逻辑'],
  表达态度: ['情绪基调', '叙事方式', '观看方式'],
  情绪基调: ['表达态度', '配色', '空间氛围'],
  叙事方式: ['时间结构', '观看方式', '表达态度'],
  象征与隐喻: ['语境关系', '视觉母题', '符号系统'],
  概念逻辑: ['语境关系', '规则与变体', '象征与隐喻'],

  设计一致性: ['规则与变体', '识别特征', '图形语言'],
  规则与变体: ['设计一致性', '模块关系', '概念逻辑'],
  模块关系: ['结构关系', '版式', '信息组织'],
  视觉母题: ['节奏与重复', '象征与隐喻', '识别特征'],
  识别特征: ['视觉母题', '轮廓与剪影', '符号系统'],

  角色: ['轮廓与剪影', '比例尺度', '行为逻辑'],
  特效: ['运动语言', '光线', '交互反馈'],
}));

export function relatedWords(word) {
  return [...(related.get(word) ?? [])];
}

function el(tag, cls, text) {
  const node = document.createElement(tag);
  node.className = 'study-' + cls;
  if (text) node.textContent = text;
  return node;
}

function button(cls, text, action, title) {
  const btn = el('button', cls, text);
  btn.type = 'button';
  btn.onclick = action;
  if (title) {
    btn.title = title;
    btn.setAttribute('aria-label', title);
  }
  return btn;
}

const modeName = mode => mode === 'take' ? t('借用', 'Take') : t('避开', 'Avoid');

function hintsFor(word, contexts) {
  const names = contexts.length ? contexts : contextPresets.map(context => context.name);
  const hints = names.map(name => [name, contextHint(word, name)]).filter(([, hint]) => hint);
  return contexts.length ? hints : hints.slice(0, 2);
}

function studyRefs(board, word) {
  const { pools, cards } = referencesForWord(board, word);
  const assets = new Map((board.assets ?? []).map(asset => [asset.id, asset]));
  const titles = new Map(board.pools.map((pool, i) => [pool.id, pool.title?.trim() || t('未命名组 ', 'Untitled group ') + (i + 1)]));
  const labels = annotationLabels(board.cards, board.pools);
  return {
    groups: pools.map(({pool, mode}) => ({id: pool.id, mode, name: titles.get(pool.id)})),
    pictures: cards.map(({card, mode, sourcePoolId}) => ({
      id: card.id, mode, url: assets.get(card.assetId)?.url,
      label: labels.get(card.id).label, group: titles.get(card.poolId),
      origin: sourcePoolId === null ? '' : titles.get(sourcePoolId),
    })),
  };
}

export function createWordStudy(root, { onWord, onLocate, onView, onGroup, onFavorite }) {
  let key, current, pin;
  root.setAttribute('aria-label', t('词条详情', 'Tag details'));

  function drawReferences({ groups, pictures }) {
    const section = el('section', 'refs');
    const head = el('h4', 'ref-title', t('本板参考', 'On this board'));
    const count = pictures.filter(pic => pic.mode === 'take').length;
    head.append(el('span', 'take', t('借用 ', 'Take ') + count), el('span', 'avoid', t('避开 ', 'Avoid ') + (pictures.length - count)));
    head.title = t('按卡片计数，包含沿用参考组取舍的图片', 'Counts cards, including choices inherited from groups');
    section.append(head);
    if (groups.length) {
      const row = el('div', 'groups');
      for (const {id, name, mode} of groups) {
        const link = button('group', name + ' ↗', () => onGroup(id), t('定位参考组「' + name + '」', 'Find group “' + name + '”'));
        link.prepend(el('span', mode, t('本组', 'Group · ') + modeName(mode)));
        row.append(link);
      }
      section.append(row);
    }
    if (!pictures.length) {
      if (!groups.length) section.append(el('p', 'empty', t('在参考组或图片上圈选、划掉这个词后，可以在这里对照原图。', 'Mark a group or image with this tag to compare references here.')));
      return section;
    }
    const gallery = el('div', 'photos');
    for (const {id, url, label, mode, group, origin} of pictures) {
      const figure = el('figure', 'print');
      const where = origin ? t('沿用「' + origin + '」', 'From “' + origin + '”') : t('本图', 'This image');
      const title = [label, group, modeName(mode), where].filter(Boolean).join(' · ');
      if (url) {
        const view = button('view', '', () => onView(id), t('灯箱查看 · ', 'Lightbox · ') + title);
        const img = el('img', 'photo');
        img.alt = label;
        img.draggable = false;
        img.loading = 'lazy';
        img.src = url;
        view.append(img);
        figure.append(view);
      }
      const caption = el('figcaption', 'caption');
      const locate = button('locate', label + ' ↗', () => onLocate(id), t('定位卡片 · ', 'Find card · ') + title);
      const mark = el('span', mode, modeName(mode) + (origin ? t(' · 沿用组', ' · Group') : t(' · 本图', ' · Image')));
      mark.title = title;
      caption.append(locate, mark);
      figure.append(caption);
      gallery.append(figure);
    }
    section.append(gallery);
    return section;
  }

  function render(board, word) {
    if (!word) return clear();
    const { contexts, favorites } = vocabularyOf(board);
    const refs = studyRefs(board, word);
    const name = aspectLabel(word);
    const hints = hintsFor(word, contexts);
    const signature = JSON.stringify([word, refs, !!contexts.length, hints]);
    if (key !== signature) {
      const selected = root.contains(document.activeElement) && document.activeElement.classList.contains('study-related');
      const category = categories.find(c => c.aspects.includes(word));
      const catalog = category ? category.name + t('　/　', ' / ') + String(allAspects.indexOf(word) + 1).padStart(2, '0') : t('自定义标签', 'Custom tag');
      const heading = el('div', 'heading');
      pin = button('pin', '', () => onFavorite(word));
      heading.append(el('span', 'category', catalog), pin);
      const title = el('h3', 'title', name);
      title.tabIndex = -1;
      root.replaceChildren(heading, title);
      const guide = aspectGuide(word);
      if (guide) root.append(el('p', 'guide', guide.instruction));
      const related = relatedWords(word);
      if (related.length) {
        const links = el('div', 'links');
        links.append(el('h4', 'subheading', t('相关词', 'Related')));
        for (const other of related) {
          links.append(button('related', aspectLabel(other), () => onWord(other)));
        }
        root.append(links);
      }
      root.append(drawReferences(refs));
      if (hints.length) {
        const list = el('section', 'hints');
        list.append(el('h4', 'subheading', contexts.length ? t('当前语境', 'Current context') : t('语境示例', 'In context')));
        for (const [context, hint] of hints) {
          const line = el('p', 'hint', hint);
          line.prepend(el('strong', 'context', contextLabel(context)));
          list.append(line);
        }
        root.append(list);
      }
      if (current !== word) root.scrollTop = 0;
      if (selected) title.focus({preventScroll: true});
      current = word;
      key = signature;
    }
    const favorite = favorites.includes(word);
    pin.textContent = favorite ? t('− 移出常用', '− Unfavorite') : t('＋ 加入常用', '＋ Favorite');
    pin.title = (favorite ? t('移出画板常用，保留已有取舍', 'Remove from favorites and keep existing choices') : t('加入这张画板的常用标签', 'Add to favorites on this board'));
  }
  function clear() {
    root.replaceChildren();
    key = current = pin = null;
  }
  return { render, clear };
}
