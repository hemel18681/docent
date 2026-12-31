import type { MetadataRoute } from 'next';
import { PUBLIC_PAGES, SITE_URL } from '@/lib/seo';

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PAGES.map((path, i) => ({ url: `${SITE_URL}${path}`, changeFrequency: 'monthly', priority: i === 0 ? 1 : 0.8 }));
}
