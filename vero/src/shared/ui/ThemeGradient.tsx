import React, { useId } from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';

/**
 * A gradient fill (SVG, so it works on Android, iOS, desktop and web alike).
 * Defaults to the current theme's signature gradient; renders nothing when the
 * theme has none and no colours are passed.
 */
export function ThemeGradient({
  colors,
  direction = 'horizontal',
  style,
  radius = 0,
  opacity = 1,
  children,
}: {
  colors?: readonly string[];
  direction?: 'horizontal' | 'vertical' | 'diagonal';
  style?: StyleProp<ViewStyle>;
  radius?: number;
  opacity?: number;
  children?: React.ReactNode;
}) {
  const { c } = useTheme();
  const stops = colors ?? c.gradient;
  const gid = 'tg' + useId().replace(/[^a-zA-Z0-9]/g, '');
  if (!stops || stops.length === 0) return children ? <View style={style}>{children}</View> : null;
  const [x2, y2] = direction === 'horizontal' ? ['1', '0'] : direction === 'vertical' ? ['0', '1'] : ['1', '1'];
  return (
    <View style={[{ overflow: 'hidden', borderRadius: radius }, style]}>
      <Svg width="100%" height="100%" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={gid} x1="0" y1="0" x2={x2} y2={y2}>
            {stops.map((col, i) => (
              <Stop key={i} offset={i / Math.max(1, stops.length - 1)} stopColor={col} stopOpacity={opacity} />
            ))}
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gid})`} />
      </Svg>
      {children}
    </View>
  );
}
