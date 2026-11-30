export function formatIdr(amount: number): string {
  const rounded = Math.round(amount);
  return 'Rp ' + new Intl.NumberFormat('id-ID').format(rounded);
}

export function formatToken(amount: number, decimals = 2): string {
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals === 2 ? 4 : decimals,
  }).format(amount);
}

export function truncateAddress(address: string, head = 6, tail = 4): string {
  if (!address || address.length <= head + tail + 3) {
    return address;
  }
  return `${address.slice(0, head)}...${address.slice(-tail)}`;
}

export function formatDateTimeWib(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;

  const datePart = new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(date);

  const timePart = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  })
    .format(date)
    .replace('.', ':');

  return `${datePart} · ${timePart} WIB`;
}

export function formatTimeAgo(isoString: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoString).getTime()) / 1000));
  if (diffSec < 60) return 'Baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  return formatDateTimeWib(isoString);
}
