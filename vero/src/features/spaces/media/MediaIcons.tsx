/** Composer icons for the media picker (original artwork, 24×24 grid, stroke-based). */
import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

type P = { size?: number; color: string; filled?: boolean };

export function GifIcon({ size = 22, color, filled }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={2.5} y={5} width={19} height={14} rx={3.5} stroke={color} strokeWidth={1.8} fill={filled ? color : 'none'} fillOpacity={filled ? 0.16 : 0} />
      {/* G */}
      <Path d="M10.2 10.1a2.3 2.3 0 1 0 .1 3.4V12.2H8.7" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
      {/* I */}
      <Path d="M12.9 9.4v5.2" stroke={color} strokeWidth={1.7} strokeLinecap="round" />
      {/* F */}
      <Path d="M15.4 14.6V9.4h3M15.4 12h2.4" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function StickerIcon({ size = 22, color, filled }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M14.5 3.5H7A3.5 3.5 0 0 0 3.5 7v10A3.5 3.5 0 0 0 7 20.5h10a3.5 3.5 0 0 0 3.5-3.5V9.5l-6-6Z"
        stroke={color}
        strokeWidth={1.8}
        strokeLinejoin="round"
        fill={filled ? color : 'none'}
        fillOpacity={filled ? 0.16 : 0}
      />
      <Path d="M14.5 3.5V7a2.5 2.5 0 0 0 2.5 2.5h3.5" stroke={color} strokeWidth={1.8} strokeLinejoin="round" />
      <Circle cx={9} cy={11.2} r={1.05} fill={color} />
      <Circle cx={13.6} cy={11.2} r={1.05} fill={color} />
      <Path d="M8.6 14.6c1.5 1.5 3.9 1.5 5.4 0" stroke={color} strokeWidth={1.7} strokeLinecap="round" />
    </Svg>
  );
}

export function EmojiIcon({ size = 22, color, filled }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={8.6} stroke={color} strokeWidth={1.8} fill={filled ? color : 'none'} fillOpacity={filled ? 0.16 : 0} />
      <Circle cx={9.1} cy={10.2} r={1.15} fill={color} />
      <Circle cx={14.9} cy={10.2} r={1.15} fill={color} />
      <Path d="M8.3 13.8c1.9 2.4 5.5 2.4 7.4 0" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}
