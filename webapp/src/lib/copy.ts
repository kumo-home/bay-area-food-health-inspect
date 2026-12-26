import { toast } from 'sonner';
import { t } from './lang';

/** Copy text and return success. LAN HTTP addresses can't use clipboard; fall back to old method. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = document.createElement('textarea');
    box.value = text;
    box.readOnly = true; // Doesn't show keyboard on mobile
    box.style.cssText = 'position:fixed;top:0;opacity:0;font-size:16px';
    document.body.append(box);
    box.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      box.remove();
    }
  }
}

/** Copy and announce the result. */
export async function copyToast(text: string, done: string): Promise<void> {
  if (await copyText(text)) toast.success(done);
  else toast.error(t('浏览器不让复制。', 'Your browser blocked copying.'));
}
