import { IconCopy, IconLink, IconMapPin, IconNavigation, IconShare2, IconShare3, IconStar } from '@tabler/icons-react';
import { Popover } from 'radix-ui';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { copyToast } from '../lib/copy';
import { t } from '../lib/lang';
import { appleMaps, destinationLink, googleMaps, isApple, yelp } from '../lib/open-in';
import type { Place } from '../lib/types';
import { shareUrl } from '../lib/url';
import { IconButton } from './ui';

const ROW = 'flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left transition-colors hover:bg-sunken active:bg-sunken';

function Copy({ icon, text, done, children }: { icon: ReactNode; text: string; done: string; children: ReactNode }) {
  return <Popover.Close className={ROW} onClick={() => copyToast(text, done)}>{icon}{children}</Popover.Close>;
}

function Open({ icon, href, children }: { icon: ReactNode; href: string; children: ReactNode }) {
  return <Popover.Close asChild><a href={href} target="_blank" rel="noopener noreferrer" className={ROW}>{icon}{children}</a></Popover.Close>;
}

/** LAN access over HTTP lacks the native share sheet, which requires a secure context. */
const canShare = () => 'share' in navigator;

/** Show the system's share panel. The web app doesn't know which app the user will choose, so both
 * location and web link are separate options. */
function Send({ icon, title, url, children }: { icon: ReactNode; title: string; url: string; children: ReactNode }) {
  if (!canShare()) return null;
  const send = () => navigator.share({ title, url }).catch((e: Error) => {
    // User closing the share panel themselves is not an error.
    if (e.name !== 'AbortError') toast.error(t('分享面板没有打开，可以改用复制。', 'The share sheet did not open. Try copying instead.'));
  });
  return <Popover.Close className={ROW} onClick={send}>{icon}{children}</Popover.Close>;
}

/** Share menu in top-right corner of mobile view. Top shows restaurant location; bottom shows this
 * site's page. Restaurants without official numbers have no individual page. */
export function ShareMenu({ place, address }: { place: Place; address: string }) {
  const { name } = place;
  const id = place.id ?? (place.members && place.key);
  const url = id && shareUrl(id);
  return (
    <Popover.Root>
      <Popover.Trigger asChild><IconButton label={t('分享', 'Share')} className="-mt-1 -mr-2"><IconShare2 size={20} /></IconButton></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={4} collisionPadding={12} aria-label={t('分享', 'Share')} className="floating fade scroller z-50 max-h-(--radix-popover-content-available-height) min-w-56 rounded-2xl p-1.5 outline-none">
          <Open icon={<IconMapPin size={20} />} href={googleMaps(name, address)}>{t('在 Google 地图中打开', 'Open in Google Maps')}</Open>
          <Open icon={<IconStar size={20} />} href={yelp(name, address)}>{t('在 Yelp 上看评分', 'See ratings on Yelp')}</Open>
          <Send icon={<IconNavigation size={20} />} title={address} url={destinationLink(address)}>{t('发送地址到 Tesla 等应用', 'Send address to Tesla, etc.')}</Send>
          {/* Without a share sheet, open Apple Maps so the user can share to Tesla from there. */}
          {!canShare() && isApple() && <Open icon={<IconNavigation size={20} />} href={appleMaps(place, address)}>{t('在苹果地图中打开', 'Open in Apple Maps')}</Open>}
          <Copy icon={<IconCopy size={20} />} text={`${name}\n${address}`} done={t('店名和地址已复制', 'Name and address copied')}>{t('复制店名和地址', 'Copy name and address')}</Copy>
          {url && (
            <div className="mt-1.5 border-t border-line pt-1.5">
              <Send icon={<IconShare3 size={20} />} title={name} url={url}>{t('分享本页链接', 'Share this page')}</Send>
              <Copy icon={<IconLink size={20} />} text={url} done={t('链接已复制', 'Link copied')}>{t('复制本页链接', 'Copy page link')}</Copy>
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
