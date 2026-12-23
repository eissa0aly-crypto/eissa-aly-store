import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { sanitizeHref } from '../types/cms';
import type { HomepageCarouselConfig } from '../types/homepage';
import { SafeImage } from './SafeImage';

interface HomeCarouselProps {
  carousel: HomepageCarouselConfig;
  locale: 'en' | 'ar';
  onNavigate?: (href: string) => void;
}

function getScrollBehavior(): ScrollBehavior {
  if (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  ) {
    return 'auto';
  }
  return 'smooth';
}

export function HomeCarousel({ carousel, locale, onNavigate }: HomeCarouselProps) {
  const isAr = locale === 'ar';
  const slides = (carousel.slides || []).filter((s) => Boolean(s.image_url));
  const trackRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const scrollToSlide = useCallback((index: number, behavior?: ScrollBehavior) => {
    const track = trackRef.current;
    if (!track) return;
    const width = track.clientWidth;
    if (width <= 0) return;
    track.scrollTo({
      left: index * width,
      behavior: behavior ?? getScrollBehavior(),
    });
  }, []);

  const goTo = useCallback(
    (index: number) => {
      if (slides.length === 0) return;
      const wrapped = ((index % slides.length) + slides.length) % slides.length;
      setActiveIndex(wrapped);
      scrollToSlide(wrapped);
    },
    [scrollToSlide, slides.length]
  );

  // Keep activeIndex in bounds when slides array changes
  useEffect(() => {
    if (slides.length > 0 && activeIndex >= slides.length) {
      setActiveIndex(0);
      scrollToSlide(0, 'auto');
    }
  }, [activeIndex, scrollToSlide, slides.length]);

  // Sync active dot on manual scroll / swipe (track uses dir="ltr" so scrollLeft is always >= 0)
  useEffect(() => {
    const track = trackRef.current;
    if (!track || slides.length <= 1) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const width = track.clientWidth || 1;
        const idx = Math.round(track.scrollLeft / width);
        setActiveIndex(Math.min(slides.length - 1, Math.max(0, idx)));
      });
    };
    track.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      track.removeEventListener('scroll', onScroll);
    };
  }, [slides.length]);

  // Autoplay interval: runs whenever carousel.autoplay === true and 2+ slides exist.
  // Respects prefers-reduced-motion by using instant slide transitions ('auto') instead of killing autoplay.
  useEffect(() => {
    if (!carousel.enabled || !carousel.autoplay || paused || slides.length <= 1) return;
    const ms = Math.min(15000, Math.max(1000, Number(carousel.interval_ms) || 4000));
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => {
        const next = (prev + 1) % slides.length;
        scrollToSlide(next, getScrollBehavior());
        return next;
      });
    }, ms);
    return () => window.clearInterval(timer);
  }, [carousel.enabled, carousel.autoplay, carousel.interval_ms, paused, scrollToSlide, slides.length]);

  if (!carousel.enabled || slides.length === 0) return null;

  return (
    <section
      className="mx-auto max-w-[1380px] px-4 py-10 sm:px-6 lg:px-8"
      aria-roledescription="carousel"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="relative overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] glow-card">
        <div
          ref={trackRef}
          dir="ltr"
          className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {slides.map((slide, idx) => {
            const title = isAr ? slide.title_ar || slide.title_en : slide.title_en || slide.title_ar;
            const href = sanitizeHref(slide.link_href);
            const isInternal = Boolean(href && href.startsWith('/') && !href.startsWith('//'));

            const inner = (
              <div
                dir={isAr ? 'rtl' : 'ltr'}
                className="relative aspect-[16/7] min-h-[240px] w-full overflow-hidden bg-[var(--color-surface-soft)] sm:aspect-[21/8]"
              >
                <SafeImage
                  src={slide.image_url}
                  alt={title || `Slide ${idx + 1}`}
                  loading={idx === 0 ? 'eager' : 'lazy'}
                  className="h-full w-full object-cover transition-transform duration-700 hover:scale-[1.02]"
                />
                {title && (
                  <div
                    className="absolute inset-0 flex items-end p-6 sm:p-10"
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(8,10,16,0.05) 40%, rgba(8,10,16,0.72) 100%)',
                    }}
                  >
                    <p className="font-display max-w-2xl text-2xl font-medium text-white sm:text-4xl">
                      {title}
                    </p>
                  </div>
                )}
              </div>
            );

            return (
              <div key={`${slide.image_url}-${idx}`} className="w-full shrink-0 snap-start">
                {href ? (
                  <a
                    href={href}
                    target={isInternal ? undefined : '_blank'}
                    rel={isInternal ? undefined : 'noopener noreferrer'}
                    onClick={
                      isInternal && onNavigate
                        ? (e) => {
                            e.preventDefault();
                            onNavigate(href);
                          }
                        : undefined
                    }
                    className="block"
                  >
                    {inner}
                  </a>
                ) : (
                  inner
                )}
              </div>
            );
          })}
        </div>

        {slides.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => goTo(activeIndex - 1)}
              aria-label={isAr ? 'الشريحة السابقة' : 'Previous slide'}
              className="absolute start-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-black/45 text-white backdrop-blur-sm transition-colors hover:border-[var(--color-primary)] hover:bg-black/75"
            >
              {isAr ? <ChevronRight className="h-5 w-5" /> : <ChevronLeft className="h-5 w-5" />}
            </button>
            <button
              type="button"
              onClick={() => goTo(activeIndex + 1)}
              aria-label={isAr ? 'الشريحة التالية' : 'Next slide'}
              className="absolute end-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-black/45 text-white backdrop-blur-sm transition-colors hover:border-[var(--color-primary)] hover:bg-black/75"
            >
              {isAr ? <ChevronLeft className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
            </button>

            <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2">
              {slides.map((_, idx) => (
                <button
                  key={`dot-${idx}`}
                  type="button"
                  onClick={() => goTo(idx)}
                  aria-label={`${isAr ? 'شريحة' : 'Slide'} ${idx + 1}`}
                  className={`h-2 rounded-full transition-all ${
                    idx === activeIndex
                      ? 'w-7 bg-[var(--color-primary)]'
                      : 'w-2 bg-white/60 hover:bg-white'
                  }`}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
