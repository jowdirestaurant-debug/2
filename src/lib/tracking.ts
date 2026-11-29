declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
    _fbq?: (...args: unknown[]) => void;
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
  }
}

export interface TrackItem {
  id: string | number;
  name: string;
  price: number;
  quantity: number;
  category?: string;
}

const DEFAULT_CURRENCY = 'BHD';

export function trackPageView(url: string, gaId?: string) {
  if (typeof window === 'undefined') return;

  if (window.fbq) {
    window.fbq('track', 'PageView');
  }

  if (window.gtag && gaId) {
    window.gtag('config', gaId, { page_path: url });
  }
}

export function trackAddToCart(item: TrackItem, currency = DEFAULT_CURRENCY) {
  if (typeof window === 'undefined') return;
  const value = Number((item.price * item.quantity).toFixed(3));

  if (window.fbq) {
    window.fbq('track', 'AddToCart', {
      content_ids: [String(item.id)],
      content_name: item.name,
      content_type: 'product',
      value,
      currency,
    });
  }

  if (window.gtag) {
    window.gtag('event', 'add_to_cart', {
      currency,
      value,
      items: [
        {
          item_id: String(item.id),
          item_name: item.name,
          item_category: item.category,
          price: item.price,
          quantity: item.quantity,
        },
      ],
    });
  }
}

export function trackInitiateCheckout(
  items: TrackItem[],
  total: number,
  currency = DEFAULT_CURRENCY
) {
  if (typeof window === 'undefined') return;
  const value = Number(total.toFixed(3));

  if (window.fbq) {
    window.fbq('track', 'InitiateCheckout', {
      content_ids: items.map((i) => String(i.id)),
      num_items: items.reduce((sum, i) => sum + i.quantity, 0),
      content_type: 'product',
      value,
      currency,
    });
  }

  if (window.gtag) {
    window.gtag('event', 'begin_checkout', {
      currency,
      value,
      items: items.map((i) => ({
        item_id: String(i.id),
        item_name: i.name,
        item_category: i.category,
        price: i.price,
        quantity: i.quantity,
      })),
    });
  }
}

export function trackPurchase(
  orderId: string | number,
  items: TrackItem[],
  total: number,
  currency = DEFAULT_CURRENCY
) {
  if (typeof window === 'undefined') return;
  const value = Number(total.toFixed(3));

  if (window.fbq) {
    window.fbq(
      'track',
      'Purchase',
      {
        content_ids: items.map((i) => String(i.id)),
        num_items: items.reduce((sum, i) => sum + i.quantity, 0),
        content_type: 'product',
        value,
        currency,
      },
      { eventID: `order_${orderId}` }
    );
  }

  if (window.gtag) {
    window.gtag('event', 'purchase', {
      transaction_id: String(orderId),
      currency,
      value,
      items: items.map((i) => ({
        item_id: String(i.id),
        item_name: i.name,
        item_category: i.category,
        price: i.price,
        quantity: i.quantity,
      })),
    });
  }
}