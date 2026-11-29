'use client';

import { Suspense, useEffect, useRef } from 'react';
import Script from 'next/script';
import { usePathname, useSearchParams } from 'next/navigation';
import { trackPageView } from '@/lib/tracking';

const sanitizeId = (id?: string) =>
  id ? id.trim().replace(/[^a-zA-Z0-9_-]/g, '') : '';

function RouteChangeTracker({ gaId }: { gaId?: string }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    if (pathname.startsWith('/admin')) return;

    const query = searchParams.toString();
    const url = query ? `${pathname}?${query}` : pathname;
    trackPageView(url, gaId);
  }, [pathname, searchParams, gaId]);

  return null;
}

export default function TrackingScripts() {
  const pathname = usePathname();
  const cleanMetaId = sanitizeId(process.env.NEXT_PUBLIC_META_PIXEL_ID);
  const cleanGaId = sanitizeId(process.env.NEXT_PUBLIC_GA_ID);

  if (pathname?.startsWith('/admin')) {
    return null;
  }

  return (
    <>
      {cleanGaId && (
        <>
          <Script
            src={`https://www.googletagmanager.com/gtag/js?id=${cleanGaId}`}
            strategy="afterInteractive"
          />
          <Script id="google-tag-init" strategy="afterInteractive">
            {`
              window.dataLayer = window.dataLayer || [];
              function gtag(){dataLayer.push(arguments);}
              window.gtag = gtag;
              gtag('js', new Date());
              gtag('config', '${cleanGaId}');
            `}
          </Script>
        </>
      )}

      {cleanMetaId && (
        <>
          <Script id="meta-pixel-init" strategy="afterInteractive">
            {`
              !function(f,b,e,v,n,t,s)
              {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
              n.callMethod.apply(n,arguments):n.queue.push(arguments)};
              if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
              n.queue=[];t=b.createElement(e);t.async=!0;
              t.src=v;s=b.getElementsByTagName(e)[0];
              s.parentNode.insertBefore(t,s)}(window, document,'script',
              'https://connect.facebook.net/en_US/fbevents.js');
              fbq('init', '${cleanMetaId}');
              fbq('track', 'PageView');
            `}
          </Script>
          <noscript>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              height="1"
              width="1"
              style={{ display: 'none' }}
              src={`https://www.facebook.com/tr?id=${cleanMetaId}&ev=PageView&noscript=1`}
              alt=""
            />
          </noscript>
        </>
      )}

      {(cleanMetaId || cleanGaId) && (
        <Suspense fallback={null}>
          <RouteChangeTracker gaId={cleanGaId} />
        </Suspense>
      )}
    </>
  );
}