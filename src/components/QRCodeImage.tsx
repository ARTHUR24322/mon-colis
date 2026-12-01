'use client';

import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QRCodeImageProps {
  data: string;
  size?: number;
  margin?: number;
  alt?: string;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Composant React affichant un QR Code généré localement dans le navigateur (Data URL PNG).
 * Aucun appel réseau externe : affichage instantané, fiable même en connexion lente.
 */
export default function QRCodeImage({
  data,
  size = 220,
  margin = 2,
  alt = 'QR Code',
  className,
  style,
}: QRCodeImageProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const payload = data || 'MONCOLIS';

    QRCode.toDataURL(payload, {
      width: Math.max(size * 2, 240), // Résolution 2x pour netteté et scan fiable
      margin,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch((err) => {
        console.error('[QRCodeImage] Erreur génération QR:', err);
      });

    return () => {
      active = false;
    };
  }, [data, size, margin]);

  if (!dataUrl) {
    return (
      <div
        aria-label={alt}
        className={className}
        style={{
          width: `${size}px`,
          height: `${size}px`,
          background: '#f1f5f9',
          borderRadius: '8px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#64748b',
          fontSize: '0.75rem',
          fontWeight: 600,
          ...style,
        }}
      >
        QR...
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      alt={alt}
      className={className}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        display: 'block',
        ...style,
      }}
    />
  );
}
