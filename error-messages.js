import { isEnglish } from './i18n.js';

// The local service also serves the CLI. Translate its diagnostics at the
// browser boundary so different windows can use different languages.
const messages = {
  '需要 application/json': 'Send the request as application/json.',
  '请求内容过大': 'The request is too large.',
  '无法读取 JSON': 'Could not read the JSON data.',
  '文件不存在': 'File not found.',
  '本地画板仅接受本机访问': 'Open this board on the computer running RefPaper.',
  '请在本地画板中操作': 'Make this change in the local board window.',
  '已有一个选择存档的窗口打开': 'A file picker is already open.',
  '接口不存在': 'Endpoint not found.',
  '画板操作未保存，请检查数据目录或重试。': 'Could not save this change. Check the data folder or try again.',

  // Board picker, saved files and recovery.
  '请粘贴存档目录或 board.json 的完整路径。': 'Paste the full path to the board folder or board.json.',
  '未能打开文件选择窗口。可以粘贴存档目录或 board.json 的完整路径。': 'Could not open the file picker. Paste the full path to the board folder or board.json.',
  '另一个画板服务正在使用这份存档，请先关闭那个服务。': 'Another instance of RefPaper is using this board. Close that instance first.',
  '请选择画板存档。': 'Choose a saved board.',
  '请输入存档文件夹或 board.json 的完整路径。': 'Enter the full path to the board folder or board.json.',
  '找不到这个存档路径。': 'Board path not found.',
  '请选择存档目录里的 board.json 文件。': 'Choose board.json in the board folder.',
  '无效的画板列表': 'Invalid board list.',
  '无效的上次打开画板': 'The last board entry is invalid.',
  '画板列表已从备份恢复。': 'Restored the board list from a backup.',
  '画板列表损坏，已找回本机存档。其他目录里的存档可以按路径打开。': 'Recovered local boards after the board list was damaged. Open boards in other folders by pasting their paths.',
  '找不到这份存档的目录。': 'Board folder not found.',
  '画板存档无法读取，请检查 board.json 及其备份。': 'Could not read this board. Check board.json and its backup.',
  '找不到这份画板存档。': 'Saved board not found.',
  '画板名称无效，最多可输入 240 个字符。': 'Enter a board name of up to 240 characters.',
  '请选择一份已有画板存档。': 'Choose an existing board.',
  '这个目录里找不到画板存档 board.json。': 'Could not find board.json in this folder.',
  '无效的画板文件': 'Invalid board file.',
  '存档中的原图记录无效，请检查 board.json。': 'This board has an invalid image entry. Check board.json.',
  '无法读取这份画板存档，请检查 board.json。': 'Could not read this board. Check board.json.',
  '缺少这份存档的原图。请将配套的 assets 文件夹和 board.json 放在一起。': 'Original images are missing. Put the matching assets folder next to board.json.',

  // Importing and downloading images.
  '未识别的图片格式。可复制图片并粘贴，或拖入 PNG、JPEG、WebP 等图片。': 'Unknown image format. Paste the image or drag in a PNG, JPEG or WebP file.',
  '缺少图片': 'No image provided.',
  '缺少图片内容': 'Image data is missing.',
  '需要 base64 图片': 'Provide a base64-encoded image.',
  '图片为空或超过 32 MB': 'The image is empty or larger than 32 MB.',
  '图片超过 32 MB': 'The image is larger than 32 MB.',
  'Pinterest 返回的页面过大。': 'The Pinterest page is too large to load.',
  '无效的 Pinterest 响应': 'Invalid response from Pinterest.',
  'Pinterest 未提供这张 Pin 的公开图片。可以在网页上复制图片，再粘贴到画板。': 'No public image is available for this Pin. Copy the image from Pinterest and paste it on the board.',
  '请拖入公开的 HTTP(S) 图片': 'Drag in a public image with an HTTP or HTTPS address.',
  '请直接拖入本地文件，或使用公开图片网址': 'Drag in a local file or use a public image URL.',
  '网站未提供此图片。请复制图片后粘贴，或拖入本地文件。': 'The site did not provide the image. Paste the image or drag in a local file.',
  '这是网页链接。请复制图片后粘贴，或拖入本地文件。': 'This link opens a web page. Paste the image or drag in a local file.',
  '图片重定向过多。请复制图片后粘贴。': 'Too many redirects. Copy the image and paste it here.',
  '需要图片网址': 'Enter an image URL.',
  '图片网址无效': 'Invalid image URL.',
  '无法获取图片。请复制图片后粘贴，或拖入本地文件。': 'Could not download the image. Paste it or drag in a local file.',

  // Selection, edits and tags.
  '缺少要更新的字段': 'No fields to update.',
  '选择类型无效': 'Invalid selection type.',
  '该 ID 已被使用': 'This ID is already in use.',
  '缺少对象列表': 'The list of items is missing.',
  '无效的选择对象': 'Invalid selection.',
  '选择的对象已不存在': 'The selected item no longer exists.',
  '批量写入时请只选择图片卡片。': 'Select only image cards for this bulk edit.',
  '请用列表指定组说明引用的卡片 ID。': 'Provide a list of card IDs for this group note.',
  '请同时指定批注的 x、y 坐标。': 'Provide both x and y coordinates for the note.',
  '无效的画板词库设置': 'Invalid tag index settings.',
  '请用列表指定创作语境': 'Provide a list of contexts.',
  '请用列表指定常用标签': 'Provide a list of favorite tags.',
  '请用列表指定自定义标签': 'Provide a list of custom tags.',
  '取舍需为 take、avoid 或 clear': 'Choose Take, Avoid or Clear.',
  '缺少操作': 'No operation specified.',
  '这张画板的词库已在别处更改，请重新打开词库后再编辑。': 'The tag index changed in another window. Reopen the index before editing.',
  '请先创建参考组，再用 decision.set 设置组标签。': 'Create a group first, then set its tags with decision.set.',
  '缺少要添加的图片卡片': 'No image cards to add.',
  '无效的图片卡片': 'Invalid image card.',
  '这张图已从资料库移除。重新导入即可再次添加。': 'This image was removed from the library. Import it again to add it to the board.',
  '读图线索只能写在图片上。请指定图片卡片。': 'Select an image card to add an image note.',
  '找不到这条读图线索。': 'Image note not found.',
  '自动归组至少需要两张不同的图片卡片。': 'Select at least two different image cards for automatic grouping.',
  '未知操作': 'Unknown operation.',
  '找不到卡片': 'Card not found.',
  '找不到参考组': 'Group not found.',
  '找不到资料库图片': 'Image not found in the library.',
  '找不到原图': 'Original image not found.',
  '找不到备注': 'Note not found.',
  '找不到组说明': 'Group note not found.',
};

// Expand only the fields understood by the board store. Unknown diagnostics
// and text inside a template (such as a custom context name) pass through.
const fields = {
  ID: 'ID', x: 'x coordinate', y: 'y coordinate', z: 'layer', w: 'width', h: 'height',
  dx: 'horizontal offset', dy: 'vertical offset', zoom: 'zoom level', adopted: 'adoption flag',
  name: 'board name', goal: 'goal', direction: 'direction', constraints: 'constraints',
  title: 'group name', '组名': 'group name', '组说明': 'group note', '备注': 'note',
  '创作语境': 'context', '常用标签': 'favorite tag', '自定义标签': 'custom tag',
  '维度': 'aspect', '具体说明': 'description', '读图线索': 'image note',
  '标签': 'tag', '来源': 'source', '文件名': 'file name',
};
for (const [key, label] of Object.entries(fields)) {
  messages['无效的 ' + key] = 'Invalid ' + label + '.';
  messages[key + ' 不能为空'] = label[0].toUpperCase() + label.slice(1) + ' cannot be empty.';
}

export function errorMessage(message) {
  if (!isEnglish || typeof message !== 'string') return message;
  if (Object.hasOwn(messages, message)) return messages[message];
  const context = /^未知的创作语境「([\s\S]+)」$/.exec(message);
  if (context) return 'Unknown context “' + context[1] + '”.';
  const field = /^无法更新字段 (.+)$/.exec(message);
  if (field) return 'Cannot update the field “' + field[1] + '”.';
  return message;
}
