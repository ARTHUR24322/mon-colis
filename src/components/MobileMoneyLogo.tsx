'use client';

import React from 'react';

export type MobileMoneyOperator = 'mpesa' | 'airtel_money' | 'orange_money';

export default function MobileMoneyLogo({
  operator,
  size = 28,
}: {
  operator: MobileMoneyOperator;
  size?: number;
}) {
  if (operator === 'mpesa') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-label="M-Pesa">
        <rect width="36" height="36" rx="8" fill="#E60000" />
        <path d="M8 24V12h3.5l3.5 6 3.5-6H22v12h-3v-7l-4 6.5-4-6.5v7H8z" fill="#FFFFFF" />
        <circle cx="27" cy="18" r="4" fill="#22C55E" />
      </svg>
    );
  }

  if (operator === 'airtel_money') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-label="Airtel Money">
        <rect width="36" height="36" rx="8" fill="#DC2626" />
        <path
          d="M21.5 10c-4.5 0-8.5 3.5-8.5 8 0 3.2 2 5.8 5.2 6.8 2.5.8 5.8-.2 7.3-2.3 1-1.4.8-3.4-.5-4.3-1.4-.9-3.4-.4-4.2 1-.5.8-.3 1.9.4 2.5-.9.5-2.1.4-2.9-.3-1.3-1.1-1.5-3.2-.5-4.8 1.2-1.9 3.6-2.8 5.8-2.2 1.1.3 2 .9 2.6 1.7.4-.9.5-1.9.2-2.9-.6-2-2.6-3.2-4.9-3.2z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  // orange_money
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-label="Orange Money">
      <rect width="36" height="36" rx="8" fill="#FF6600" />
      <path d="M9 14h11l-3-3m3 3-3 3" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M27 22H16l3-3m-3 3 3 3" stroke="#111827" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
