import React from 'react';

interface OilDropLogoProps {
  size?: number;
  logoUrl?: string | null;
  className?: string;
}

/**
 * Brand logo for S A & Sons Lubricants: renders the configured shop logo if uploaded,
 * otherwise renders the navy-and-gold oil drop emblem.
 */
export const OilDropLogo: React.FC<OilDropLogoProps> = ({
  size = 40,
  logoUrl,
  className = '',
}) => {
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt="S A & Sons Lubricants Logo"
        style={{ width: size, height: size }}
        className={`rounded-lg object-contain bg-white p-0.5 border border-gold-500/40 ${className}`}
      />
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="S A & Sons Lubricants Oil Drop Logo"
    >
      <rect width="64" height="64" rx="14" fill="#0B1F3A" />
      <rect x="2" y="2" width="60" height="60" rx="12" stroke="#D4AF37" strokeWidth="2" strokeOpacity="0.65" />
      {/* Outer golden oil drop */}
      <path
        d="M32 10C32 10 16 28.5 16 39.5C16 48.3366 23.1634 55.5 32 55.5C40.8366 55.5 48 48.3366 48 39.5C48 28.5 32 10 32 10Z"
        fill="url(#goldDropGrad)"
        stroke="#F6E27F"
        strokeWidth="1.5"
      />
      {/* Inner highlight */}
      <path
        d="M25.5 38.5C25.5 43.2 28.3 47 32.5 48"
        stroke="#0B1F3A"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeOpacity="0.55"
      />
      <circle cx="26" cy="33" r="2.2" fill="#FFF7D6" fillOpacity="0.85" />
      <defs>
        <linearGradient id="goldDropGrad" x1="32" y1="10" x2="32" y2="55.5" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F5D76E" />
          <stop offset="0.55" stopColor="#D4AF37" />
          <stop offset="1" stopColor="#9C7A16" />
        </linearGradient>
      </defs>
    </svg>
  );
};
