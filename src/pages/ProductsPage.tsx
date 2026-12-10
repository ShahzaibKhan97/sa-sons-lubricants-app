import React, { useEffect, useMemo, useState } from 'react';
import {
  Boxes,
  Edit3,
  FolderPlus,
  Layers,
  Package,
  Plus,
  Ruler,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatNumber } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

type ProductStock = Tables<'v_product_stock'>;
type Category = Tables<'product_categories'>;
type UnitRow = Tables<'units'>;
type ConversionRow = Tables<'product_unit_conversions'>;

export const ProductsPage: React.FC = () => {
  const { shop, isOwner } = useAuth();
  const [activeTab, setActiveTab] = useState<'products' | 'categories' | 'units'>('products');
  const [products, setProducts] = useState<ProductStock[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [conversions, setConversions] = useState<ConversionRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Product modal state
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductStock | null>(null);
  const [pName, setPName] = useState('');
  const [pBrand, setPBrand] = useState('');
  const [pSku, setPSku] = useState('');
  const [pCategoryId, setPCategoryId] = useState('');
  const [pPackagingSize, setPPackagingSize] = useState('');
  const [pDescription, setPDescription] = useState('');
  const [pBaseUnitId, setPBaseUnitId] = useState('');
  const [pPurchasePrice, setPPurchasePrice] = useState('0');
  const [pSalePrice, setPSalePrice] = useState('0');
  const [pOpeningStock, setPOpeningStock] = useState('0');
  const [pMinStock, setPMinStock] = useState('0');
  const [pAllowDecimal, setPAllowDecimal] = useState(true);
  const [savingProduct, setSavingProduct] = useState(false);

  // Product custom conversion modal
  const [convProduct, setConvProduct] = useState<ProductStock | null>(null);
  const [convUnitId, setConvUnitId] = useState('');
  const [convQtyInBase, setConvQtyInBase] = useState('1');

  // Category form state
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catSearch, setCatSearch] = useState('');

  // Unit form state
  const [unitName, setUnitName] = useState('');
  const [unitShort, setUnitShort] = useState('');
  const [unitCategory, setUnitCategory] = useState('package');
  const [unitBaseFactor, setUnitBaseFactor] = useState('');

  const loadAll = async () => {
    if (!shop) return;
    setLoading(true);
    const [prodRes, catRes, unitRes, convRes] = await Promise.all([
      supabase
        .from('v_product_stock')
        .select('*')
        .eq('shop_id', shop.id)
        .order('name', { ascending: true }),
      supabase
        .from('product_categories')
        .select('*')
        .eq('shop_id', shop.id)
        .order('sort_order', { ascending: true })
        .order('name', { ascending: true }),
      supabase
        .from('units')
        .select('*')
        .eq('shop_id', shop.id)
        .order('unit_category', { ascending: true })
        .order('name', { ascending: true }),
      supabase
        .from('product_unit_conversions')
        .select('*')
        .eq('shop_id', shop.id),
    ]);

    setProducts(prodRes.data ?? []);
    setCategories(catRes.data ?? []);
    setUnits(unitRes.data ?? []);
    setConversions(convRes.data ?? []);
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
  }, [shop?.id]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'all' && p.category_id !== categoryFilter) return false;
      if (!q) return true;
      return (
        (p.name ?? '').toLowerCase().includes(q) ||
        (p.brand ?? '').toLowerCase().includes(q) ||
        (p.sku ?? '').toLowerCase().includes(q) ||
        (p.category_name ?? '').toLowerCase().includes(q) ||
        (p.packaging_size ?? '').toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter]);

  const filteredCategories = useMemo(() => {
    const q = catSearch.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.description ?? '').toLowerCase().includes(q)
    );
  }, [categories, catSearch]);

  const openCreateProduct = () => {
    setEditingProduct(null);
    setPName('');
    setPBrand('');
    setPSku('');
    setPCategoryId(categories[0]?.id ?? '');
    setPPackagingSize('');
    setPDescription('');
    const defaultLitre = units.find((u) => u.name.toLowerCase() === 'litre') ?? units[0];
    setPBaseUnitId(defaultLitre?.id ?? '');
    setPPurchasePrice('0');
    setPSalePrice('0');
    setPOpeningStock('0');
    setPMinStock('0');
    setPAllowDecimal(true);
    setProductModalOpen(true);
  };

  const openEditProduct = (p: ProductStock) => {
    setEditingProduct(p);
    setPName(p.name ?? '');
    setPBrand(p.brand ?? '');
    setPSku(p.sku ?? '');
    setPCategoryId(p.category_id ?? '');
    setPPackagingSize(p.packaging_size ?? '');
    setPDescription(p.description ?? '');
    setPBaseUnitId(p.base_unit_id ?? '');
    setPPurchasePrice(String(p.purchase_price ?? 0));
    setPSalePrice(String(p.sale_price ?? 0));
    setPOpeningStock(String(p.opening_stock ?? 0));
    setPMinStock(String(p.minimum_stock ?? 0));
    setPAllowDecimal(p.allow_decimal ?? true);
    setProductModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !pName.trim() || !pBaseUnitId) return;
    setSavingProduct(true);
    setFeedback(null);

    const selectedUnit = units.find((u) => u.id === pBaseUnitId);
    const payload = {
      shop_id: shop.id,
      name: pName.trim(),
      brand: pBrand.trim() || null,
      sku: pSku.trim() || null,
      category_id: pCategoryId || null,
      packaging_size: pPackagingSize.trim() || null,
      description: pDescription.trim() || null,
      base_unit_id: pBaseUnitId,
      base_unit_name: selectedUnit?.name ?? null,
      purchase_price: Number(pPurchasePrice || 0),
      sale_price: Number(pSalePrice || 0),
      opening_stock: Number(pOpeningStock || 0),
      minimum_stock: Number(pMinStock || 0),
      allow_decimal: pAllowDecimal,
      updated_at: new Date().toISOString(),
    };

    const { error } = editingProduct?.id
      ? await supabase.from('products').update(payload).eq('id', editingProduct.id)
      : await supabase.from('products').insert(payload);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setProductModalOpen(false);
      setFeedback({
        type: 'success',
        text: editingProduct ? 'Product updated.' : 'Product created and synced to inventory.',
      });
      await loadAll();
    }
    setSavingProduct(false);
  };

  const handleDeleteProduct = async (p: ProductStock) => {
    if (!p.id) return;
    setFeedback(null);
    const { count } = await supabase
      .from('transaction_items')
      .select('id', { count: 'exact', head: true })
      .eq('product_id', p.id);

    if ((count ?? 0) > 0) {
      setFeedback({
        type: 'error',
        text: `Cannot delete "${p.name}" because it has ${count} bill/purchase item(s). Archive it or keep historical records intact.`,
      });
      return;
    }

    if (!window.confirm(`Delete product "${p.name}"?`)) return;

    const { error } = await supabase.from('products').delete().eq('id', p.id);
    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setFeedback({ type: 'success', text: `Deleted "${p.name}".` });
      await loadAll();
    }
  };

  const handleAddConversion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !convProduct?.id || !convUnitId) return;
    const qty = Number(convQtyInBase);
    if (!Number.isFinite(qty) || qty <= 0) return;

    const { error } = await supabase.from('product_unit_conversions').upsert(
      {
        shop_id: shop.id,
        product_id: convProduct.id,
        unit_id: convUnitId,
        quantity_in_base: qty,
      },
      { onConflict: 'product_id,unit_id' }
    );

    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setConvQtyInBase('1');
      await loadAll();
    }
  };

  const handleDeleteConversion = async (id: string) => {
    const { error } = await supabase.from('product_unit_conversions').delete().eq('id', id);
    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      await loadAll();
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !catName.trim()) return;
    setFeedback(null);
    const { error } = await supabase.from('product_categories').insert({
      shop_id: shop.id,
      name: catName.trim(),
      description: catDesc.trim() || null,
      sort_order: categories.length + 1,
    });
    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setCatName('');
      setCatDesc('');
      setFeedback({ type: 'success', text: 'Category added.' });
      await loadAll();
    }
  };

  const handleDeleteCategory = async (cat: Category) => {
    if (!window.confirm(`Delete category "${cat.name}"? Products in it will become uncategorized.`)) return;
    const { error } = await supabase.from('product_categories').delete().eq('id', cat.id);
    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      await loadAll();
    }
  };

  const handleAddUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !unitName.trim()) return;
    setFeedback(null);
    const { error } = await supabase.from('units').insert({
      shop_id: shop.id,
      name: unitName.trim(),
      short_name: unitShort.trim() || null,
      unit_category: unitCategory,
      base_factor: unitBaseFactor ? Number(unitBaseFactor) : null,
    });
    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setUnitName('');
      setUnitShort('');
      setUnitBaseFactor('');
      setFeedback({ type: 'success', text: 'Unit added.' });
      await loadAll();
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <Package className="w-6 h-6 text-gold-600" />
            Products, Categories &amp; Units
          </h1>
          <p className="text-sm text-slate-600">
            Unlimited products, categories, packaging sizes, and unit conversions (Litre, KG, Piece, Drums, Cartons).
          </p>
        </div>
        {isOwner && activeTab === 'products' && (
          <button
            type="button"
            onClick={openCreateProduct}
            className="inline-flex items-center gap-1.5 bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold px-4 py-2.5 rounded-lg cursor-pointer"
          >
            <Plus className="w-4 h-4 text-gold-400" />
            Add Product
          </button>
        )}
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('products')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
            activeTab === 'products'
              ? 'bg-navy-900 text-gold-400'
              : 'bg-white text-slate-600 border border-slate-200'
          }`}
        >
          <Boxes className="w-4 h-4" />
          Products ({products.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('categories')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
            activeTab === 'categories'
              ? 'bg-navy-900 text-gold-400'
              : 'bg-white text-slate-600 border border-slate-200'
          }`}
        >
          <Layers className="w-4 h-4" />
          Categories ({categories.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('units')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
            activeTab === 'units'
              ? 'bg-navy-900 text-gold-400'
              : 'bg-white text-slate-600 border border-slate-200'
          }`}
        >
          <Ruler className="w-4 h-4" />
          Units ({units.length})
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 text-sm border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* PRODUCTS TAB */}
      {activeTab === 'products' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products by name, brand, SKU, packaging size, or category..."
                className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 bg-white text-sm focus:ring-2 focus:ring-navy-800 focus:outline-none"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm"
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-navy-900 text-white text-xs uppercase">
                  <tr>
                    <th className="py-3 px-4 text-left">Product</th>
                    <th className="py-3 px-3 text-left">Category</th>
                    <th className="py-3 px-3 text-left">Unit / Pack</th>
                    {isOwner && <th className="py-3 px-3 text-right">Purchase Rate</th>}
                    <th className="py-3 px-3 text-right">Selling Rate</th>
                    <th className="py-3 px-3 text-right">Stock</th>
                    <th className="py-3 px-3 text-center">Status</th>
                    {isOwner && <th className="py-3 px-4 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={isOwner ? 8 : 6} className="py-8 text-center text-slate-500">
                        Loading products...
                      </td>
                    </tr>
                  ) : filteredProducts.length === 0 ? (
                    <tr>
                      <td colSpan={isOwner ? 8 : 6} className="py-8 text-center text-slate-500">
                        No products match your search.
                      </td>
                    </tr>
                  ) : (
                    filteredProducts.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-navy-900">{p.name}</div>
                          <div className="text-xs text-slate-500">
                            {[p.brand, p.sku].filter(Boolean).join(' · ') || 'No brand/SKU'}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-slate-700">{p.category_name || '—'}</td>
                        <td className="py-3 px-3 text-slate-700">
                          {p.base_unit_name || '—'}
                          {p.packaging_size ? ` (${p.packaging_size})` : ''}
                        </td>
                        {isOwner && (
                          <td className="py-3 px-3 text-right font-medium text-slate-700">
                            {formatCurrency(p.purchase_price)}
                          </td>
                        )}
                        <td className="py-3 px-3 text-right font-semibold text-navy-900">
                          {formatCurrency(p.sale_price)}
                        </td>
                        <td className="py-3 px-3 text-right font-semibold">
                          {formatNumber(p.current_stock)} {p.base_unit_short_name || ''}
                        </td>
                        <td className="py-3 px-3 text-center">
                          {p.is_out_of_stock ? (
                            <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-700 border border-red-200">
                              OUT OF STOCK
                            </span>
                          ) : p.is_low_stock ? (
                            <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                              LOW STOCK
                            </span>
                          ) : (
                            <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-700 border border-emerald-200">
                              IN STOCK
                            </span>
                          )}
                        </td>
                        {isOwner && (
                          <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                            <button
                              type="button"
                              onClick={() => {
                                setConvProduct(p);
                                setConvUnitId(units[0]?.id ?? '');
                              }}
                              className="text-xs font-semibold text-gold-600 hover:underline cursor-pointer"
                              title="Configure packaging conversions"
                            >
                              Units
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditProduct(p)}
                              className="inline-flex items-center text-navy-800 hover:text-navy-950 cursor-pointer"
                              title="Edit product"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteProduct(p)}
                              className="inline-flex items-center text-red-600 hover:text-red-800 cursor-pointer"
                              title="Delete product"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* CATEGORIES TAB */}
      {activeTab === 'categories' && (
        <div className="space-y-4">
          {isOwner && (
            <form
              onSubmit={handleAddCategory}
              className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm grid grid-cols-1 sm:grid-cols-4 gap-3"
            >
              <input
                type="text"
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="New category name (e.g., Hydraulic Oil)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                placeholder="Description (optional)"
                className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 bg-navy-900 text-white font-semibold text-sm px-4 py-2 rounded-lg cursor-pointer"
              >
                <FolderPlus className="w-4 h-4 text-gold-400" />
                Add Category
              </button>
            </form>
          )}

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={catSearch}
              onChange={(e) => setCatSearch(e.target.value)}
              placeholder="Search categories..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredCategories.map((c) => (
              <div
                key={c.id}
                className="bg-white rounded-xl border border-slate-200 p-4 flex items-start justify-between gap-2 shadow-sm"
              >
                <div>
                  <div className="font-bold text-navy-900">{c.name}</div>
                  {c.description && <p className="text-xs text-slate-500 mt-1">{c.description}</p>}
                </div>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteCategory(c)}
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* UNITS TAB */}
      {activeTab === 'units' && (
        <div className="space-y-4">
          {isOwner && (
            <form
              onSubmit={handleAddUnit}
              className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm grid grid-cols-1 sm:grid-cols-5 gap-3"
            >
              <input
                type="text"
                required
                value={unitName}
                onChange={(e) => setUnitName(e.target.value)}
                placeholder="Unit name (e.g., Can)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={unitShort}
                onChange={(e) => setUnitShort(e.target.value)}
                placeholder="Short (e.g., can)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={unitCategory}
                onChange={(e) => setUnitCategory(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="volume">Volume (Litre / ml)</option>
                <option value="weight">Weight (KG / g)</option>
                <option value="count">Count (Piece)</option>
                <option value="package">Package (Drum / Carton)</option>
              </select>
              <input
                type="number"
                step="any"
                value={unitBaseFactor}
                onChange={(e) => setUnitBaseFactor(e.target.value)}
                placeholder="Base factor (optional)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="bg-navy-900 text-white font-semibold text-sm px-4 py-2 rounded-lg cursor-pointer"
              >
                Add Unit
              </button>
            </form>
          )}

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
            <table className="w-full text-sm">
              <thead className="bg-navy-900 text-white text-xs uppercase">
                <tr>
                  <th className="py-2.5 px-4 text-left">Unit Name</th>
                  <th className="py-2.5 px-4 text-left">Short</th>
                  <th className="py-2.5 px-4 text-left">Category</th>
                  <th className="py-2.5 px-4 text-right">Base Factor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {units.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 px-4 font-semibold text-navy-900">{u.name}</td>
                    <td className="py-2.5 px-4 text-slate-600">{u.short_name || '—'}</td>
                    <td className="py-2.5 px-4 capitalize text-slate-600">{u.unit_category || '—'}</td>
                    <td className="py-2.5 px-4 text-right text-slate-700">
                      {u.base_factor !== null ? formatNumber(u.base_factor) : 'Per-product'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ADD / EDIT PRODUCT MODAL */}
      {productModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[92vh] overflow-y-auto shadow-2xl">
            <div className="px-6 py-4 bg-navy-900 text-white flex items-center justify-between rounded-t-2xl">
              <h2 className="text-lg font-bold">
                {editingProduct ? 'Edit Product' : 'Add New Product'}
              </h2>
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveProduct} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Product Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                    placeholder="e.g., Shell Helix HX7 10W-40"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={pCategoryId}
                    onChange={(e) => setPCategoryId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">Uncategorized</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Base Inventory Unit *
                  </label>
                  <select
                    required
                    value={pBaseUnitId}
                    onChange={(e) => setPBaseUnitId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.short_name || u.unit_category})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Packaging Size (optional)
                  </label>
                  <input
                    type="text"
                    value={pPackagingSize}
                    onChange={(e) => setPPackagingSize(e.target.value)}
                    placeholder="e.g., 700ml, 1L, 4L, 10L, Drum"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Brand / SKU (optional)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={pBrand}
                      onChange={(e) => setPBrand(e.target.value)}
                      placeholder="Brand"
                      className="w-1/2 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <input
                      type="text"
                      value={pSku}
                      onChange={(e) => setPSku(e.target.value)}
                      placeholder="SKU"
                      className="w-1/2 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Default Purchase Rate
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={pPurchasePrice}
                    onChange={(e) => setPPurchasePrice(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Default Selling Rate
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={pSalePrice}
                    onChange={(e) => setPSalePrice(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Opening Stock ({units.find((u) => u.id === pBaseUnitId)?.short_name || 'Base'})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={pOpeningStock}
                    onChange={(e) => setPOpeningStock(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Minimum Stock Alert Level
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={pMinStock}
                    onChange={(e) => setPMinStock(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Description / Notes (optional)
                  </label>
                  <textarea
                    rows={2}
                    value={pDescription}
                    onChange={(e) => setPDescription(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-2 flex items-center gap-2">
                  <input
                    id="allow-decimal"
                    type="checkbox"
                    checked={pAllowDecimal}
                    onChange={(e) => setPAllowDecimal(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <label htmlFor="allow-decimal" className="text-sm text-slate-700">
                    Allow fractional/decimal quantities (recommended for Loose Oil in Litres/KG)
                  </label>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setProductModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProduct}
                  className="px-5 py-2 rounded-lg bg-navy-900 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingProduct ? 'Saving...' : 'Save Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PRODUCT PACKAGING UNIT CONVERSIONS MODAL */}
      {convProduct && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-navy-900 text-white flex items-center justify-between">
              <div>
                <h3 className="font-bold">Unit Conversions: {convProduct.name}</h3>
                <p className="text-xs text-gold-400">
                  Base unit: {convProduct.base_unit_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConvProduct(null)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <form onSubmit={handleAddConversion} className="grid grid-cols-3 gap-2">
                <select
                  value={convUnitId}
                  onChange={(e) => setConvUnitId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                >
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      1 {u.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="any"
                  min="0.0001"
                  required
                  value={convQtyInBase}
                  onChange={(e) => setConvQtyInBase(e.target.value)}
                  placeholder={`= qty in ${convProduct.base_unit_short_name || 'base'}`}
                  className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                />
                <button
                  type="submit"
                  className="bg-navy-900 text-white rounded-lg text-sm font-semibold px-3 py-2 cursor-pointer"
                >
                  Save Rule
                </button>
              </form>

              <div className="divide-y divide-slate-100 text-sm">
                {conversions
                  .filter((c) => c.product_id === convProduct.id)
                  .map((c) => {
                    const unit = units.find((u) => u.id === c.unit_id);
                    return (
                      <div key={c.id} className="py-2 flex items-center justify-between">
                        <span>
                          1 <strong>{unit?.name}</strong> = {formatNumber(c.quantity_in_base)}{' '}
                          {convProduct.base_unit_short_name || convProduct.base_unit_name}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleDeleteConversion(c.id)}
                          className="text-xs text-red-600 hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
