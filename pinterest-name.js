// Pinterest sometimes supplies accessibility boilerplate as the entire image alt,
// or appends it to a real title. A missing title lets the board assign a short name.
const descriptionMarkers = [
  /其中(?:可能)?(?:包括|包含)的?(?:图片|圖片|图像|圖像)/,
  /[这這该該本此](?:一?[张張幅个個])?(?:图片|圖片|图像|圖像|照片|相片)(?:中|里|裡)?(?:可能)?(?:包括|包含|含有)/,
  /\b(?:(?:this |the )?(?:image|picture|photo) (?:may (?:contain|include)|(?:contains|includes)(?=\s*:))|this may (?:contain|include)(?=\s*:))/i,
];
const genericTitle = /^(?:pin|pinterest|(?:open|view|save)(?: this)? pin(?: on pinterest)?|save|打开(?:此)?(?:图钉|pin)|查看(?:此)?(?:图钉|pin)|保存(?:到 Pinterest)?|图片|图像|圖片|圖像|照片|网页图片|粘贴的图片|image|picture|photo|web image|pasted image)(?:\.(?:jpe?g|png|webp|gif|avif))?[\s.!！:：]*$/i;
const generatedIdentifier = /^(?:(?:pinterest|pin)[\s#_-]*\d+|\d{12,}|[\da-f]{32,64})(?:\.(?:jpe?g|png|webp|gif|avif))?$/i;

export function cleanPinterestTitle(value) {
  if (typeof value !== 'string') return '';
  let title = value.replace(/[\u200b\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  for (const marker of descriptionMarkers) {
    const index = title.search(marker);
    if (index >= 0) title = title.slice(0, index).replace(/[\s|·.,，。:：;；—–-]+$/u, '');
  }
  if (!title || title.length > 1500 || genericTitle.test(title) || generatedIdentifier.test(title) ||
      /^(?:https?:\/\/|data:image\/|www\.)/i.test(title) || /^Pin (?:on|by)\s+.+/i.test(title)) return '';
  return title;
}
