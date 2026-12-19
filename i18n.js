// Language is a viewer preference. No localized strings are written into a board.
const preference = 'reference-board.language';
function chooseLanguage() {
  if (typeof window === 'undefined' || !window.location) {
    return globalThis.process?.env?.MOODBOARD_LANG === 'en' ? 'en' : 'zh';
  }
  const query = new URLSearchParams(location.search).get('lang');
  if (query === 'zh' || query === 'en') return query;
  try {
    const saved = localStorage.getItem(preference);
    if (saved === 'zh' || saved === 'en') return saved;
  } catch { /* Storage can be disabled. URL selection still works. */ }
  return /^zh\b/i.test(navigator.language) ? 'zh' : 'en';
}

export const language = chooseLanguage();
export const isEnglish = language === 'en';
export const t = (zh, en) => isEnglish ? en : zh;

export function switchLanguage() {
  const next = t('en', 'zh');
  try { localStorage.setItem(preference, next); } catch { /* URL fallback */ }
  const url = new URL(location.href);
  url.searchParams.set('lang', next);
  location.replace(url);
}

export function boardURL(id) {
  const url = new URL('/b/' + encodeURIComponent(id) + '/', location.origin);
  if (new URLSearchParams(location.search).has('lang')) url.searchParams.set('lang', language);
  return url.pathname + url.search;
}

const interfaceText = {
  'RefPaper · 参考画板': 'RefPaper · Reference board',
  '参考画板': 'Reference board', '画板': 'Canvas', '查看画板': 'Views', '未命名画板': 'Untitled board',
  '切换画板': 'Boards', '新建或打开画板、查看保存状态、纸页归位': 'Manage boards, check save status or reset panels',
  '自由摆放与标注': 'Arrange and annotate images', '印样': 'Proofs', '按组看印样与已选取舍': 'Review prints and choices by group',
  '词库': 'Index', '浏览完整词库与参考图': 'Explore tags and examples', '在组说明中引用选中的图片': 'Link selected images in a group note',
  '写组说明': 'Group note', '逐张备注': 'Note on each', '把相同的备注分别写到每张图下面': 'Add this note to each selected image',
  '删除': 'Delete', '灯箱': 'Lightbox', '查看原图，选中多张并排比较（空格）': 'Compare originals side by side (Space)',
  '导出简报': 'Export brief', '预览和下载含图的 HTML 创作简报': 'Preview and save the brief with images', '导出创作简报': 'Export brief',
  '自由画布，可拖放图片': 'Canvas. Drop images here', '开始创作': 'Get started',
  '＋ 新建参考组': '+ New group', '＋ 添加图片': '+ Add images',
  '创作设定': 'Project', '全局设置': 'Board settings', '画板名称': 'Board name',
  '创作目标': 'Goal', '这次想做什么？': 'What are you making?',
  '整体方向': 'Direction', '希望作品传达什么感觉？': 'How should it feel?',
  '全局约束': 'Constraints', '必须保留或避开的内容': 'What must stay or be avoided?',
  '图片资料库': 'Image library', '资料库': 'Library', '导入图片': 'Import images', '＋ 导入': '+ Import',
  '搜索图片': 'Search images', '搜索资料库': 'Search library', '创作语境': 'Context', '通用': 'General',
  '回到通用选词': 'Use general tags', '标签词库': 'Tag index', '分组印样': 'Group proofs',
  '点照片看原图　·　Shift 多选后按空格并排　·　点图号回到卡片': 'Click a print to view it · Shift-select and press Space to compare · Click a number to find its card',
  '画布缩放': 'Zoom', '缩小': 'Zoom out', '放大': 'Zoom in', '回到初始视图': 'Reset view', '适应画布': 'Fit to view',
  '我的画板': 'My boards', '关闭画板列表': 'Close board list', '正在连接': 'Connecting…',
  '返回画板，恢复所有纸页的位置和展开状态': 'Return to the board and reset all panel positions',
  '纸页归位': 'Reset panels', '新建画板': 'New board', '画板名称（可留空）': 'Board name (optional)',
  '新建': 'Create', '最近打开': 'Recent boards', '打开其他存档': 'Open another board', '选择 board.json 文件…': 'Browse for board.json…',
  '粘贴存档文件夹或 board.json 的路径': 'Path to a folder or board.json', '打开': 'Open',
  '点标签': 'Click to', '借用': 'Take', '再点': 'again to', '避开': 'Avoid', '第三次清除': 'then clear',
};

// Only localize the static shell, before any user-authored content is inserted.
export function localizeShell() {
  if (!isEnglish) return;
  document.documentElement.lang = 'en';
  const translate = value => Object.hasOwn(interfaceText, value) ? interfaceText[value] : value;
  for (const root of [document, document.getElementById('tag-key').content]) {
    const text = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node; (node = text.nextNode());) {
      const label = node.data.trim();
      if (label && Object.hasOwn(interfaceText, label)) node.data = node.data.replace(label, translate(label));
    }
    for (const el of root.querySelectorAll('[title],[aria-label],[placeholder]')) {
      for (const name of ['title', 'aria-label', 'placeholder']) {
        if (el.hasAttribute(name)) el.setAttribute(name, translate(el.getAttribute(name)));
      }
    }
  }
  const exportButton = document.getElementById('export-board');
  const description = document.createElement('span');
  description.textContent = 'brief';
  exportButton.replaceChildren('Export', description);
  const button = document.getElementById('language');
  button.lang = 'zh-CN';
  button.textContent = '中文';
  button.setAttribute('aria-label', button.title = '切换至中文');
}
