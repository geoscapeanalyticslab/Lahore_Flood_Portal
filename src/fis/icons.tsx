/* One set of icons used on the map markers AND in the legend, so they always match. */
import { renderToStaticMarkup } from 'react-dom/server';

export type IconKind = 'camera' | 'camera-off' | 'rescue' | 'wasa' | 'shelter' | 'hotspot' | 'incident';

export const ICON_COLOR: Record<IconKind, string> = {
  camera: '#22c55e', 'camera-off': '#94a3b8', rescue: '#ef4444', wasa: '#0ea5e9', shelter: '#16a34a', hotspot: '#2563eb', incident: '#f59e0b',
};

/** Pole-mounted CCTV camera (drawn as it stands on the street). */
function CameraPole({ off, size }: { off?: boolean; size: number }) {
  return (
    <svg width={size * 0.8} height={size * 1.6} viewBox="0 0 32 64" aria-hidden>
      <ellipse cx="16" cy="61.5" rx="7" ry="2" fill="rgba(0,0,0,.28)" />
      <rect x="14.2" y="14" width="3.6" height="47" rx="1.2" fill="#6b7280" />
      <rect x="14.2" y="14" width="1.2" height="47" fill="#9ca3af" />
      <rect x="11.5" y="58" width="9" height="3" rx="1" fill="#4b5563" />
      <path d="M16 15 L16 11 L24 11" stroke="#4b5563" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <g transform="rotate(14 22 11)">
        <rect x="17" y="5" width="13" height="8" rx="2" fill="#f1f5f9" stroke="#334155" strokeWidth="1" />
        <rect x="16" y="4" width="15" height="2.4" rx="1" fill="#cbd5e1" stroke="#334155" strokeWidth=".8" />
        <circle cx="28.4" cy="9" r="2.4" fill="#0f172a" />
        <circle cx="28.9" cy="8.5" r=".8" fill="#60a5fa" />
      </g>
      <circle cx="19.5" cy="11.2" r="1.6" fill={off ? '#94a3b8' : '#22c55e'} stroke="#fff" strokeWidth=".6" />
    </svg>
  );
}

function Badge({ color, size, children }: { color: string; size: number; children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden>
      <circle cx="14" cy="14" r="12.5" fill={color} stroke="#fff" strokeWidth="2" />
      {children}
    </svg>
  );
}

export function Icon({ kind, size = 22 }: { kind: IconKind; size?: number }) {
  switch (kind) {
    case 'camera':
    case 'camera-off':
      return <CameraPole off={kind === 'camera-off'} size={size} />;
    case 'rescue':
      return <Badge color={ICON_COLOR.rescue} size={size}><path d="M11.5 7h5v4.5H21v5h-4.5V21h-5v-4.5H7v-5h4.5z" fill="#fff" /></Badge>;
    case 'wasa':
      return (
        <Badge color={ICON_COLOR.wasa} size={size}>
          <rect x="7" y="11" width="9" height="7" rx="1.5" fill="#fff" />
          <path d="M16 13.5h4v-3h2v8h-2v-3h-4z" fill="#fff" />
          <path d="M11.5 6.5c1.6 2 2.4 3.2 2.4 4.1a2.4 2.4 0 0 1-4.8 0c0-.9.8-2.1 2.4-4.1z" fill="#bae6fd" />
        </Badge>
      );
    case 'shelter':
      return <Badge color={ICON_COLOR.shelter} size={size}><path d="M14 6.5 22 13v8.5h-5.5V16h-5v5.5H6V13z" fill="#fff" /></Badge>;
    case 'hotspot':
      return (
        <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden>
          <path d="M14 2.5c5 6.2 8 10.7 8 14.4a8 8 0 0 1-16 0c0-3.7 3-8.2 8-14.4z" fill={ICON_COLOR.hotspot} stroke="#fff" strokeWidth="2" />
          <path d="M10.5 17.5a3.5 3.5 0 0 0 3.5 3.5" stroke="#bfdbfe" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        </svg>
      );
    case 'incident':
      return (
        <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden>
          <path d="M14 3 26 24H2z" fill={ICON_COLOR.incident} stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
          <rect x="12.8" y="10" width="2.4" height="7.5" rx="1" fill="#1f2937" />
          <circle cx="14" cy="20.5" r="1.4" fill="#1f2937" />
        </svg>
      );
  }
}

export const iconHtml = (kind: IconKind, size?: number) => renderToStaticMarkup(<Icon kind={kind} size={size} />);
