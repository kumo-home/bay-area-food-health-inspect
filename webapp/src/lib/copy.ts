import { toast } from 'sonner';
import { t } from './lang';

/** 复制文字，返回是否成功。局域网的 http 地址用不了 clipboard 接口，改用旧办法 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = document.createElement('textarea');
    box.value = text;
    box.readOnly = true; // 手机上不弹键盘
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

/** 复制并提示结果 */
export async function copyToast(text: string, done: string): Promise<void> {
  if (await copyText(text)) toast(done);
  else toast.error(t('浏览器不让复制。', 'Your browser blocked copying.'));
}
