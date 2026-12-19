// A web link can permit only "link". Asking for "copy" then cancels the native drop.
export function acceptImageDrop(event) {
  const transfer = event.dataTransfer;
  if (!transfer) return false;
  event.preventDefault();
  switch (transfer.effectAllowed) {
    case 'link':
    case 'linkMove':
      transfer.dropEffect = 'link';
      return true;
    case 'none':
    case 'move':
      transfer.dropEffect = 'none';
      return false;
    default:
      transfer.dropEffect = 'copy';
      return true;
  }
}
