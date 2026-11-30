import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeSvgProps {
  value: string;
  size?: number;
  label?: string;
}

export const QrCodeSvg: React.FC<QrCodeSvgProps> = ({
  value,
  size = 200,
  label = 'Kode QR',
}) => {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className="flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-500"
      >
        Memuat QR...
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      alt={label}
      width={size}
      height={size}
      className="rounded-lg border border-slate-200 bg-white p-1"
    />
  );
};

export async function generateShareableQrPngBlob(params: {
  qrValue: string;
  title: string;
  subtitle: string;
  address: string;
}): Promise<Blob> {
  const width = 640;
  const height = 780;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas tidak tersedia.');
  }

  // White card background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Subtle top accent bar
  ctx.fillStyle = '#047857';
  ctx.fillRect(0, 0, width, 12);

  // Header text
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(params.title, width / 2, 68);

  ctx.fillStyle = '#475569';
  ctx.font = '500 18px system-ui, -apple-system, sans-serif';
  ctx.fillText(params.subtitle, width / 2, 100);

  // Render crisp QR onto temporary canvas
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, params.qrValue, {
    width: 440,
    margin: 2,
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
    errorCorrectionLevel: 'M',
  });

  // Draw border around QR
  const qrX = (width - 440) / 2;
  const qrY = 132;
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.strokeRect(qrX - 8, qrY - 8, 456, 456);
  ctx.drawImage(qrCanvas, qrX, qrY);

  // Address box at bottom
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(48, 622, width - 96, 108);
  ctx.strokeStyle = '#E2E8F0';
  ctx.strokeRect(48, 622, width - 96, 108);

  ctx.fillStyle = '#64748B';
  ctx.font = '600 14px system-ui, -apple-system, sans-serif';
  ctx.fillText('ALAMAT WALLET', width / 2, 650);

  ctx.fillStyle = '#0F172A';
  ctx.font = '600 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  const addr = params.address;
  if (addr.length > 34) {
    const mid = Math.ceil(addr.length / 2);
    ctx.fillText(addr.slice(0, mid), width / 2, 682);
    ctx.fillText(addr.slice(mid), width / 2, 706);
  } else {
    ctx.fillText(addr, width / 2, 692);
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Gagal membuat gambar PNG QR.'));
    }, 'image/png');
  });
}
