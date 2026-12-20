import { useCallback, useEffect, useState } from 'react';
import { ImagePlus, Plus, Star, Trash2, X } from 'lucide-react';
import { api } from '../../services/api';
import type { Locale, Product, ProductImage, ProductVariant } from '../../types/store';
import { formatEGP } from '../../utils/money';
import { SafeImage } from '../SafeImage';

export function AdminVariantsModal({
  product,
  locale,
  csrfToken,
  onClose,
  onUpdated,
  toast,
}: {
  product: Product;
  locale: Locale;
  csrfToken: string | null;
  onClose: () => void;
  onUpdated: () => void;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const isAr = locale === 'ar';
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [images, setImages] = useState<ProductImage[]>([]);
  const [sku, setSku] = useState('');
  const [color, setColor] = useState('');
  const [size, setSize] = useState('');
  const [lensOption, setLensOption] = useState('');
  const [priceEgp, setPriceEgp] = useState(String((product.price_piastres || 0) / 100));
  const [stock, setStock] = useState('5');
  const [bc, setBc] = useState('');
  const [dia, setDia] = useState('');
  const [power, setPower] = useState('');
  const [newImgUrl, setNewImgUrl] = useState('');
  const [confirmDelVar, setConfirmDelVar] = useState<number | null>(null);
  const [confirmDelImg, setConfirmDelImg] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const [vRes, iRes] = await Promise.all([
        api.adminGetVariants(product.id),
        api.adminGetProductImages(product.id),
      ]);
      setVariants(vRes.variants);
      setImages(iRes.images);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to load variants/images', 'error');
    }
  }, [product.id, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleAddVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sku.trim()) return;
    const attributes: Record<string, string> = {};
    if (bc.trim()) attributes.BC = bc.trim();
    if (dia.trim()) attributes.DIA = dia.trim();
    if (power.trim()) attributes.Power = power.trim();
    try {
      await api.adminCreateVariant(
        {
          product_id: product.id,
          sku: sku.trim(),
          color: color.trim(),
          size: size.trim(),
          lens_option: lensOption.trim(),
          price_piastres: Math.max(0, Math.round((parseFloat(priceEgp) || 0) * 100)),
          stock: Math.max(0, parseInt(stock, 10) || 0),
          attributes,
          is_active: true,
        },
        csrfToken
      );
      setSku('');
      setColor('');
      setSize('');
      setLensOption('');
      setBc('');
      setDia('');
      setPower('');
      toast(isAr ? 'تم إضافة الخيار.' : 'Variant added.', 'success');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to create variant', 'error');
    }
  };

  const handleToggleVar = async (v: ProductVariant) => {
    try {
      await api.adminUpdateVariant(v.id, { is_active: !(v.is_active !== false) }, csrfToken);
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleDeleteVar = async (id: number) => {
    try {
      await api.adminDeleteVariant(id, csrfToken);
      setConfirmDelVar(null);
      toast(isAr ? 'تم حذف الخيار.' : 'Variant deleted.', 'success');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  const handleAddImage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newImgUrl.trim()) return;
    try {
      await api.adminAddProductImage(product.id, { url: newImgUrl.trim() }, csrfToken);
      setNewImgUrl('');
      toast(isAr ? 'تم إضافة الصورة.' : 'Image added.', 'success');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to add image', 'error');
    }
  };

  const handleSetPrimary = async (imageId: number) => {
    try {
      await api.adminPatchProductImage(imageId, { setPrimary: true }, csrfToken);
      toast(isAr ? 'تم تعيين الصورة الرئيسية.' : 'Primary image updated.', 'success');
      onUpdated();
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleDeleteImg = async (imageId: number) => {
    try {
      await api.adminDeleteProductImage(imageId, csrfToken);
      setConfirmDelImg(null);
      toast(isAr ? 'تم حذف الصورة.' : 'Image deleted.', 'success');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141412]/50 p-4">
      <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-[#F7F5F2] p-6 text-[#141412]">
        <div className="flex items-start justify-between border-b border-[#E2DDD5] pb-4">
          <div>
            <h3 className="font-display text-2xl font-medium">
              {isAr ? 'الخيارات والصور' : 'Variants & Images'}
            </h3>
            <p className="text-xs text-[#5E5952]">{isAr ? product.name_ar : product.name_en}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-1.5 hover:bg-[#EFECE6]">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Variants */}
        <section className="mt-5 space-y-4">
          <h4 className="text-sm font-semibold">{isAr ? 'خيارات المنتج (SKU / اللون / المقاس / العدسة)' : 'Product Variants (SKU / Color / Size / Lens)'}</h4>
          <form onSubmit={handleAddVariant} className="grid grid-cols-2 gap-2.5 rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-4 sm:grid-cols-4">
            <input required value={sku} onChange={(e) => setSku(e.target.value)} placeholder="SKU *" className="rounded border border-[#E2DDD5] px-2.5 py-1.5 text-xs" />
            <input value={color} onChange={(e) => setColor(e.target.value)} placeholder={isAr ? 'اللون' : 'Color'} className="rounded border border-[#E2DDD5] px-2.5 py-1.5 text-xs" />
            <input value={size} onChange={(e) => setSize(e.target.value)} placeholder={isAr ? 'المقاس (52-18-145)' : 'Size (52-18-145)'} className="rounded border border-[#E2DDD5] px-2.5 py-1.5 text-xs" />
            <input value={lensOption} onChange={(e) => setLensOption(e.target.value)} placeholder={isAr ? 'خيار العدسة' : 'Lens Option'} className="rounded border border-[#E2DDD5] px-2.5 py-1.5 text-xs" />
            <input type="number" step="any" min="0" value={priceEgp} onChange={(e) => setPriceEgp(e.target.value)} placeholder="Price EGP" className="rounded border border-[#E2DDD5] px-2.5 py-1.5 text-xs" />
            <input type="number" min="0" value={stock} onChange={(e) => setStock(e.target.value)} placeholder={isAr ? 'المخزون' : 'Stock'} className="rounded border border-[#E2DDD5] px-2.5 py-1.5 text-xs" />
            <input value={bc} onChange={(e) => setBc(e.target.value)} placeholder="BC (lenses)" className="rounded border border-[#E2DDD5] px-2.5 py-1.5 text-xs" />
            <input value={dia} onChange={(e) => setDia(e.target.value)} placeholder="DIA / Power" className="rounded border border-[#E2DDD5] px-2.5 py-1.5 text-xs" />
            <input value={power} onChange={(e) => setPower(e.target.value)} placeholder="Power (-2.00)" className="rounded border border-[#E2DDD5] px-2.5 py-1.5 text-xs" />
            <button type="submit" className="inline-flex items-center justify-center gap-1 rounded bg-[#141412] px-3 py-1.5 text-xs font-medium text-[#FFFFFF]">
              <Plus className="h-3.5 w-3.5" />
              <span>{isAr ? 'إضافة خيار' : 'Add Variant'}</span>
            </button>
          </form>

          <div className="overflow-x-auto rounded-xl border border-[#E2DDD5] bg-[#FFFFFF]">
            <table className="w-full text-start text-xs">
              <thead className="border-b border-[#E2DDD5] bg-[#F7F5F2] text-[#5E5952]">
                <tr>
                  <th className="px-3 py-2 text-start">SKU</th>
                  <th className="px-3 py-2 text-start">{isAr ? 'المواصفات' : 'Specs'}</th>
                  <th className="px-3 py-2 text-start">{isAr ? 'السعر' : 'Price'}</th>
                  <th className="px-3 py-2 text-start">{isAr ? 'المخزون' : 'Stock'}</th>
                  <th className="px-3 py-2 text-start">{isAr ? 'الحالة' : 'Active'}</th>
                  <th className="px-3 py-2 text-start" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE6]">
                {variants.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-5 text-center text-[#7D766D]">
                      {isAr ? 'لا توجد خيارات مضافة بعد.' : 'No variants yet.'}
                    </td>
                  </tr>
                ) : (
                  variants.map((v) => (
                    <tr key={v.id}>
                      <td className="px-3 py-2 font-mono">{v.sku}</td>
                      <td className="px-3 py-2">{[v.color, v.size, v.lens_option].filter(Boolean).join(' / ') || '—'}</td>
                      <td className="px-3 py-2 tabular-nums">{formatEGP(v.price_piastres, locale)}</td>
                      <td className="px-3 py-2 tabular-nums">{v.stock}</td>
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          checked={v.is_active !== false}
                          onChange={() => handleToggleVar(v)}
                          className="accent-[#141412]"
                        />
                      </td>
                      <td className="px-3 py-2 text-end">
                        {confirmDelVar === v.id ? (
                          <button type="button" onClick={() => handleDeleteVar(v.id)} className="rounded bg-[#8B3A2E] px-2 py-0.5 text-[10px] text-[#FFFFFF]">
                            {isAr ? 'تأكيد' : 'Confirm'}
                          </button>
                        ) : (
                          <button type="button" onClick={() => setConfirmDelVar(v.id)} className="text-[#8B3A2E]">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Gallery images */}
        <section className="mt-6 space-y-3 border-t border-[#E2DDD5] pt-5">
          <h4 className="text-sm font-semibold">{isAr ? 'معرض صور المنتج' : 'Product Gallery'}</h4>
          <form onSubmit={handleAddImage} className="flex gap-2">
            <input
              value={newImgUrl}
              onChange={(e) => setNewImgUrl(e.target.value)}
              placeholder={isAr ? 'رابط الصورة (https:// أو /api/v1/media/...)' : 'Image URL (https:// or /api/v1/media/...)'}
              className="flex-1 rounded-md border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2 text-xs"
            />
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-md bg-[#141412] px-4 py-2 text-xs text-[#FFFFFF]">
              <ImagePlus className="h-3.5 w-3.5" />
              <span>{isAr ? 'إضافة صورة' : 'Add Image'}</span>
            </button>
          </form>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {images.map((img) => (
              <div key={img.id} className="overflow-hidden rounded-lg border border-[#E2DDD5] bg-[#FFFFFF]">
                <SafeImage src={img.url} alt={img.alt_en || product.name_en} className="h-28 w-full object-cover" />
                <div className="flex items-center justify-between px-2 py-1.5">
                  <button
                    type="button"
                    onClick={() => handleSetPrimary(img.id)}
                    className="inline-flex items-center gap-1 text-[10px] font-medium text-[#8D7242] hover:underline"
                  >
                    <Star className="h-3 w-3" />
                    <span>{isAr ? 'رئيسية' : 'Primary'}</span>
                  </button>
                  {confirmDelImg === img.id ? (
                    <button type="button" onClick={() => handleDeleteImg(img.id)} className="rounded bg-[#8B3A2E] px-1.5 py-0.5 text-[10px] text-[#FFFFFF]">
                      OK
                    </button>
                  ) : (
                    <button type="button" onClick={() => setConfirmDelImg(img.id)} className="text-[#8B3A2E]">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
