import React from 'react';
import type { Tables } from '../types/database';
import { OilDropLogo } from './OilDropLogo';

interface BusinessHeaderProps {
  shop: Tables<'shops'> | null;
  logoUrl: string | null;
  documentTitle?: string;
  documentMeta?: string;
}

/**
 * Mandatory Business Header for Bills, Receipts, Rate Lists, Ledgers, and Printable Reports.
 * Always displays official name "S A & Sons Lubricants" and configured shop contact details
 * without inventing any placeholder address or phone numbers.
 */
export const BusinessHeader: React.FC<BusinessHeaderProps> = ({
  shop,
  logoUrl,
  documentTitle,
  documentMeta,
}) => {
  const businessName = shop?.name?.trim() || 'S A & Sons Lubricants';
  const phones = [shop?.phone, shop?.phone_secondary].filter((p): p is string => Boolean(p && p.trim()));

  return (
    <div className="border-b-2 border-navy-900 pb-4 mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div className="flex items-center gap-3">
        <OilDropLogo size={54} logoUrl={logoUrl} />
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-navy-900">
            {businessName}
          </h1>
          {shop?.tagline && (
            <p className="text-xs font-medium text-gold-600">{shop.tagline}</p>
          )}
          {shop?.address && (
            <p className="text-xs sm:text-sm text-slate-700 mt-0.5">{shop.address}</p>
          )}
          {phones.length > 0 && (
            <p className="text-xs sm:text-sm text-slate-700">
              Tel: {phones.join(' | ')}
            </p>
          )}
          {shop?.email && (
            <p className="text-xs text-slate-600">{shop.email}</p>
          )}
        </div>
      </div>

      {documentTitle && (
        <div className="sm:text-right">
          <div className="inline-block bg-navy-900 text-gold-400 px-3 py-1.5 rounded text-sm font-bold tracking-wide uppercase leading-normal">
            {documentTitle}
          </div>
          {documentMeta && (
            <p className="text-xs text-slate-600 mt-1.5 font-medium">{documentMeta}</p>
          )}
        </div>
      )}
    </div>
  );
};
