import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { SafeImage } from './SafeImage';

export interface AutoCarouselProps {
  images: string[];
  interval?: number;
  className?: string;
  imgClassName?: string;
  alt?: string;
  showArrows?: boolean;
  activeIndex?: number;
  onIndexChange?: (index: number) => void;
  loading?: 'eager' | 'lazy';
}

export function getProductImages(product: {
  image_url?: string | null;
  images?: Array<string | { url?: string | null }> | null;
  product_images?: Array<string | { url?: string | null }> | null;
}): string[] {
  const rawList = product.images ?? product.product_images;
  if (Array.isArray(rawList) && rawList.length > 0) {
    const urls = rawList
      .map((item) => (typeof item === 'string' ? item : item?.url))
      .filter((u): u is string => typeof u === 'string' && u.trim().length > 0);
    if (urls.length > 0) return Array.from(new Set(urls));
  }
  return typeof product.image_url === 'string' && product.image_url.trim().length > 0
    ? [product.image_url]
    : [];
}

export function AutoCarousel({
  images,
  interval = 3000,
  className = '',
  imgClassName = 'object-cover',
  alt = '',
  showArrows = false,
  activeIndex,
  onIndexChange,
  loading = 'lazy',
}: AutoCarouselProps) {
  const validImages = useMemo(
    () => (images || []).filter((src): src is string => typeof src === 'string' && src.trim().length > 0),
    [images]
  );

  const [internalIndex, setInternalIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const isControlled = activeIndex !== undefined;
  const rawIndex = isControlled ? activeIndex : internalIndex;
  const currentIndex = validImages.length > 0 ? rawIndex % validImages.length : 0;

  const setIndex = useCallback(
    (next: number) => {
      if (validImages.length === 0) return;
      const wrapped = ((next % validImages.length) + validImages.length) % validImages.length;
      if (!isControlled) {
        setInternalIndex(wrapped);
      }
      onIndexChange?.(wrapped);
    },
    [isControlled, onIndexChange, validImages.length]
  );

  useEffect(() => {
    if (!isControlled && internalIndex >= validImages.length && validImages.length > 0) {
      setInternalIndex(0);
    }
  }, [internalIndex, isControlled, validImages.length]);

  useEffect(() => {
    if (validImages.length <= 1 || paused) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const safeInterval = Math.max(1000, Number(interval) || 3000);
    const timer = window.setInterval(() => {
      setIndex(currentIndex + 1);
    }, safeInterval);
    return () => window.clearInterval(timer);
  }, [currentIndex, interval, paused, setIndex, validImages.length]);

  if (validImages.length === 0) return null;

  return (
    <div
      className={`relative isolate overflow-hidden ${className}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {validImages.map((src, idx) => {
        const isActive = idx === currentIndex;
        return (
          <div
            key={`${src}-${idx}`}
            aria-hidden={!isActive}
            className={`absolute inset-0 h-full w-full transition-opacity duration-700 ${
              isActive ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          >
            <SafeImage
              src={src}
              alt={alt}
              loading={idx === 0 ? loading : 'lazy'}
              className={`h-full w-full ${imgClassName}`}
            />
          </div>
        );
      })}

      {showArrows && validImages.length > 1 && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIndex(currentIndex - 1);
            }}
            aria-label="Previous image"
            className="absolute start-2 top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-black/45 text-white backdrop-blur-sm transition-colors hover:bg-black/75"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIndex(currentIndex + 1);
            }}
            aria-label="Next image"
            className="absolute end-2 top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-black/45 text-white backdrop-blur-sm transition-colors hover:bg-black/75"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </>
      )}

      {validImages.length > 1 && (
        <div className="absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5">
          {validImages.map((_, idx) => (
            <button
              key={`dot-${idx}`}
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIndex(idx);
              }}
              aria-label={`Image ${idx + 1}`}
              className={`h-1.5 rounded-full transition-all ${
                idx === currentIndex
                  ? 'w-4 bg-[var(--color-primary)]'
                  : 'w-1.5 bg-white/60 hover:bg-white'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
