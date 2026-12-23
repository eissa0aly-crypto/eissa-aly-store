import { useState } from 'react';
import { MessageSquare, Send, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { api } from '../services/api';
import { formatEGP } from '../utils/money';
import { AutoCarousel, getProductImages } from './AutoCarousel';

interface ChatMsg {
  role: 'user' | 'assistant';
  content: string;
  products?: Array<{
    id: number;
    slug: string;
    name_en: string;
    name_ar: string;
    brand_en: string;
    brand_ar: string;
    price_piastres: number;
    image_url: string;
    stock: number;
  }>;
}

export function GroqAssistant() {
  const { locale, t, navigate, path } = useStore();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMsg[]>([]);

  if (path.startsWith('/admin')) return null;

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || loading) return;

    const historyPayload = messages.slice(-4).map((m) => ({ role: m.role, content: m.content }));
    setMessages((prev) => [...prev, { role: 'user', content: text }]);
    setInput('');
    setLoading(true);

    try {
      const res = await api.sendChat({ message: text, history: historyPayload, lang: locale });
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: res.reply,
          products: res.recommendedProducts,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content:
            err instanceof Error
              ? err.message
              : locale === 'ar'
                ? 'تعذر الاتصال بالمساعد حالياً.'
                : 'Unable to reach assistant right now.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="no-print fixed bottom-5 end-5 z-40">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="neon-gradient glow-border flex items-center gap-2 rounded-full border border-transparent px-4 py-3 text-xs font-semibold tracking-wide shadow-lg transition-transform hover:-translate-y-0.5"
        >
          <MessageSquare className="h-4 w-4" />
          <span className="whitespace-nowrap">{t.assistant.button}</span>
        </button>
      ) : (
        <div className="glow-card flex h-[480px] max-h-[80vh] w-[350px] max-w-[90vw] flex-col overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-xl ea-fade-in">
          <div className="flex items-center justify-between border-b border-[var(--color-inverse-border)] bg-[var(--color-inverse-bg)] px-4 py-3.5 text-[var(--color-inverse-text)]">
            <div>
              <p className="text-sm font-medium">{t.assistant.title}</p>
              <p className="text-[11px] text-[var(--color-inverse-muted)]">{t.assistant.subtitle}</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t.catalog.close}
              className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto bg-[var(--color-bg)] p-4 text-sm">
            <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3 text-xs leading-relaxed text-[var(--color-text-muted)]">
              {t.assistant.greeting}
            </div>

            {messages.map((m, idx) => (
              <div key={idx} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[88%] rounded-lg px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line ${
                    m.role === 'user'
                      ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                      : 'border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)]'
                  }`}
                >
                  {m.content}
                </div>
                {m.products && m.products.length > 0 && (
                  <div className="mt-2 w-[90%] space-y-1.5">
                    {m.products.map((prod) => (
                      <button
                        key={prod.id}
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          navigate(`/product/${prod.id}`);
                        }}
                        className="glow-card-hover flex w-full items-center gap-2.5 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-start hover:bg-[var(--color-surface-soft)]"
                      >
                        <AutoCarousel
                          images={getProductImages(prod)}
                          interval={3000}
                          alt={locale === 'ar' ? prod.name_ar : prod.name_en}
                          className="h-10 w-12 shrink-0 rounded"
                          imgClassName="object-cover"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-[11px] font-medium text-[var(--color-text)]">
                            {locale === 'ar' ? prod.name_ar : prod.name_en}
                          </p>
                          <p className="text-[11px] text-[var(--color-accent)] tabular-nums">
                            {locale === 'ar' ? prod.brand_ar : prod.brand_en} · {formatEGP(prod.price_piastres, locale)}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {loading && <p className="text-xs text-[var(--color-text-muted)]">{t.assistant.thinking}</p>}
          </div>

          <form onSubmit={sendMessage} className="border-t border-[var(--color-border)] bg-[var(--color-surface)] p-3">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={input}
                maxLength={500}
                onChange={(e) => setInput(e.target.value)}
                placeholder={t.assistant.placeholder}
                className="flex-1 rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-xs text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                aria-label={t.assistant.send}
                className="neon-gradient flex h-9 w-9 shrink-0 items-center justify-center rounded-md disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="mt-1.5 text-[10px] text-[var(--color-text-subtle)]">{t.assistant.disclaimer}</p>
          </form>
        </div>
      )}
    </div>
  );
}
