import type { MetadataRoute } from 'next';

/** Lets a phone add the console to its home screen with Docent's name, colours and icon. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Docent',
    short_name: 'Docent',
    description: 'A docs assistant that answers only from your files, with the page it came from.',
    start_url: '/',
    display: 'standalone',
    background_color: '#edf0ea',
    theme_color: '#fbfcf9',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/apple-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  };
}
