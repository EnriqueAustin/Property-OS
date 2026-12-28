import { photoUrl } from '../../lib/api-url';

export function PhotoStrip({ photos, label }: { photos: string[]; label: string }) {
  if (photos.length === 0) return null;
  return (
    <div>
      <div
        role="group"
        aria-label={`Photos of ${label}`}
        tabIndex={0}
        className="flex snap-x snap-mandatory overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
      >
        {photos.map((src) => (
          // eslint-disable-next-line @next/next/no-img-element -- owner-supplied photo URLs from any host
          <img key={src} src={photoUrl(src)} alt={label} loading="lazy" className="h-48 min-w-full snap-center object-cover sm:h-56" />
        ))}
      </div>
      {photos.length > 1 && <p className="px-4 pt-2 text-xs text-muted">{photos.length} photos. Swipe to see more.</p>}
    </div>
  );
}
