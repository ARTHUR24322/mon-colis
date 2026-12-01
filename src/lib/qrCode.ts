import QRCode from 'qrcode';

/**
 * Génère une image QR Code en Data URL (PNG base64) 100 % localement,
 * sans dépendre d'aucun service externe (api.qrserver.com, etc.).
 */
export async function generateQrDataUrl(
  data: string,
  options?: { width?: number; margin?: number }
): Promise<string> {
  const width = options?.width ?? 300;
  const margin = options?.margin ?? 2;

  return QRCode.toDataURL(data || 'MONCOLIS', {
    width,
    margin,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#000000',
      light: '#ffffff',
    },
  });
}
