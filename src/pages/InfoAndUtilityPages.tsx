import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { ProductCard } from '../components/ProductCard';
import { SafeImage } from '../components/SafeImage';
import { useStore } from '../context/StoreContext';
import { STUDIO_IMAGES } from '../i18n/dictionary';
import { api } from '../services/api';

export function WishlistPage() {
  const { wishlist, t, navigate } = useStore();
  return (
    <div className="mx-auto max-w-[1380px] px-4 py-12 sm:px-6 lg:px-8">
      <h1 className="font-display text-4xl font-medium text-[var(--color-text)]">{t.pages.wishlistTitle}</h1>
      {wishlist.length === 0 ? (
        <div className="mt-12 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] py-20 text-center">
          <p className="font-display text-2xl text-[var(--color-text)]">{t.catalog.noResults}</p>
          <button
            type="button"
            onClick={() => navigate('/sunglasses')}
            className="mt-6 rounded-md bg-[var(--color-primary)] px-6 py-3 text-sm font-medium text-[var(--color-on-primary)]"
          >
            {t.cart.exploreBtn}
          </button>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {wishlist.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      )}
    </div>
  );
}

export function StaticPolicyPage({
  kind,
}: {
  kind: 'about' | 'contact' | 'shipping' | 'returns' | 'privacy' | 'terms';
}) {
  const { locale, t, settings, toast } = useStore();
  const cs = settings.contact_social;

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !message.trim()) {
      toast(t.contact.error, 'error');
      return;
    }
    setSending(true);
    try {
      await api.submitContactMessage({
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        subject: subject.trim(),
        message: message.trim(),
      });
      setSent(true);
      setName('');
      setEmail('');
      setPhone('');
      setSubject('');
      setMessage('');
      toast(t.contact.success, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : t.contact.error, 'error');
    } finally {
      setSending(false);
    }
  };

  const content = {
    about: {
      title: t.pages.aboutTitle,
      image: STUDIO_IMAGES.craftsmanship,
      paragraphs:
        locale === 'ar'
          ? [
              'تأسست علامة عيسي علي لتقدم منظوراً هادئاً ومعاصراً في عالم النظارات الشمسية والطبية. نجمع بين مجموعتنا الخاصة المصممة بعناية وتشكيلة منتقاة من العلامات العالمية.',
              'نؤمن بأن كل إطار يجب أن يحقق توازناً دقيقاً بين الراحة الهندسية، والخامات عالية الجودة مثل الأسيتات والتيتانيوم، والوضوح البصري اليومي.',
            ]
          : [
              'Eissa Aly is a contemporary optical house uniting our private-label eyewear collection with a curated directory of international eyewear silhouettes.',
              'Every house frame is developed around millimeter-balanced bridge geometry, tactile acetate and featherweight titanium finishes, and reliable everyday UV and prescription readiness.',
            ],
    },
    contact: {
      title: t.pages.contactTitle,
      image: STUDIO_IMAGES.optical,
      paragraphs:
        locale === 'ar'
          ? [
              'يسعد فريق خدمة العملاء ومستشاري البصريات بالإجابة على استفساراتكم حول المقاسات، الطلبات، ومراجعة الوصفات الطبية.',
              `البريد الإلكتروني: ${cs?.email || 'concierge@eissaaly.example'} — الهاتف: ${cs?.phone || '+20 100 000 0000'} — ساعات العمل: ${cs?.hoursAr || t.footer.hours}.`,
            ]
          : [
              'Our optical concierge team is available to help with frame measurements, shipping updates, and prescription document follow-up.',
              `Email: ${cs?.email || 'concierge@eissaaly.example'} — Phone: ${cs?.phone || '+20 100 000 0000'} — Hours: ${cs?.hoursEn || t.footer.hours}.`,
            ],
    },
    shipping: {
      title: t.pages.shippingTitle,
      image: undefined,
      paragraphs:
        locale === 'ar'
          ? [
              'تُحتسب رسوم الشحن بالجنيه المصري (EGP) وفقاً لمنطقة التوصيل المفعلة من لوحة الإدارة. التوصيل داخل مصر متاح مجاناً للطلبات فوق 3,500 ج.م.',
              'تُجهز الإطارات الجاهزة خلال 1–2 يوم عمل. الطلبات المتضمنة عدسات طبية تتطلب وقتاً إضافياً للمراجعة اليدوية والقص والتركيب (3–5 أيام عمل).',
              'يتم التحقق من دعم الدولة وتكلفة الشحن على الخادم تلقائياً عند إتمام الطلب.',
            ]
          : [
              'Shipping rates are calculated in EGP based on admin-configured regional zones. Delivery inside Egypt is complimentary on orders over EGP 3,500.',
              'Ready-to-wear frames and accessories dispatch within 1–2 business days. Prescription lens orders undergo manual optician verification and custom edging within 3–5 business days.',
              'Destination eligibility and final shipping fees are verified strictly server-side at checkout.',
            ],
    },
    returns: {
      title: t.pages.returnsTitle,
      image: undefined,
      paragraphs:
        locale === 'ar'
          ? [
              'يمكن استرجاع أو استبدال النظارات الشمسية والإطارات غير المستخدمة خلال 14 يوماً من الاستلام في حالتها الأصلية مع كامل الملحقات.',
              'العدسات الطبية المصنعة حسب وصفة العميل الخاصة غير قابلة للاسترجاع إلا في حال وجود خطأ تصنيعي.',
            ]
          : [
              'Unused, non-prescription sunglasses, optical frames, and sealed contact lens packs may be returned or exchanged within 14 days of delivery in original packaging.',
              'Custom-edged prescription lenses made to individual specifications cannot be returned unless there is a manufacturing defect.',
            ],
    },
    privacy: {
      title: t.pages.privacyTitle,
      image: undefined,
      paragraphs:
        locale === 'ar'
          ? [
              'تُستخدم بياناتك الشخصية وبيانات التوصيل والوصفات الطبية حصرياً لتجهيز طلباتك وتقديم الدعم البصري اللازم.',
              'لا تُرفع ملفات الوصفات الطبية إلا بعد موافقتك الصريحة وتُحفظ بشكل خاص لا يمكن الوصول إليه إلا لموظفي البصريات المخولين.',
              'لا تُعرض بيانات الوصفات الطبية إطلاقاً في واجهات المنتجات العامة ولا تُشارك مع المساعد الذكي (Groq).',
            ]
          : [
              'Customer contact details, shipping addresses, and optional prescription records are collected strictly for order fulfillment and manual optician verification.',
              'Uploaded prescription files require explicit customer consent and are stored privately in R2 with staff permission checks or short-lived signed links.',
              'Prescription data is never exposed in public product APIs and is never included in the Groq catalog snapshot cache.',
            ],
    },
    terms: {
      title: t.pages.termsTitle,
      image: undefined,
      paragraphs:
        locale === 'ar'
          ? [
              'تُعرض وتُحصّل جميع الأسعار بعملة الجنيه المصري (EGP). أي أسعار معروضة بعملات أخرى هي لأغراض استرشادية فقط.',
              'الماركات العالمية المدرجة في المتجر تمثل مخزون بيع قابل للتعديل ولا تعني وجود توكيل أو شراكة رسمية مع تلك العلامات.',
              'المساعد الذكي يقدم إرشادات كتالوج عامة فقط ولا يقدم تشخيصاً طبياً أو وصفات للنظر. يرجى دائماً الاعتماد على وصفة صادرة من مختص بصريات مرخص.',
              'الدفع الإلكتروني بالبطاقات غير مفعل حالياً؛ وتقتصر طرق الدفع النشطة على الدفع عند الاستلام والتحويل البنكي اليدوي.',
            ]
          : [
              'All prices and final charges are denominated in Egyptian Pounds (EGP). Any secondary currency figures shown are indicative only.',
              'International brands listed in the catalog represent configurable retail inventory and do not imply official authorization, sponsorship, or affiliation.',
              'The AI shopping concierge provides catalog guidance only and never issues medical diagnoses or prescriptions. Always rely on a prescription from a licensed eye-care professional.',
              'Online card payments are currently disabled. Active payment methods are limited to Cash on Delivery and Manual Bank Transfer.',
            ],
    },
  }[kind];

  return (
    <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--color-primary)]">
        {t.brand.name}
      </p>
      <h1 className="font-display mt-2 text-4xl font-medium text-[var(--color-text)] sm:text-5xl">
        {content.title}
      </h1>
      {content.image && (
        <div className="mt-8 overflow-hidden rounded-xl bg-[var(--color-surface-soft)]">
          <SafeImage src={content.image} alt={content.title} className="aspect-[16/9] w-full object-cover" />
        </div>
      )}
      <div className="mt-8 space-y-5 text-[15px] leading-relaxed text-[var(--color-text-muted)]">
        {content.paragraphs.map((p, idx) => (
          <p key={idx}>{p}</p>
        ))}
      </div>

      {kind === 'contact' && (
        <div className="mt-10 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 sm:p-8">
          {sent ? (
            <div className="flex flex-col items-center py-8 text-center">
              <CheckCircle2 className="h-9 w-9 text-[var(--color-accent)]" />
              <p className="mt-3 text-sm font-medium text-[var(--color-text)]">{t.contact.success}</p>
            </div>
          ) : (
            <form onSubmit={handleContactSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">{t.contact.name} *</label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">{t.contact.phone}</label>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">{t.contact.email}</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">{t.contact.subject}</label>
                  <input
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">{t.contact.message} *</label>
                <textarea
                  required
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={sending}
                className="rounded-md bg-[var(--color-primary)] px-7 py-3 text-sm font-medium text-[var(--color-on-primary)] hover:opacity-90 disabled:opacity-50"
              >
                {sending ? t.contact.sending : t.contact.send}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

export function NotFoundPage() {
  const { t, navigate } = useStore();
  return (
    <div className="mx-auto max-w-xl px-4 py-28 text-center">
      <p className="text-xs font-semibold tracking-[0.22em] text-[var(--color-primary)]">404</p>
      <h1 className="font-display mt-2 text-4xl font-medium text-[var(--color-text)]">{t.pages.notFoundTitle}</h1>
      <p className="mt-3 text-sm text-[var(--color-text-muted)]">{t.pages.notFoundDesc}</p>
      <button
        type="button"
        onClick={() => navigate('/')}
        className="mt-8 rounded-md bg-[var(--color-primary)] px-7 py-3 text-sm font-medium text-[var(--color-on-primary)]"
      >
        {t.pages.backHome}
      </button>
    </div>
  );
}
